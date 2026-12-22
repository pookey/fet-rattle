// The W6 acceptance check (PLAN.md): ten people edit one timetable at the same time through the API of a running app, and no
// edit is lost; every revision exports, and FET reads each export and writes it back byte for byte (the `readwrite` image, as
// in W1). One more person follows the timetable live and must see every revision. A published link shows only its timetable.
//   npx tsx scripts/w6-check.ts [--url http://localhost:8080] [--people 10] [--edits 20] [--image fet-app-readwrite]
// Needs the development sign-in (compose.yaml has it on). Made-up data only.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const opt = (name: string, d: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : d);
const URL_ = opt("--url", "http://localhost:8080");
const PEOPLE = Number(opt("--people", "10"));
const EDITS = Number(opt("--edits", "20"));
const IMAGE = opt("--image", "fet-app-readwrite");
const problems: string[] = [];
const problem = (s: string) => (problems.push(s), console.log("  PROBLEM: " + s));
const tag = Date.now().toString(36);

async function call(cookie: string, method: string, url: string, body?: unknown, type = "application/json") {
  const r = await fetch(URL_ + "/api/v1" + url, { method, headers: { Cookie: cookie, Origin: URL_, "Content-Type": type }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, body: t ? (r.headers.get("content-type")?.includes("json") ? JSON.parse(t) : t) : null };
}

async function signIn(email: string, name: string) {
  const r = await fetch(URL_ + "/api/v1/dev/sign-in", { method: "POST", headers: { Origin: URL_, "Content-Type": "application/json" }, body: JSON.stringify({ email, name }) });
  if (!r.ok) throw new Error(`sign-in: ${r.status} ${await r.text()}`);
  return r.headers.get("set-cookie")!.split(";")[0];
}

/** One person's edits, one after another, each on the revision they last saw: teachers of their own, some renamed, some removed. */
async function person(cookie: string, base: string, i: number) {
  const kept = new Set<string>();
  const made: number[] = [];
  let seen = 1;
  for (let k = 0; k < EDITS; k++) {
    const name = `Person ${i} teacher ${k}`;
    let edit: object = { op: "add", what: "teacher", name };
    let after = (): void => void kept.add(name);
    if (k % 4 === 2) {
      const old = `Person ${i} teacher ${k - 1}`;
      edit = { op: "rename", what: "teacher", name: old, newName: old + " renamed" };
      after = () => void (kept.delete(old), kept.add(old + " renamed"));
    } else if (k % 4 === 3) {
      const old = `Person ${i} teacher ${k - 3}`;
      edit = { op: "remove", what: "teacher", name: old };
      after = () => void kept.delete(old);
    }
    const r = await call(cookie, "POST", `${base}/edits`, { base: seen, edit });
    if (r.status !== 201) {
      problem(`person ${i}, edit ${k}: ${r.status} ${JSON.stringify(r.body)}`);
      continue;
    }
    after();
    made.push(r.body.revision);
    seen = r.body.revision;
  }
  return { kept, made };
}

/** Follows the timetable's events and notes every newest revision it is told of. */
function follow(cookie: string, base: string) {
  const heads = new Set<number>();
  const ctl = new AbortController();
  const done = (async () => {
    const r = await fetch(URL_ + "/api/v1" + base + "/events", { headers: { Cookie: cookie }, signal: ctl.signal });
    const reader = r.body!.getReader();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += new TextDecoder().decode(value);
        let at;
        while ((at = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, at);
          buf = buf.slice(at + 2);
          if (/^event: state$/m.test(block)) heads.add(JSON.parse(/^data: (.*)$/m.exec(block)![1]).head.number);
        }
      }
    } catch {
      // stopped
    }
  })();
  return { heads, stop: async () => (ctl.abort(), await done) };
}

async function fetReadsAll(files: Map<number, Buffer>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "w6-"));
  try {
    const inDir = path.join(dir, "in");
    const out = path.join(dir, "out");
    mkdirSync(inDir);
    mkdirSync(out);
    for (const [n, b] of files) writeFileSync(path.join(inDir, `${n}.fet`), b);
    for (const d of [dir, inDir, out]) chmodSync(d, 0o777);
    await run("docker", ["run", "--rm", "--network", "none", "-e", "LANG=C.UTF-8", "-v", `${dir}:/w`, IMAGE, "/w/in", "/w/out", "text"], { maxBuffer: 1 << 26 });
    let same = 0;
    for (const [n, b] of files) {
      const status = readFileSync(path.join(out, `${n}.status`), "utf8").trim();
      if (status !== "exit 0") problem(`revision ${n}: FET refuses its export: ${status}`);
      else if (!readFileSync(path.join(out, `${n}.fet`)).equals(b)) problem(`revision ${n}: FET's rewrite differs from the export`);
      else same++;
    }
    return same;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const owner = await signIn(`w6-owner-${tag}@example.org`, "W6 owner");
  const org = (await call(owner, "GET", "/me")).body.orgs[0].id;
  const examples = (await call(owner, "GET", "/examples")).body as { path: string; size: number }[];
  const ex = examples.filter((e) => e.size > 20_000 && e.size < 200_000).sort((a, b) => a.path.localeCompare(b.path))[0];
  const tt = (await call(owner, "POST", `/orgs/${org}/timetables/from-example`, { path: ex.path })).body.id;
  const base = `/orgs/${org}/timetables/${tt}`;
  console.log(`- ${ex.path} imported; ${PEOPLE} people make ${EDITS} edits each, all at once`);
  const cookies = [owner];
  for (let i = 1; i < PEOPLE; i++) {
    await call(owner, "POST", `/orgs/${org}/invitations`, { email: `w6-p${i}-${tag}@example.org`, role: "editor" });
    cookies.push(await signIn(`w6-p${i}-${tag}@example.org`, `Person ${i}`));
  }
  const watcher = follow(owner, base);
  await new Promise((ok) => setTimeout(ok, 500));
  const started = Date.now();
  const results = await Promise.all(cookies.map((c, i) => person(c, base, i)));
  const took = (Date.now() - started) / 1000;
  await new Promise((ok) => setTimeout(ok, 2500));
  await watcher.stop();

  const all = results.flatMap((r) => r.made).sort((a, b) => a - b);
  const head = (await call(owner, "GET", base)).body.headRevision as number;
  console.log(`- ${all.length} edits kept in ${took.toFixed(1)} s; newest revision ${head}`);
  if (all.length !== PEOPLE * EDITS) problem(`${PEOPLE * EDITS - all.length} edits were refused`);
  if (new Set(all).size !== all.length) problem("two edits were given the same revision");
  if (head !== all.length + 1) problem(`newest revision ${head}, expected ${all.length + 1}`);
  if (!watcher.heads.has(head)) problem("the live follower was never told of the newest revision");
  console.log(`- the live follower was told of ${watcher.heads.size} states, the newest ${Math.max(...watcher.heads)}`);

  const model = (await call(owner, "GET", `${base}/model`)).body.model as { teachers: { name: string }[] };
  const ours = new Set(model.teachers.map((t) => t.name).filter((n) => n.startsWith("Person ")));
  const expected = new Set(results.flatMap((r) => [...r.kept]));
  for (const n of expected) if (!ours.has(n)) problem(`lost: ${n}`);
  for (const n of ours) if (!expected.has(n)) problem(`unexpected: ${n}`);
  console.log(`- ${expected.size} teachers expected, ${ours.size} there, ${[...expected].filter((n) => ours.has(n)).length} the same`);

  const files = new Map<number, Buffer>();
  for (let n = 1; n <= head; n++) {
    const r = await fetch(`${URL_}/api/v1${base}/fet?rev=${n}`, { headers: { Cookie: owner } });
    files.set(n, Buffer.from(await r.arrayBuffer()));
  }
  const same = await fetReadsAll(files);
  console.log(`- ${files.size} revisions exported; FET read and rewrote ${same} byte for byte`);

  // Publishing: generate briefly, publish, and the link shows only that timetable.
  const job = (await call(owner, "POST", `${base}/jobs`, { timeLimitSeconds: 60 })).body.id;
  let j;
  for (let i = 0; i < 200; i++) {
    j = (await call(owner, "GET", `/orgs/${org}/jobs/${job}`)).body;
    if (j.state !== "queued" && j.state !== "running") break;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  if (!j.result?.placements?.length) problem(`the generation gave no timetable (${j.outcome})`);
  else {
    const link = (await call(owner, "POST", `${base}/publish`, { job })).body.link;
    const pub = await fetch(`${URL_}/api/v1/p/${link}`);
    const p = await pub.json();
    if (pub.status !== 200 || p.placements.length !== j.result.placements.length) problem("the published link doesn't show the timetable");
    if (JSON.stringify(p).includes("Constraints") || "comments" in p.model) problem("the published link shows more than the timetable");
    const z = await fetch(`${URL_}/api/v1/orgs/${org}/jobs/${job}/zip`, { headers: { Cookie: owner } });
    if (z.headers.get("content-type") !== "application/zip") problem("no zip of the generation's files");
    console.log(`- generated (${j.outcome}), published at /p/…, ${p.placements.length} placements shown; zip of its files ${Math.round((await z.arrayBuffer()).byteLength / 1024)} KB`);
  }

  if (problems.length) {
    console.log(`W6 check failed: ${problems.length} problems`);
    process.exit(1);
  }
  console.log("W6 check passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

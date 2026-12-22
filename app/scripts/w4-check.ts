// W4's acceptance check (PLAN.md): the golden cases run through the app give the original's recorded results.
// For each case of oracle/golden/manifest.json, through the app's HTTP API only: upload the file, start a generation with the
// golden seeds, follow it to its end, download every file FET wrote, and compare them with the original's recorded run.
//  - solved by the original: the app's job is "solved", and every output file is the same after normalising (scripts/
//    normalize.ts, the port of oracle/normalize.py), except the two logs of reading the input (see READING_LOGS); the
//    placements the app shows are those of *_activities.xml; keeping the timetable makes a revision that holds them.
//  - refused by the original ("Cannot precompute"): the job fails, every output file is the same, and the app shows FET's
//    error messages.
//  - timed out for the original: not comparable file by file, since FET stops on the clock. The check runs them with a short
//    limit and wants a "timed out" job with the best timetable so far (NAME-highest), placements read from it, and what FET
//    says about where it got stuck; or, on a faster engine or machine, a solved job with every activity placed.
//
//   npx tsx scripts/w4-check.ts [--url http://localhost:8080] [--ids GLOB] [--jobs 2] [--timelimit 180] [--timeout-limit 20]
//
// Needs the app running with its worker and FET's examples in upstream/fet-7.14.1 (see docs/status/W4.md for how).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { normalize } from "./normalize.js";
import { readActivitiesXml } from "../src/translator/results.js";
import { readFet } from "../src/translator/read.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const EXAMPLES = path.join(ROOT, "upstream/fet-7.14.1/examples");
const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const URL_ = opt("--url", "http://localhost:8080");
const IDS = opt("--ids", "*");
/** Generations in flight at once: at most the organisation's limit (config.maxActiveJobsPerOrg). */
const JOBS = Number(opt("--jobs", "2"));
/** The original had 60 seconds. With the same seeds the search is the same whatever the limit, so a slower machine is given
 * longer to reach the same timetable. */
const TIMELIMIT = Number(opt("--timelimit", "180"));
const TIMEOUT_LIMIT = Number(opt("--timeout-limit", "20"));
/** What fet-cl logs about reading its input: the original file may need converting (old formats) and the app's export never
 * does, so these two may differ, and nothing else may (as in scripts/w1-check.ts). */
const READING_LOGS = new Set(["out/logs/file_open.log", "out/logs/warnings.txt"]);

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
let cookie = "";

async function call(method: string, p: string, body?: BodyInit, type = "application/json"): Promise<Response> {
  const headers: Record<string, string> = { Origin: URL_, Cookie: cookie };
  if (body !== undefined) headers["Content-Type"] = type;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(URL_ + "/api/v1" + p, { method, headers, body });
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
}

async function json(method: string, p: string, body?: object) {
  const r = await call(method, p, body === undefined ? undefined : JSON.stringify(body));
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

function sourceOf(file: string): string {
  return file.startsWith("cases/") ? path.join(ROOT, "oracle", file) : path.join(EXAMPLES, file);
}

async function main() {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "oracle/golden/manifest.json"), "utf8"));
  const seeds: number[] = manifest.seeds;
  const glob = new RegExp("^" + IDS.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
  const cases: any[] = manifest.cases.filter((c: any) => glob.test(c.id));
  if (!existsSync(EXAMPLES)) throw new Error(`FET's examples are not in ${EXAMPLES}`);

  // A new organisation each run, so that no job left over from an earlier run counts towards its limit.
  const r = await call("POST", "/dev/sign-in", JSON.stringify({ email: `w4-check-${Date.now()}@example.org`, name: "W4 check" }));
  if (!r.ok) throw new Error("dev sign-in failed: " + r.status);
  cookie = r.headers.get("set-cookie")!.split(";")[0];
  const org = (await json("GET", "/me")).orgs[0].id as string;

  const failures: string[] = [];
  const fail = (s: string) => {
    failures.push(s);
    console.log("FAIL " + s);
  };
  const tally = { solved: 0, rejected: 0, timedOut: 0, solvedSooner: 0, files: 0, placements: 0, kept: 0, readingLogsDiffer: 0 };
  let done = 0;
  const t0 = Date.now();
  console.log(`${cases.length} cases, ${JOBS} at a time, through ${URL_}`);

  await pool(cases, JOBS, async (g) => {
    const name = path.basename(g.file);
    let tt: string | null = null;
    try {
      const up = await call("POST", `/orgs/${org}/timetables?name=${encodeURIComponent(name)}`, readFileSync(sourceOf(g.file)), "application/octet-stream");
      const upBody = await up.json();
      if (up.status !== 201) return fail(`${g.id}: the app refuses the file: ${upBody.error}`);
      tt = upBody.id as string;
      const timedOut = g.outcome === "timed out";
      const limit = timedOut ? TIMEOUT_LIMIT : Math.max(TIMELIMIT, g.timelimit_seconds);
      const { id } = await json("POST", `/orgs/${org}/timetables/${tt}/jobs`, { timeLimitSeconds: limit, seeds });
      let job: any;
      for (;;) {
        await new Promise((res) => setTimeout(res, 1000));
        job = await json("GET", `/orgs/${org}/jobs/${id}`);
        if (job.state !== "queued" && job.state !== "running") break;
      }
      const files: { path: string }[] = await json("GET", `/orgs/${org}/jobs/${id}/files`);
      const bytes = new Map<string, Buffer>();
      for (const f of files) {
        const res = await call("GET", `/orgs/${org}/jobs/${id}/files/${f.path.split("/").map(encodeURIComponent).join("/")}`);
        if (!res.ok) return fail(`${g.id}: ${f.path} can't be downloaded (${res.status})`);
        bytes.set("out/" + f.path, Buffer.from(await res.arrayBuffer()));
      }

      if (timedOut) {
        // A faster engine or machine may solve within the limit a case the original couldn't in 60 s. Nothing to compare it with
        // then, but the app must show a whole timetable.
        if (job.outcome === "solved") {
          if (job.state !== "finished" || !job.result?.placements?.length || job.result.placements.some((p: any) => p.day === null)) return fail(`${g.id}: solved, but the app shows no whole timetable`);
          tally.solvedSooner++;
          return;
        }
        if (job.outcome !== "timed out") return fail(`${g.id}: the original timed out, the app's job is ${job.outcome}`);
        const folder = job.result?.folder as string | undefined;
        if (!folder?.endsWith("-highest")) return fail(`${g.id}: no best-so-far timetable (${folder})`);
        if (!job.result.placements.some((p: any) => p.day !== null)) return fail(`${g.id}: the best-so-far timetable places nothing`);
        const d = job.result.difficult;
        if (!d || (d.suspect === null && !d.chain.length)) return fail(`${g.id}: FET's difficult activities were not read`);
        tally.timedOut++;
        return;
      }

      const want: Record<string, { sha256: string }> = Object.fromEntries(Object.entries(g.outputs as Record<string, { sha256: string }>).filter(([k]) => k.startsWith("out/")));
      const got: Record<string, string> = {};
      for (const [k, b] of bytes) got[k] = sha(normalize(k, b));
      const missing = Object.keys(want).filter((k) => !(k in got) && !READING_LOGS.has(k));
      const extra = Object.keys(got).filter((k) => !(k in want) && !READING_LOGS.has(k));
      const differ = Object.keys(want).filter((k) => k in got && got[k] !== want[k].sha256 && !READING_LOGS.has(k));
      if (Object.keys(want).some((k) => READING_LOGS.has(k) && got[k] !== want[k].sha256)) tally.readingLogsDiffer++;
      if (missing.length || extra.length || differ.length) {
        return fail(`${g.id}: ${missing.length} files missing, ${extra.length} extra, ${differ.length} differ ${[...missing, ...extra, ...differ].slice(0, 3).join(", ")}`);
      }
      tally.files += Object.keys(want).length;

      if (g.outcome === "rejected") {
        if (job.state !== "failed" || job.outcome !== "rejected") return fail(`${g.id}: the original refused it, the app's job is ${job.state}/${job.outcome}`);
        const errs = bytes.get("out/logs/errors.txt");
        if (errs && !job.result?.errors?.length) return fail(`${g.id}: FET's errors are not shown`);
        tally.rejected++;
        return;
      }

      if (job.outcome !== "solved" || job.state !== "finished") return fail(`${g.id}: the original solved it, the app's job is ${job.state}/${job.outcome}`);
      // The placements the app shows are those of *_activities.xml, read against the revision the job ran on.
      const stem = name.slice(0, -4);
      const xml = bytes.get(`out/timetables/${stem}/${stem}_activities.xml`);
      if (!xml) return fail(`${g.id}: no ${stem}_activities.xml`);
      const rev = await json("GET", `/orgs/${org}/timetables/${tt}/model?rev=${job.revision}`);
      const places = readActivitiesXml(xml.toString("utf8"), rev.model);
      if (JSON.stringify(places) !== JSON.stringify(job.result.placements)) return fail(`${g.id}: the app's placements differ from ${stem}_activities.xml`);
      tally.placements += places.length;
      // Keeping it: the new revision is FET's data-and-timetable file, read as the app reads any file.
      const kept = await json("POST", `/orgs/${org}/jobs/${id}/keep`);
      const fet = bytes.get(`out/timetables/${stem}/${stem}_data_and_timetable.fet`)!;
      const back = readFet(fet);
      const head = await json("GET", `/orgs/${org}/timetables/${tt}/model?rev=${kept.revision}`);
      if (!back.ok || JSON.stringify(back.model) !== JSON.stringify(head.model)) return fail(`${g.id}: the kept revision is not FET's data-and-timetable file`);
      tally.kept++;
      tally.solved++;
    } catch (e) {
      fail(`${g.id}: ${(e as Error).message}`);
    } finally {
      if (tt) await call("DELETE", `/orgs/${org}/timetables/${tt}`).catch(() => null);
      done++;
      if (done % 10 === 0) console.log(`   ${done}/${cases.length}, ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  });

  const want = (o: string) => cases.filter((c) => c.outcome === o).length;
  console.log(`solved: ${tally.solved} of ${want("solved")} give every output file of the original's run (${tally.files} files in all, with the refused ones), ${tally.placements} placements shown as FET wrote them, ${tally.kept} kept as revisions`);
  console.log(`refused: ${tally.rejected} of ${want("rejected")} give the same files and show FET's errors`);
  console.log(`timed out: ${tally.timedOut} of ${want("timed out")} stop with the best timetable so far and where FET got stuck (limit ${TIMEOUT_LIMIT} s); ${tally.solvedSooner} solved within it instead`);
  console.log(`the logs of reading the input differ for ${tally.readingLogsDiffer}, as the export needs no converting`);
  console.log(failures.length ? `${failures.length} failures` : "W4 check passed");
  process.exit(failures.length ? 1 : 0);
}

main();

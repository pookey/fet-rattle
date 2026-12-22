// The three checks of the translator (docs/design/webapp.md, "The translator, and how it is tested"), on every FET example
// file and every hand-made case in oracle/cases:
//   1. round trip: import, export, and compare byte for byte with what FET itself writes when it opens and saves the file
//      (and the descriptions of every constraint with FET's own);
//   2. re-solve: run stock fet-cl on the export with the golden seeds and time limit, and compare every output file with
//      the original's recorded run (oracle/golden/manifest.json), for every case that the original solved;
//   3. results back: import each generated *_data_and_timetable.fet; every activity's place equals its place in
//      *_activities.xml, and exporting it gives FET's file again.
//
//   npx tsx scripts/w1-check.ts [--skip-resolve] [--ids GLOB] [--workers 2] [--image fet-app-readwrite] [--work DIR]
//                               [--timelimit SECONDS] [--reuse]
//
// Needs FET's source in upstream/fet-7.14.1 (for its examples) and the image of app/Dockerfile's `readwrite` target:
//   docker build -f app/Dockerfile --target readwrite -t fet-app-readwrite .
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { contextOf, longDescription, shortDescription } from "../src/translator/describe.js";
import { readFet } from "../src/translator/read.js";
import { readActivitiesXml } from "../src/translator/results.js";
import { writeFet } from "../src/translator/write.js";
import { normalize } from "./normalize.js";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../..");
const EXAMPLES = path.join(ROOT, "upstream/fet-7.14.1/examples");
const CASES = path.join(ROOT, "oracle/cases");
const SEEDS = [1234567, 2345678, 3456789, 4567890, 5678901, 6789012];

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const IMAGE = opt("--image", "fet-app-readwrite");
const WORKERS = Number(opt("--workers", "2"));
const WORK = path.resolve(opt("--work", path.join(os.tmpdir(), "fet-w1-check")));
const IDS = opt("--ids", "*");
/** The original's runs had 60 seconds; a slower machine needs longer to reach the same timetable. With the same seeds the
 * search is the same whatever the limit, so a case that the original solved gives the same files given more time. */
const TIMELIMIT = Number(opt("--timelimit", "0"));
const skipResolve = args.includes("--skip-resolve");
/** Use the outputs of an earlier run in the same work folder. */
const reuse = args.includes("--reuse");
/** What fet-cl logs about reading its input: the original file may need converting (old formats) and the export never
 * does, so these two may differ, and nothing else may. */
const READING_LOGS = new Set(["out/logs/file_open.log", "out/logs/warnings.txt"]);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith(".fet")) out.push(p);
  }
  return out;
}

/** The same files and ids as oracle/run.py. */
function exampleFiles(): { rel: string; abs: string; id: string }[] {
  if (!existsSync(EXAMPLES)) throw new Error(`FET's examples are not in ${EXAMPLES}: unpack fet-7.14.1.tar.xz into upstream/`);
  const rels = walk(EXAMPLES).map((p) => path.relative(EXAMPLES, p));
  if (existsSync(CASES)) rels.push(...readdirSync(CASES).filter((f) => f.endsWith(".fet")).map((f) => "cases/" + f));
  rels.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const glob = new RegExp("^" + IDS.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
  return rels
    .map((rel) => ({ rel, abs: rel.startsWith("cases/") ? path.join(ROOT, "oracle", rel) : path.join(EXAMPLES, rel), id: rel.slice(0, -4).replaceAll("/", "__").replaceAll(" ", "_") }))
    .filter((f) => glob.test(f.id) || glob.test(f.rel));
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

function filesUnder(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p, base));
    else out.push(path.relative(base, p));
  }
  return out;
}

async function main() {
  const files = exampleFiles();
  console.log(`${files.length} files; work folder ${WORK}`);
  if (!reuse) rmSync(WORK, { recursive: true, force: true });
  const failures: string[] = [];
  const fail = (s: string) => {
    failures.push(s);
    console.log("FAIL " + s);
  };

  // ---- 1. round trip
  const rw = path.join(WORK, "readwrite");
  mkdirSync(path.join(rw, "in"), { recursive: true });
  mkdirSync(path.join(rw, "out"), { recursive: true });
  files.forEach((f, i) => copyFileSync(f.abs, path.join(rw, "in", `${i}.fet`)));
  const t0 = Date.now();
  await run("docker", ["run", "--rm", "--network", "none", "-e", "LANG=C.UTF-8", "-v", `${rw}:/w`, IMAGE, "/w/in", "/w/out", "text"], { maxBuffer: 1 << 28 });
  console.log(`FET read and wrote them in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  let same = 0;
  let refusedBoth = 0;
  let descriptions = 0;
  const t1 = Date.now();
  files.forEach((f, i) => {
    const status = readFileSync(path.join(rw, "out", `${i}.status`), "utf8").trim();
    const r = readFet(readFileSync(f.abs));
    if (status !== "exit 0") {
      if (r.ok) fail(`round trip ${f.rel}: FET refuses it (${status}) but the app imports it`);
      else refusedBoth++;
      return;
    }
    if (!r.ok) return fail(`round trip ${f.rel}: FET reads it but the app refuses it: ${r.error}`);
    const want = readFileSync(path.join(rw, "out", `${i}.fet`));
    const got = Buffer.from(writeFet(r.model), "utf8");
    if (!want.equals(got)) return fail(`round trip ${f.rel}: the export differs from FET's own rewrite`);
    // Exporting what was read from FET's rewrite gives the same again.
    const again = readFet(want);
    if (!again.ok || writeFet(again.model) !== got.toString("utf8")) return fail(`round trip ${f.rel}: reading the export again changes it`);
    const ctx = contextOf(r.model);
    const text = [...r.model.timeConstraints, ...r.model.spaceConstraints].map((c) => shortDescription(ctx, c) + "\n" + longDescription(ctx, c) + "\n").join("");
    const wantText = readFileSync(path.join(rw, "out", `${i}.text`), "utf8");
    if (text !== wantText) return fail(`round trip ${f.rel}: constraint descriptions differ from FET's`);
    descriptions += r.model.timeConstraints.length + r.model.spaceConstraints.length;
    same++;
  });
  console.log(`1. round trip: ${same} files byte-identical to FET's rewrite, with ${descriptions} constraint descriptions equal to FET's; ${refusedBoth} refused by both; ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  if (skipResolve) return finish(failures);

  // ---- 2. re-solve, and 3. results back
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "oracle/golden/manifest.json"), "utf8"));
  const golden = new Map<string, any>(manifest.cases.map((c: any) => [c.id, c]));
  const solved = files.filter((f) => golden.get(f.id)?.outcome === "solved");
  console.log(`2. re-solve: ${solved.length} cases that the original solved, ${WORKERS} at a time`);
  let resolvedSame = 0;
  let readingLogsDiffer = 0;
  let backSame = 0;
  let placements = 0;
  let done = 0;
  await pool(solved, WORKERS, async (f) => {
    const g = golden.get(f.id);
    const dir = path.join(WORK, "resolve", f.id);
    const name = path.basename(f.rel);
    const resultTxt = path.join(dir, "out", "logs", "result.txt");
    const fresh = !(reuse && existsSync(resultTxt) && readFileSync(resultTxt, "utf8").includes("Generation successful"));
    if (fresh) rmSync(dir, { recursive: true, force: true });
    mkdirSync(path.join(dir, "in"), { recursive: true });
    const r = readFet(readFileSync(f.abs));
    if (!r.ok) return fail(`re-solve ${f.rel}: refused: ${r.error}`);
    writeFileSync(path.join(dir, "in", name), writeFet(r.model));
    const cmd = ["run", "--rm", "--network", "none", "--cpus", "2", "-e", "LANG=C.UTF-8", "--entrypoint", "fet-cl", "-v", `${dir}:/w`, IMAGE,
      "--inputfile=/w/in/" + name, "--outputdir=/w/out", `--timelimitseconds=${TIMELIMIT || g.timelimit_seconds}`, "--exportcsv=true",
      ...["s10", "s11", "s12", "s20", "s21", "s22"].map((k, i) => `--randomseed${k}=${SEEDS[i]}`)];
    let stdout = "";
    if (fresh) {
      try {
        stdout = (await run("docker", cmd, { maxBuffer: 1 << 26, timeout: ((TIMELIMIT || g.timelimit_seconds) + 90) * 1000 })).stdout;
      } catch (e: any) {
        stdout = e.stdout ?? "";
      }
      writeFileSync(path.join(dir, "stdout.txt"), stdout);
    } else stdout = readFileSync(path.join(dir, "out", "logs", "result.txt"), "utf8"); // it holds the same last line
    done++;
    const outputs: Record<string, string> = {};
    for (const rel of filesUnder(path.join(dir, "out"))) {
      const key = "out/" + rel.split(path.sep).join("/");
      outputs[key] = sha(normalize(key, readFileSync(path.join(dir, "out", rel))));
    }
    const want: Record<string, { sha256: string }> = g.outputs;
    const missing = Object.keys(want).filter((k) => !(k in outputs) && !READING_LOGS.has(k));
    const extra = Object.keys(outputs).filter((k) => !(k in want) && !READING_LOGS.has(k));
    const differ = Object.keys(want).filter((k) => k in outputs && outputs[k] !== want[k].sha256 && !READING_LOGS.has(k));
    if (Object.keys(want).some((k) => READING_LOGS.has(k) && outputs[k] !== want[k].sha256)) readingLogsDiffer++;
    const ok = stdout.includes("Generation successful") && !missing.length && !extra.length && !differ.length;
    if (!ok) fail(`re-solve ${f.rel}: ${stdout.includes("Generation successful") ? "" : "not solved; "}${missing.length} files missing, ${extra.length} extra, ${differ.length} differ${differ.length ? ` (${differ.slice(0, 3).join(", ")})` : ""}`);
    else resolvedSame++;

    // 3. results back
    const base = name.slice(0, -4);
    const tdir = path.join(dir, "out", "timetables", base);
    const dataFile = path.join(tdir, `${base}_data_and_timetable.fet`);
    const actFile = path.join(tdir, `${base}_activities.xml`);
    if (!existsSync(dataFile) || !existsSync(actFile)) return fail(`results back ${f.rel}: no result files`);
    const bytes = readFileSync(dataFile);
    const back = readFet(bytes);
    if (!back.ok) return fail(`results back ${f.rel}: the generated file is refused: ${back.error}`);
    if (writeFet(back.model) !== bytes.toString("utf8")) return fail(`results back ${f.rel}: exporting the generated file doesn't give FET's file`);
    const places = readActivitiesXml(readFileSync(actFile, "utf8"), back.model);
    const times = new Map<number, any>();
    const rooms = new Map<number, any>();
    for (const c of back.model.timeConstraints) if (c.type === "ActivityPreferredStartingTime" && c.weight === 100 && c.active) times.set(c.values.ActivityId as number, c.values);
    for (const c of back.model.spaceConstraints) if (c.type === "ActivityPreferredRoom" && c.weight === 100 && c.active) rooms.set(c.values.ActivityId as number, c.values);
    for (const p of places) {
      const t = times.get(p.activityId);
      if (!t || t.Day !== p.day || t.Hour !== p.hour) return fail(`results back ${f.rel}: activity ${p.activityId} has another time`);
      if (p.room) {
        const q = rooms.get(p.activityId);
        // Real rooms as a set: a locked constraint that was already in the file keeps its own order, and FET adds no
        // duplicate for the place it found (Rules::addSpaceConstraint compares them as a set).
        if (!q || q.Room !== p.room || JSON.stringify([...(q.RealRooms as string[])].sort()) !== JSON.stringify([...p.realRooms].sort())) return fail(`results back ${f.rel}: activity ${p.activityId} has another room`);
      }
    }
    placements += places.length;
    backSame++;
    if (done % 20 === 0) console.log(`   ${done}/${solved.length}`);
  });
  console.log(`2. re-solve: ${resolvedSame} of ${solved.length} give every output file of the original's recorded run (the logs of reading the input differ for ${readingLogsDiffer}, as the export needs no converting)`);
  console.log(`3. results back: ${backSame} of ${solved.length}, ${placements} activities in the same place`);
  finish(failures);
}

function finish(failures: string[]) {
  console.log(failures.length ? `${failures.length} failures` : "All checks passed");
  process.exit(failures.length ? 1 : 0);
}

main();

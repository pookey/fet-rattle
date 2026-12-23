// FET's CSV export (src/translator/csv.ts) against what FET 7.14.1's fet-cl --exportcsv=true wrote for every golden run
// (oracle/golden/manifest.json keeps each file's SHA-256): the eight data files for every run that read its file, and
// timetable.csv for every solved run whose activities.xml was kept (oracle/golden/cases).
// With --run N, also runs fet-cl itself (the image of app/Dockerfile's `app` target) on N examples, every one with virtual rooms
// first, each with another choice of separator, quotes and heading, and compares all nine files, timetable.csv from its
// activities.xml when it solved.
//   npx tsx scripts/csv-check.ts [--show N] [--run N] [--image timetabler:local] [--timelimit 20]
// Needs FET's examples in upstream/fet-7.14.1/examples.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { CSV_FILES, type CsvOptions, exportCsv } from "../src/translator/csv.js";
import { readFet } from "../src/translator/read.js";
import { readActivitiesXml } from "../src/translator/results.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const EXAMPLES = path.join(ROOT, "upstream/fet-7.14.1/examples");
const GOLDEN = path.join(ROOT, "oracle/golden");
const showAt = process.argv.indexOf("--show");
const show = showAt > 0 ? Number(process.argv[showAt + 1]) : 3;
const sha = (s: string) => createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex");
const manifest = JSON.parse(readFileSync(path.join(GOLDEN, "manifest.json"), "utf8"));
let files = 0;
let same = 0;
let runs = 0;
let timetables = 0;
const differ: string[] = [];
const counts = new Map<string, [number, number]>();
for (const c of manifest.cases as { id: string; file: string; outcome: string; outputs: Record<string, { sha256: string }> }[]) {
  const abs = c.file.startsWith("cases/") ? path.join(ROOT, "oracle", c.file) : path.join(EXAMPLES, c.file);
  const base = path.basename(c.file, ".fet");
  const prefix = `out/csv/${base}/${base}_`;
  if (!Object.keys(c.outputs).some((k) => k.startsWith(prefix))) continue;
  const r = readFet(readFileSync(abs));
  if (!r.ok) {
    differ.push(`${c.id}: refused: ${r.error}`);
    continue;
  }
  runs++;
  let placements = null;
  const act = path.join(GOLDEN, "cases", c.id, `out__timetables__${base}__${base}_activities.xml.gz`);
  if (c.outcome === "solved" && existsSync(act)) placements = readActivitiesXml(gunzipSync(readFileSync(act)).toString("utf8"), r.model);
  const ours = exportCsv(r.model, placements);
  for (const name of CSV_FILES) {
    const want = c.outputs[prefix + name];
    if (!want || (name === "timetable.csv" && !placements)) continue;
    if (name === "timetable.csv") timetables++;
    files++;
    const n = counts.get(name) ?? [0, 0];
    n[1]++;
    if (sha(ours[name]) === want.sha256) {
      same++;
      n[0]++;
    } else differ.push(`${c.id}: ${name}`);
    counts.set(name, n);
  }
}
for (const [name, [a, b]] of counts) console.log(`${name}: ${a}/${b}`);
console.log(`${runs} runs, ${timetables} timetables: ${same}/${files} files the same as FET's`);
for (const d of differ.slice(0, show)) console.log("  differs: " + d);
if (same !== files || !files) process.exitCode = 1;

const opt = (name: string, dflt: string) => (process.argv.indexOf(name) > 0 ? process.argv[process.argv.indexOf(name) + 1] : dflt);
const RUN = Number(opt("--run", "0"));
if (RUN > 0) {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".fet") ? [path.join(d, e.name)] : []));
  const all = walk(EXAMPLES).sort();
  const virtual = all.filter((f) => readFileSync(f, "utf8").includes("<Virtual>true</Virtual>"));
  const rest = all.filter((f) => !virtual.includes(f));
  const picked = [...virtual, ...rest.filter((_, i) => i % Math.max(1, Math.floor(rest.length / RUN)) === 0)].slice(0, RUN);
  const variants: [CsvOptions, string[]][] = [
    [{ fieldSeparator: ",", textQuote: '"', head: true }, []],
    [{ fieldSeparator: ";", textQuote: "'", head: false }, ["--fieldseparatorcsv=semicolon", "--quotescsv=singlequotes", "--firstlineisheadingcsv=false"]],
    [{ fieldSeparator: "|", textQuote: "", head: true }, ["--fieldseparatorcsv=verticalbar", "--quotescsv=none"]],
  ];
  let rFiles = 0;
  let rSame = 0;
  let rTimetables = 0;
  const rDiffer: string[] = [];
  picked.forEach((abs, i) => {
    const [o, flags] = variants[i % variants.length];
    const work = mkdtempSync(path.join(os.tmpdir(), "csv-"));
    try {
      const base = path.basename(abs, ".fet");
      mkdirSync(path.join(work, "in"));
      writeFileSync(path.join(work, "in", base + ".fet"), readFileSync(abs));
      try {
        execFileSync("docker", ["run", "--rm", "--network", "none", "--user", `${process.getuid?.() ?? 0}`, "-e", "LANG=C.UTF-8", "--entrypoint", "fet-cl", "-v", `${work}:/w`, opt("--image", "timetabler:local"),
          `--inputfile=/w/in/${base}.fet`, "--outputdir=/w/out", `--timelimitseconds=${opt("--timelimit", "20")}`, "--exportcsv=true", ...flags], { stdio: "ignore", timeout: 300000 });
      } catch {
        // A run that doesn't solve still writes the data files.
      }
      const r = readFet(readFileSync(abs));
      if (!r.ok) return rDiffer.push(`${base}: refused: ${r.error}`);
      const act = path.join(work, "out", "timetables", base, `${base}_activities.xml`);
      const placements = existsSync(act) ? readActivitiesXml(readFileSync(act, "utf8"), r.model) : null;
      const ours = exportCsv(r.model, placements, o);
      for (const name of CSV_FILES) {
        if (name === "timetable.csv" && !placements) continue;
        const theirs = path.join(work, "out", "csv", base, `${base}_${name}`);
        if (!existsSync(theirs)) {
          rDiffer.push(`${base}: FET wrote no ${name}`);
          continue;
        }
        rFiles++;
        if (name === "timetable.csv") rTimetables++;
        if (readFileSync(theirs, "utf8") === ours[name]) rSame++;
        else rDiffer.push(`${base} (${flags.join(" ") || "defaults"}): ${name}`);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
  console.log(`fet-cl run now on ${picked.length} examples (${Math.min(virtual.length, picked.length)} with virtual rooms), ${rTimetables} timetables: ${rSame}/${rFiles} files the same`);
  for (const d of rDiffer.slice(0, show)) console.log("  differs: " + d);
  if (rSame !== rFiles || !rFiles) process.exitCode = 1;
}

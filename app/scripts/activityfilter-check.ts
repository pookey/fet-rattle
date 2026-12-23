// The three texts FET's advanced lock filter searches (src/edit/activityfilter.ts) against FET's own: the `activities` mode of
// tools/schema/reference/driver.cpp prints Activity::getDescription, getDetailedDescription and
// getDetailedDescriptionWithConstraints for every activity of every example (and oracle case), read by FET's Rules::read.
//   npm run check:activity-filter -- [--image fet-app-readwrite:activities] [--work DIR] [--show N] [--reuse]
// Build the image: docker build --target readwrite -t fet-app-readwrite:activities -f app/Dockerfile . (see app/README.md).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describer } from "../src/edit/activityfilter.js";
import { readFet } from "../src/translator/read.js";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const IMAGE = opt("--image", "fet-app-readwrite:activities");
const WORK = path.resolve(opt("--work", path.join(os.tmpdir(), "fet-activityfilter-check")));
const show = Number(opt("--show", "3"));

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith(".fet")) out.push(p);
  }
  return out.sort();
}

function firstDiff(a: string, b: string): string {
  const la = a.split("\n");
  const lb = b.split("\n");
  for (let i = 0; i < Math.max(la.length, lb.length); i++) if (la[i] !== lb[i]) return `line ${i + 1}: FET ${JSON.stringify(la[i] ?? "(end)")}, ours ${JSON.stringify(lb[i] ?? "(end)")}`;
  return "";
}

const files = [...walk(path.join(ROOT, "upstream/fet-7.14.1/examples")), ...walk(path.join(ROOT, "oracle/cases"))];
// --reuse reads FET's texts from an earlier run (they take FET a few minutes and 7 GB).
if (!args.includes("--reuse")) {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(path.join(WORK, "in"), { recursive: true });
  mkdirSync(path.join(WORK, "out"), { recursive: true });
  files.forEach((f, i) => copyFileSync(f, path.join(WORK, "in", `${i}.fet`)));
  await run("docker", ["run", "--rm", "--network", "none", "--user", String(process.getuid?.() ?? 0), "-e", "LANG=C.UTF-8", "-v", `${WORK}:/w`, IMAGE, "/w/in", "/w/out", "activities"], { maxBuffer: 1 << 28 });
}
const counts = { description: [0, 0], detailed: [0, 0], withConstraints: [0, 0] };
let read = 0;
const differ: string[] = [];
files.forEach((f, i) => {
  const out = path.join(WORK, "out", `${i}.activities`);
  if (!existsSync(out)) return;
  const r = readFet(readFileSync(f));
  if (!r.ok) {
    differ.push(`${path.relative(ROOT, f)}: FET reads it, the app doesn't`);
    return;
  }
  read++;
  // Read as bytes: the texts with constraints of a large example come to most of a gigabyte, more than one string can hold.
  const bytes = readFileSync(out);
  let at = 0;
  const next = () => {
    const end = bytes.indexOf("\x1e\n", at);
    if (end < 0) return undefined;
    const text = bytes.toString("utf8", at, end);
    at = end + 2;
    return text;
  };
  const d = describer(r.model);
  r.model.activities.forEach((a) => {
    const want = { description: next()?.replace(/\n$/, ""), detailed: next(), withConstraints: next() };
    for (const on of ["description", "detailed", "withConstraints"] as const) {
      const got = d[on](a);
      counts[on][1]++;
      if (got === want[on]) counts[on][0]++;
      else differ.push(`${path.relative(ROOT, f)} activity ${a.id} ${on}: ${firstDiff(want[on] ?? "", got)}`);
    }
  });
});
console.log(`${read} files read by both`);
for (const [on, [same, all]] of Object.entries(counts)) console.log(`  ${on}: ${same} of ${all} the same`);
if (differ.length) {
  console.log(`${differ.length} differ:\n  ${differ.slice(0, show).join("\n  ")}`);
  process.exit(1);
}

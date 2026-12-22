// The activity planning tables (src/edit/planning.ts) against FET's own: the `planning` mode of tools/schema/reference/driver.cpp
// prints, for every example and oracle case read by FET's Rules::read, the tables of ActivityPlanningForm (updateTables_*) for
// each choice of "Active / Inactive / All", "Show teachers" and "Show tags". FET runs under the C locale there, so its sorted
// lines are in code point order, which this check passes to the app.
//   npm run check:planning -- [--image fet-app-readwrite:planning] [--work DIR] [--show N] [--reuse]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { cellText, codePoints, plan, SHOWN, studentsLabel, subjectLabel, teacherCellText, teacherLabel } from "../src/edit/planning.js";
import { readFet } from "../src/translator/read.js";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const IMAGE = opt("--image", "fet-app-readwrite:planning");
const WORK = path.resolve(opt("--work", path.join(os.tmpdir(), "fet-planning-check")));
const show = Number(opt("--show", "5"));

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

const files = [...walk(path.join(ROOT, "upstream/fet-7.14.1/examples")), ...walk(path.join(ROOT, "oracle/cases"))];
if (!args.includes("--reuse")) {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(path.join(WORK, "in"), { recursive: true });
  mkdirSync(path.join(WORK, "out"), { recursive: true });
  files.forEach((f, i) => copyFileSync(f, path.join(WORK, "in", `${i}.fet`)));
  await run("docker", ["run", "--rm", "--network", "none", "--user", String(process.getuid?.() ?? 0), "-e", "LANG=C.UTF-8", "-v", `${WORK}:/w`, IMAGE, "/w/in", "/w/out", "planning"], { maxBuffer: 1 << 28 });
}

/** The app's records, in the order the driver writes them. */
function ours(m: Parameters<typeof plan>[0]): string[] {
  const out: string[] = [];
  for (const [si, shown] of SHOWN.entries())
    for (const teachers of [false, true])
      for (const tags of [false, true]) {
        out.push(`== ${si} ${Number(teachers)} ${Number(tags)}\n`);
        const p = plan(m, { shown, teachers, tags, compare: codePoints });
        p.students.forEach((s, i) => {
          out.push(`S ${studentsLabel(s)}\n`);
          p.cells[i].forEach((c, j) => c && out.push(`C ${i} ${j} ${cellText(c)}\n`));
        });
        for (const s of p.subjects) out.push(`J ${subjectLabel(s)}\n`);
        for (const t of p.teachers) out.push(`T ${teacherLabel(t)}\n`, `${t.target}\n`, teacherCellText(t.subjects), teacherCellText(t.students));
      }
  return out;
}

let read = 0, records = 0, same = 0;
const differ: string[] = [];
files.forEach((f, i) => {
  const out = path.join(WORK, "out", `${i}.planning`);
  if (!existsSync(out)) return;
  const r = readFet(readFileSync(f));
  if (!r.ok) {
    differ.push(`${path.relative(ROOT, f)}: FET reads it, the app doesn't`);
    return;
  }
  read++;
  const fet = readFileSync(out, "utf8").split("\x1e\n");
  fet.pop();
  const app = ours(r.model);
  records += fet.length;
  let bad = fet.length !== app.length ? `${fet.length} records from FET, ${app.length} from the app` : "";
  for (let k = 0; k < fet.length; k++) {
    if (fet[k] === app[k]) same++;
    else if (!bad) bad = `record ${k + 1}: FET ${JSON.stringify(fet[k])}, ours ${JSON.stringify(app[k])}`;
  }
  if (bad) differ.push(`${path.relative(ROOT, f)}: ${bad}`);
});
console.log(`${read} files read by both; ${same} of ${records} records the same`);
if (differ.length) {
  console.log(`${differ.length} files differ:\n  ${differ.slice(0, show).join("\n  ")}`);
  process.exit(1);
}

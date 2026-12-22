// FET's CSV import (src/edit/importcsv.ts) against FET's CSV export: for every example, the files that FET's export writes
// (src/translator/csv.ts, itself checked against fet-cl by check:csv) are imported, in FET's order (activity tags, rooms and
// buildings, subjects, teachers, students, activities, teachers' not available times), into a timetable with only the same days
// and hours, each through the edit that the app makes, and the result is exported again. Each file must come back as it was,
// except where the import can't bring back what the file leaves out; those differences are counted by reason.
// With FET's own heading the import makes FET's guess of the columns (`detect`), so this covers that too.
//   npx tsx scripts/csv-import-check.ts [--show N]
// Needs FET's examples in upstream/fet-7.14.1/examples.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { applyEdit, type Edit } from "../src/edit/index.js";
import { type CsvKind, detect, fetColumns } from "../src/edit/importcsv.js";
import { CSV_FILES, type CsvOptions, exportCsv } from "../src/translator/csv.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const EXAMPLES = path.join(ROOT, "upstream/fet-7.14.1/examples");
const showAt = process.argv.indexOf("--show");
const show = showAt > 0 ? Number(process.argv[showAt + 1]) : 3;

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir).sort()) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith(".fet")) out.push(p);
  }
  return out;
}

const ORDER: [CsvKind, (typeof CSV_FILES)[number]][] = [
  ["activityTags", "activity_tags.csv"],
  ["rooms", "rooms_and_buildings.csv"],
  ["subjects", "subjects.csv"],
  ["teachers", "teachers.csv"],
  ["students", "students.csv"],
  ["activities", "activities.csv"],
  ["teacherNotAvailable", "teacher_not_available.csv"],
];

function empty(m: FetModel): FetModel {
  const e = structuredClone(m);
  Object.assign(e, { subjects: [], activityTags: [], teachers: [], studentsSets: [], years: [], activities: [], buildings: [], rooms: [], spaceConstraints: [], initialOrder: [] });
  // FET's new file has the basic compulsory constraints.
  e.timeConstraints = m.timeConstraints.filter((c) => c.type === "BasicCompulsoryTime");
  e.spaceConstraints = m.spaceConstraints.filter((c) => c.type === "BasicCompulsorySpace");
  return e;
}

/** Why a file can't come back the same, when it can't: what the file leaves out. */
function reason(m: FetModel, file: string, variant: CsvOptions): string | null {
  const all = [...m.teachers, ...m.subjects, ...m.activityTags, ...m.studentsSets, ...m.rooms, ...m.buildings].flatMap((x) => [x.name, x.comments]);
  if (variant.textQuote === "'" && all.some((n) => /["']/.test(n))) return "with single quotes, FET's export doubles double quotes, not single ones";
  if (file === "rooms_and_buildings.csv" && m.rooms.some((r) => r.virtual)) return "virtual rooms are exported as real rooms";
  if (file === "rooms_and_buildings.csv" && m.buildings.some((b) => !m.rooms.some((r) => r.building === b.name))) return "a building without rooms isn't exported";
  const names = [...m.teachers, ...m.subjects, ...m.activityTags, ...m.studentsSets, ...m.rooms].map((x) => x.name);
  if (["teachers.csv", "activities.csv", "activity_tags.csv", "subjects.csv", "students.csv", "teacher_not_available.csv"].includes(file) && names.some((n) => /[\r\n]/.test(n)))
    return "a name has a line break, and FET reads a file line by line";
  const parts = [...m.teachers, ...m.activityTags, ...m.studentsSets].map((x) => x.name);
  if (["activities.csv", "activity_tags.csv", "teachers.csv"].includes(file) && parts.some((n) => /[+|]/.test(n))) return "a name has '+' or '|', which FET reads as two names";
  if (file === "activities.csv" && m.activities.some((a) => !a.active)) return "inactive activities come back active";
  const groups = new Map<number, number[]>();
  for (const a of m.activities) if (a.groupId) groups.set(a.groupId, [...(groups.get(a.groupId) ?? []), a.duration]);
  if (file === "activities.csv" && [...groups.values()].some((d) => d.length === 1)) return "a split activity of one part comes back as a single activity";
  if (file === "activities.csv" && m.activities.some((a) => a.groupId && a.totalDuration !== groups.get(a.groupId)!.reduce((x, y) => x + y, 0)))
    return "the data's total duration isn't the sum of its parts, so FET skips the line";
  if (file === "teacher_not_available.csv" && m.days.length > m.hours.length) return "FET reads the comments from column hours + 3, not days + 3";
  return null;
}

/** FET's own export, whose heading the import recognises; then semicolons, single quotes and no heading, with the columns given. */
const VARIANTS: CsvOptions[] = [
  { fieldSeparator: ",", textQuote: '"', head: true },
  { fieldSeparator: ";", textQuote: "'", head: false },
];
let examples = 0;
let files = 0;
let same = 0;
const explained = new Map<string, number>();
const differ: string[] = [];
const refused: string[] = [];
for (const file of walk(EXAMPLES)) {
  const r = readFet(readFileSync(file));
  if (!r.ok) continue;
  examples++;
  const name = path.relative(EXAMPLES, file);
  for (const variant of VARIANTS) check(r.model, name, variant);
}

function check(model: FetModel, name: string, variant: (typeof VARIANTS)[number]) {
  const r = { model };
  const want = exportCsv(r.model, null, variant);
  // FET's import of teachers' times takes only commas and double quotes.
  const order = variant === VARIANTS[0] ? ORDER : ORDER.filter(([k]) => k !== "teacherNotAvailable");
  let m = empty(r.model);
  for (const [kind, csv] of order) {
    const text = want[csv];
    const d = detect(kind, text);
    if (typeof d === "string") continue;
    if (variant === VARIANTS[0] && kind !== "teacherNotAvailable" && !d.known) throw new Error(`${name} ${csv}: FET's heading not recognised`);
    const guess = variant === VARIANTS[0] ? (d.known ?? { separator: ",", quote: '"', head: true, fields: {} }) : { separator: variant.fieldSeparator, quote: variant.textQuote, head: false, fields: fetColumns(kind as Exclude<CsvKind, "teacherNotAvailable">) };
    const edit = { op: "importCsv", kind, file: csv, text, separator: guess.separator, quote: guess.quote, head: guess.head, fields: guess.fields } as Edit;
    const a = applyEdit(m, edit);
    if (a.ok) m = a.model;
    else if (reason(r.model, csv, variant)) continue;
    else if (!a.refusal.startsWith("Nothing was imported.")) refused.push(`${name} ${csv}: ${a.refusal.split("\n")[0]}`);
  }
  const got = exportCsv(m, null, variant);
  for (const [, csv] of order) {
    files++;
    if (got[csv] === want[csv]) {
      same++;
      continue;
    }
    const why = reason(r.model, csv, variant);
    // Only the comments may differ there.
    const noComments = (t: string) => t.replace(/,"[^"]*"$/gm, "");
    if (why?.startsWith("FET reads the comments") && noComments(got[csv]) !== noComments(want[csv])) differ.push(`${name}: ${csv} (besides the comments)`);
    else if (why) explained.set(why, (explained.get(why) ?? 0) + 1);
    else differ.push(`${name}: ${csv} (${variant.fieldSeparator}${variant.textQuote})\n    want ${JSON.stringify(firstDiff(want[csv], got[csv]))}`);
  }
}

function firstDiff(a: string, b: string): [string, string] {
  const la = a.split("\n");
  const lb = b.split("\n");
  for (let i = 0; i < Math.max(la.length, lb.length); i++) if (la[i] !== lb[i]) return [la[i] ?? "(end)", lb[i] ?? "(end)"];
  return ["", ""];
}

console.log(`${examples} examples, ${files} files: ${same} came back the same`);
for (const [why, n] of explained) console.log(`  ${n} differ because ${why}`);
if (refused.length) console.log(`${refused.length} imports refused:\n  ${refused.slice(0, show).join("\n  ")}`);
if (differ.length) {
  console.log(`${differ.length} differ without a reason:\n  ${differ.slice(0, show).join("\n  ")}`);
  process.exit(1);
}
if (refused.length) process.exit(1);

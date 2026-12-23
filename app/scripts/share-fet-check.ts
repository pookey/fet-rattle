// Compares the app's sharing out of teachers (src/edit/teacherchoice.ts) with the patch for FET's own window
// (patches/fet-7.14.1-features/share-out-teachers.patch), on FET's example files with every subject of several teachers opened to them.
//
//   npx tsx scripts/share-fet-check.ts FOLDER [PART OF]     writes FOLDER/in/*.fet and the app's answers, FOLDER/app-PART.txt (a few minutes)
//   oracle/shareteachers/compare FOLDER/in/*.fet            FET's answers: sorted, the two are the same
//
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { choices, shareOut, withOptions } from "../src/edit/teacherchoice.js";
import type { Activity, FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const [folder, part = "0", of = "1"] = process.argv.slice(2);
if (!folder) throw new Error("Give a folder to write to");
const ROOT = new URL("../../upstream/fet-7.14.1/examples", import.meta.url).pathname;
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".fet") ? [path.join(d, e.name)] : []));

/** Opens every subject with two or more teachers to up to six of them. Every fifth teacher has no target, the others the hours they had. */
function open(m: FetModel) {
  const by = new Map<string, Set<string>>();
  const hours = new Map<string, number>();
  for (const a of m.activities) {
    if (!a.active) continue;
    if (a.teachers.length === 1) by.set(a.subject, (by.get(a.subject) ?? new Set()).add(a.teachers[0]));
    for (const t of a.teachers) hours.set(t, (hours.get(t) ?? 0) + a.duration);
  }
  m.teachers.forEach((t, i) => (t.target = i % 5 === 0 ? 0 : (hours.get(t.name) ?? 0)));
  const groups = new Map<string, Activity[]>();
  for (const a of m.activities) {
    const k = a.groupId ? `g${a.groupId}` : `a${a.id}`;
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  for (const l of groups.values()) {
    const [teacher] = l[0].teachers;
    const all = [...(by.get(l[0].subject) ?? [])];
    if (all.length < 2 || !l.every((a) => a.teachers.length === 1 && a.teachers[0] === teacher)) continue;
    const from = Math.max(0, all.indexOf(teacher));
    const list = Array.from({ length: Math.min(6, all.length) }, (_, i) => all[(from + i) % all.length]).sort();
    for (const a of l) (a.comments = withOptions(a.comments, list)), (a.teachers = []);
  }
}

/** Settles every fourth lesson, and makes it start together with one still open to its teacher, who then can't have both. */
function settle(m: FetModel) {
  const all = choices(m);
  const rest = all.filter((_, i) => i % 4 !== 0);
  const used = new Set<number>();
  for (const c of all.filter((_, i) => i % 4 === 0)) {
    for (const a of c.lessons) (a.comments = ""), (a.teachers = [c.options[0]]);
    const other = rest.find((o) => o.options.includes(c.options[0]) && o.options.length > 1 && !used.has(o.id) && o.lessons[0].duration === c.lessons[0].duration);
    if (!other) continue;
    used.add(other.id);
    m.timeConstraints.push({ type: "ActivitiesSameStartingTime", weight: 100, active: true, comments: "", values: { ActivityIds: [c.lessons[0].id, other.lessons[0].id] } });
  }
}

mkdirSync(path.join(folder, "in"), { recursive: true });
const files = walk(ROOT).filter((f) => statSync(f).size < 3e6).sort((a, b) => statSync(a).size - statSync(b).size);
const step = Math.max(1, Math.floor(files.length / 45));
let out = "";
const save = (name: string, m: FetModel) => {
  writeFileSync(path.join(folder, "in", name), writeFet(m));
  for (const seed of [1, 2]) for (const g of shareOut(m, { again: true, seed }).given) out += `${name}|${seed}|${g.id}|${g.teacher ?? ""}\n`;
};
files.filter((_, i) => i % step === 0).forEach((f, i) => {
  if (i % Number(of) !== Number(part)) return;
  const read = readFet(readFileSync(f, "utf8"));
  if (!read.ok) return;
  open(read.model);
  if (choices(read.model).filter((c) => !c.byHand && c.hours > 0).length < 5) return;
  const name = `${String(i).padStart(3, "0")}.fet`;
  save(name, read.model);
  if (i % 9 !== 0) return;
  settle(read.model);
  save(`x${name}`, read.model);
});
writeFileSync(path.join(folder, `app-${part}.txt`), out);

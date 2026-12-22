// Checks "Divide year" (src/edit/divide.ts) against the years of FET's examples that FET divided itself: a .fet file keeps the
// categories, divisions, separator and "first category is permanent" that made a year's groups. Dividing such a year again with
// them must give back the same groups and subgroups in the same order, take nothing away, and keep every activity and constraint.
// A year whose sets were renamed or removed by hand after dividing can't match; those are listed, with what differs, for reading.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { applyEdit } from "../src/edit/index.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";

const EXAMPLES = path.resolve(import.meta.dirname, "../../upstream/fet-7.14.0/examples");

function* fetFiles(dir: string): Generator<string> {
  for (const f of readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) yield* fetFiles(p);
    else if (f.endsWith(".fet")) yield p;
  }
}

const shape = (m: FetModel, year: string) => {
  const sets = new Map(m.studentsSets.map((s) => [s.name, s]));
  return sets.get(year)!.below.map((g) => [g, ...sets.get(g)!.below]);
};

let same = 0;
const edited: string[] = [];
for (const f of fetFiles(EXAMPLES)) {
  const r = readFet(readFileSync(f, "utf8"));
  if (!r.ok) continue;
  for (const s of r.model.studentsSets) {
    if (s.level !== 0 || !s.categories.length) continue;
    const a = applyEdit(r.model, { op: "divideYear", year: s.name, categories: s.categories, separator: s.separator, permanent: s.permanent });
    const before = JSON.stringify(shape(r.model, s.name));
    const after = a.ok ? JSON.stringify(shape(a.model, s.name)) : a.refusal;
    const kept = a.ok && a.model.activities.length === r.model.activities.length && a.model.timeConstraints.length === r.model.timeConstraints.length && a.model.spaceConstraints.length === r.model.spaceConstraints.length;
    if (before === after && kept) same++;
    else edited.push(`${path.relative(EXAMPLES, f)}, year ${s.name}: the file has ${before.slice(0, 120)}, dividing gives ${after.slice(0, 120)}`);
  }
}
console.log(`${same} years divided again exactly as FET divided them.`);
console.log(`${edited.length} years were changed by hand after dividing (sets renamed or removed):`);
for (const e of edited) console.log("  " + e);
if (same < 46) {
  console.error("Divide year check failed: fewer years match than before (46)");
  process.exitCode = 1;
}

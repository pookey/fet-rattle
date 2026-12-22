// Pupils and their classes (docs/design/webapp.md, "Pupils and their classes"): FET has no pupils, only years, groups and
// subgroups (src/engine/studentsset.h). The app keeps each pupil's classes, which are groups of their year, and works out the
// subgroups FET needs: one for each set of classes that some pupil takes, in each of those classes' groups, with the number of
// pupils who take it. FET never puts a subgroup in two places at once, and an activity of a group takes all of its subgroups, so
// no pupil is ever in two places at once. FET's own "Divide year by categories" (src/interface/splityearform.cpp) makes every
// combination instead, whether or not any pupil takes it.
//
// Only pupils' ids and classes reach this file: their names stay in the database (src/db/schema.ts, `pupils`) and never go
// into the model or the .fet file.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel } from "../translator/model.js";
import { addExistingSubgroup, removeSubgroup, renumber } from "../edit/remove.js";
import { addGroup, addSubgroup } from "../edit/students.js";

/** MAX_TOTAL_SUBGROUPS in src/engine/timetable_defs.h. */
export const MAX_TOTAL_SUBGROUPS = 30000;

export interface PupilClasses {
  id: string;
  classes: string[];
}

/** What a revision keeps about one year's pupils: each pupil's classes, and the subgroups the app made from them, so that a
 * later change removes only those and leaves any the school made by hand. */
export interface YearPupils {
  /** Each pupil's classes and subgroup. The subgroup is kept by name, since a renamed class or year doesn't rename it. */
  pupils: (PupilClasses & { subgroup: string })[];
  subgroups: string[];
}

/** Per year, in the order the years are added. Kept beside each revision's model (revisions.pupils). */
export type PupilsData = Record<string, YearPupils>;

export class PupilsRefused extends Error {}

/** The subgroup's name: the year, then its classes in the order of the year's groups. */
export function subgroupName(year: string, classes: string[]): string {
  return `${year}: ${classes.join(" + ")}`;
}

/** Sets the year's pupils and remakes its subgroups. Changes `m` in place; throws PupilsRefused with a message for the person.
 * New class names become groups of the year, at its end (AddStudentsGroupForm). */
export function setYearPupils(m: FetModel, data: PupilsData, year: string, pupils: PupilClasses[]): void {
  const y = m.studentsSets.find((s) => s.name === year && s.level === 0);
  if (!y) throw new PupilsRefused(`There is no year called "${year}"`);
  const ids = new Set<string>();
  for (const p of pupils) {
    if (ids.has(p.id)) throw new PupilsRefused("A pupil is listed twice");
    ids.add(p.id);
    if (!p.classes.length) throw new PupilsRefused("Every pupil needs at least one class");
    if (new Set(p.classes).size !== p.classes.length) throw new PupilsRefused("A pupil has the same class twice");
    for (const c of p.classes) if (!c.trim()) throw new PupilsRefused("A class needs a name");
  }

  // Classes: groups of this year. A new name is added as a group; a name used by another kind of set is refused.
  for (const p of pupils) {
    for (const c of p.classes) {
      if (y.below.includes(c)) continue;
      const r = addGroup(m, year, c);
      if (r) throw new PupilsRefused(`The class "${c}" can't be added: ${r}`);
    }
  }
  const order = new Map(y.below.map((g, i) => [g, i]));

  // The combinations and how many take each.
  const combos = new Map<string, { classes: string[]; count: number }>();
  const placed: YearPupils["pupils"] = [];
  for (const p of pupils) {
    const classes = [...p.classes].sort((a, b) => order.get(a)! - order.get(b)!);
    const name = subgroupName(year, classes);
    const c = combos.get(name) ?? { classes, count: 0 };
    c.count++;
    combos.set(name, c);
    placed.push({ id: p.id, classes, subgroup: name });
  }

  // Remove the subgroups the app made before that are no longer wanted, from every group of this year that holds them
  // (Rules::removeSubgroup: the subgroup goes, with what refers to it, when no other group has it).
  const before = data[year]?.subgroups ?? [];
  for (const sg of before) {
    const want = combos.get(sg);
    for (const g of [...y.below]) {
      const group = m.studentsSets.find((s) => s.name === g);
      if (!group?.below.includes(sg)) continue;
      if (want && want.classes.includes(g)) continue;
      const r = removeSubgroup(m, year, g, sg);
      if (r) throw new PupilsRefused(r);
    }
  }

  // Add the new ones: made in its first class, then shared with the others.
  for (const [name, c] of combos) {
    const existing = m.studentsSets.find((s) => s.name === name);
    if (existing && existing.level !== 2) throw new PupilsRefused(`The name "${name}" is already used by a ${["year", "group"][existing.level]}`);
    if (existing && !before.includes(name)) throw new PupilsRefused(`A subgroup called "${name}" already exists, made by hand. Rename it, or remove it, first`);
    for (const g of c.classes) {
      const group = m.studentsSets.find((s) => s.name === g)!;
      if (group.below.includes(name)) continue;
      const r = m.studentsSets.some((s) => s.name === name) ? addExistingSubgroup(m, year, g, name) : addSubgroup(m, year, g, name);
      if (r) throw new PupilsRefused(r);
    }
  }
  renumber(m);
  const total = m.studentsSets.filter((s) => s.level === 2).length;
  if (total > MAX_TOTAL_SUBGROUPS) throw new PupilsRefused(`That makes ${total} subgroups, more than FET's limit of ${MAX_TOTAL_SUBGROUPS}`);

  // The numbers: each subgroup's pupils, each class's pupils, and the year's.
  const inClass = new Map<string, number>();
  for (const p of placed) for (const c of p.classes) inClass.set(c, (inClass.get(c) ?? 0) + 1);
  for (const s of m.studentsSets) {
    const c = combos.get(s.name);
    if (s.level === 2 && c) s.number = c.count;
    else if (s.level === 1 && y.below.includes(s.name) && inClass.has(s.name)) s.number = inClass.get(s.name)!;
  }
  y.number = pupils.length;

  if (pupils.length) data[year] = { pupils: placed, subgroups: [...combos.keys()] };
  else delete data[year];
}

/** After any other edit: a class that is no longer a group of its year, or a year that is gone, is dropped from the pupils' data,
 * and so is a subgroup the app made that is gone. A renamed set is followed (Rules::modifyStudentsSet). */
export function followEdit(data: PupilsData, m: FetModel, rename?: { from: string; to: string }): PupilsData {
  const out: PupilsData = {};
  const sets = new Map(m.studentsSets.map((s) => [s.name, s]));
  const r = (n: string) => (rename && n === rename.from ? rename.to : n);
  for (const [yearName, yp] of Object.entries(data)) {
    const year = r(yearName);
    const y = sets.get(year);
    if (!y || y.level !== 0) continue;
    const pupils = yp.pupils.map((p) => ({ id: p.id, classes: p.classes.map(r).filter((c) => y.below.includes(c)), subgroup: r(p.subgroup) }));
    const subgroups = yp.subgroups.map(r).filter((s) => sets.get(s)?.level === 2);
    out[year] = { pupils, subgroups };
  }
  return out;
}

/** The subgroup a pupil is in, which is their own timetable in FET's terms. */
export function subgroupOf(data: PupilsData, id: string): { year: string; subgroup: string } | null {
  for (const [year, yp] of Object.entries(data)) {
    const p = yp.pupils.find((x) => x.id === id);
    if (p) return { year, subgroup: p.subgroup };
  }
  return null;
}

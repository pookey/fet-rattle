// Years, groups and subgroups, with the checks and messages of AddStudentsYearForm, AddStudentsGroupForm and AddStudentsSubgroupForm.
// A port of the port's rattle/web_edit/src/students.rt. A group can be in several years and a subgroup in several groups, as one set.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel, StudentsSet } from "../translator/model.js";
import { addExistingGroup, addExistingSubgroup, renumber } from "./remove.js";

export const INCORRECT_NAME = "Incorrect name";
const LEVELS = ["year", "group", "subgroup"];

function usedBy(level: number) {
  return `This name is already used by a ${LEVELS[level]} - please consider another name!`;
}

function find(m: FetModel, name: string) {
  return m.studentsSets.find((s) => s.name === name);
}

function newSet(name: string, level: 0 | 1 | 2): StudentsSet {
  return { name, longName: "", code: "", comments: "", level, number: 0, below: [], categories: [], permanent: false, separator: " " };
}

/** AddStudentsYearForm::addStudentsYear (addstudentsyearform.cpp 47), then Rules::addYear with what StudentsYear's constructor gives. */
export function addYear(m: FetModel, name: string): string | null {
  if (!name) return INCORRECT_NAME;
  const old = find(m, name);
  if (old) return usedBy(old.level);
  m.studentsSets.push(newSet(name, 0));
  m.years.push(name);
  renumber(m);
  return null;
}

/** AddStudentsGroupForm::addStudentsGroup (addstudentsgroupform.cpp 50): the name of a group of another year adds that group, which
 * the original does after asking; a new one goes at the end of the year. */
export function addGroup(m: FetModel, year: string, name: string): string | null {
  if (!name) return INCORRECT_NAME;
  if (!m.years.includes(year)) return "Invalid selected year";
  const y = find(m, year)!;
  if (y.below.includes(name)) return "Could not insert item. Must be a duplicate";
  const old = find(m, name);
  if (old?.level === 1) return addExistingGroup(m, year, name);
  if (old) return usedBy(old.level);
  m.studentsSets.push(newSet(name, 1));
  y.below.push(name);
  renumber(m);
  return null;
}

/** AddStudentsSubgroupForm::addStudentsSubgroup (addstudentssubgroupform.cpp 50), as for a group. */
export function addSubgroup(m: FetModel, year: string, group: string, name: string): string | null {
  if (!name) return INCORRECT_NAME;
  if (!m.years.includes(year) || !find(m, year)!.below.includes(group)) return "Invalid selected group";
  const g = find(m, group)!;
  if (g.below.includes(name)) return "Could not insert item. Must be a duplicate";
  const old = find(m, name);
  if (old?.level === 2) return addExistingSubgroup(m, year, group, name);
  if (old) return usedBy(old.level);
  m.studentsSets.push(newSet(name, 2));
  g.below.push(name);
  renumber(m);
  return null;
}

/** The name, wherever it is (Rules::modifyStudentsSet, 9853): in its set, in the sets above it, and in the list of years. */
export function renameSet(m: FetModel, old: string, name: string) {
  for (const s of m.studentsSets) {
    if (s.name === old) s.name = name;
    s.below = s.below.map((b) => (b === old ? name : b));
  }
  m.years = m.years.map((y) => (y === old ? name : y));
}

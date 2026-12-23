// Removing what activities and constraints refer to, as the original does: the activities that would be left without it go, and then
// the constraints that name what no longer exists (Rules::updateConstraintsAfterRemoval, rules.cpp 13402, as removal.json has it).
// A port of the port's rattle/web_remove, which the original's source was read for.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { TYPES } from "../translator/schema.js";
import type { Constraint, FetModel, StudentsSet } from "../translator/model.js";
import { changeInOptions, readOptions } from "./teacherchoice.js";
import removal from "./removal.json" with { type: "json" };

type Rule = { must: [number, boolean][]; lists: [number, number][]; allLists: boolean };
const RULES = removal as unknown as Record<string, Rule>;

/** Rules::removeActivities (11828): these, and every other part of the split activities they are parts of; then the groups of the
 * generation order that keep fewer than two (updateGroupActivitiesInInitialOrderAfterRemoval, 13344). Constraints are left to
 * updateConstraints. */
export function removeActivities(m: FetModel, ids: Set<number>) {
  if (!ids.size) return;
  const groups = new Set<number>();
  for (const a of m.activities) if (a.groupId > 0 && ids.has(a.id)) groups.add(a.groupId);
  m.activities = m.activities.filter((a) => !(ids.has(a.id) || (a.groupId > 0 && groups.has(a.groupId))));
  const left = new Set(m.activities.map((a) => a.id));
  const orders = [];
  for (const o of m.initialOrder) {
    const kept = o.ids.filter((id) => left.has(id));
    if (kept.length >= 2) orders.push({ ...o, ids: kept });
  }
  m.initialOrder = orders;
}

/** Rules::removeActivity (11819): the activity and, if it is split, all its parts, then the constraints. */
export function removeActivity(m: FetModel, id: number) {
  removeActivities(m, new Set([id]));
  updateConstraints(m);
}

interface Existing {
  names: Record<string, Set<string>>;
  ids: Set<number>;
}

function existing(m: FetModel): Existing {
  const rooms = new Set(m.rooms.map((r) => r.name));
  const tags = new Set(m.activityTags.map((t) => t.name));
  return {
    names: {
      Teacher: new Set(m.teachers.map((t) => t.name)),
      Students: new Set(m.studentsSets.map((s) => s.name)),
      Subject: new Set(m.subjects.map((s) => s.name)),
      ActivityTag: tags,
      ActivityTags: tags,
      Room: rooms,
      Rooms: rooms,
      RealRooms: rooms,
      Building: new Set(m.buildings.map((b) => b.name)),
    },
    ids: new Set(m.activities.map((a) => a.id)),
  };
}

/** Whether the constraint stays; its lists lose what no longer exists. */
function keep(e: Existing, c: Constraint): boolean {
  const type = TYPES[c.type];
  const rule = RULES[c.type];
  if (!type || !rule) return true;
  for (const [f, optional] of rule.must) {
    const field = type.fields[f];
    const v = c.values[field.name];
    if (field.kind === "ActivityId") {
      if (!e.ids.has(v as number)) return false;
    } else if (!(optional && v === "") && !e.names[field.kind]?.has(v as string)) return false;
  }
  if (!rule.lists.length) return true;
  let short = 0;
  for (const [f, least] of rule.lists) {
    const field = type.fields[f];
    const v = c.values[field.name];
    let kept: (string | number)[];
    if (field.kind === "ActivityIds" || field.kind === "ActivityIdSet") kept = (v as number[]).filter((id) => e.ids.has(id));
    else kept = (v as string[]).filter((n) => e.names[field.kind]?.has(n));
    c.values[field.name] = kept as string[] | number[];
    if (kept.length < least) short++;
  }
  return rule.allLists ? short < rule.lists.length : short === 0;
}

/** Rules::updateConstraintsAfterRemoval: the constraints that name what no longer exists go, in both lists; the rest keep their order. */
export function updateConstraints(m: FetModel) {
  const e = existing(m);
  m.timeConstraints = m.timeConstraints.filter((c) => keep(e, c));
  m.spaceConstraints = m.spaceConstraints.filter((c) => keep(e, c));
}

/** Rules::removeTeacher (7761): the name goes from the activities, and those left with no teacher go; then the teacher and the constraints. */
export function removeTeacher(m: FetModel, name: string) {
  const ids = new Set<number>();
  for (const a of m.activities) {
    const before = a.teachers.length;
    a.teachers = a.teachers.filter((t) => t !== name);
    // The app's own: a lesson that others on its list could take stays, to be shared out again (teacherchoice.ts).
    if (a.teachers.length < before && a.teachers.length === 0 && !readOptions(a.comments)?.some((t) => t !== name)) ids.add(a.id);
  }
  changeInOptions(m, name, null);
  removeActivities(m, ids);
  m.teachers = m.teachers.filter((t) => t.name !== name);
  updateConstraints(m);
}

/** Rules::removeSubject (8499): from the teachers' qualified subjects; its activities go; then the subject and the constraints. */
export function removeSubject(m: FetModel, name: string) {
  for (const t of m.teachers) t.qualified = t.qualified.filter((s) => s !== name);
  removeActivities(m, new Set(m.activities.filter((a) => a.subject === name).map((a) => a.id)));
  m.subjects = m.subjects.filter((s) => s.name !== name);
  updateConstraints(m);
}

/** Rules::removeActivityTag (8762): from the activities, which stay; then the tag and the constraints. */
export function removeTag(m: FetModel, name: string) {
  for (const a of m.activities) a.tags = a.tags.filter((t) => t !== name);
  m.activityTags = m.activityTags.filter((t) => t.name !== name);
  updateConstraints(m);
}

// ---- students. A group can be in several years and a subgroup in several groups, as one set.

function setsOf(m: FetModel) {
  return new Map(m.studentsSets.map((s) => [s.name, s]));
}

/** Keeps in the list only the sets that a year still reaches, in the order in which the years reach them first (as the reader lists
 * them); the structure itself lives in the years' and groups' `below`. */
export function renumber(m: FetModel) {
  const sets = setsOf(m);
  const out: StudentsSet[] = [];
  const seen = new Set<string>();
  const visit = (name: string) => {
    if (seen.has(name)) return;
    const s = sets.get(name);
    if (!s) return;
    seen.add(name);
    out.push(s);
    for (const b of s.below) visit(b);
  };
  for (const y of m.years) visit(y);
  m.studentsSets = out;
}

/** Rules::updateActivitiesWhenRemovingStudents (13368): the sets go from the activities, and one that had students and has none left goes. */
export function updateActivitiesWhenRemoving(m: FetModel, removed: Set<string>) {
  const ids = new Set<number>();
  for (const a of m.activities) {
    const had = a.students.length;
    a.students = a.students.filter((s) => !removed.has(s));
    if (had > 0 && a.students.length === 0) ids.add(a.id);
  }
  removeActivities(m, ids);
}

/** Rules::removeYear (9722): with its groups and subgroups that no other year has. */
export function removeYear(m: FetModel, year: string): string | null {
  const sets = setsOf(m);
  if (!m.years.includes(year)) return "Invalid selected year";
  const other = new Set<string>();
  for (const y of m.years) {
    if (y === year) continue;
    other.add(y);
    for (const g of sets.get(y)!.below) {
      other.add(g);
      for (const s of sets.get(g)?.below ?? []) other.add(s);
    }
  }
  const removed = new Set([year]);
  for (const g of sets.get(year)!.below) {
    if (!other.has(g)) removed.add(g);
    for (const s of sets.get(g)?.below ?? []) if (!other.has(s)) removed.add(s);
  }
  updateActivitiesWhenRemoving(m, removed);
  m.years = m.years.filter((y) => y !== year);
  renumber(m);
  updateConstraints(m);
  return null;
}

/** Rules::removeGroup (11156): from this year; the group itself goes only if no other year has it, and its subgroups only if no
 * other group has them. */
export function removeGroup(m: FetModel, year: string, group: string): string | null {
  const sets = setsOf(m);
  if (!m.years.includes(year)) return "Invalid selected year";
  const y = sets.get(year)!;
  if (!y.below.includes(group)) return "Invalid selected group";
  const other = new Set<string>();
  for (const yn of m.years) {
    for (const h of sets.get(yn)!.below) {
      const sameGroup = h === group;
      if (yn !== year && sameGroup) other.add(group);
      if (yn !== year || !sameGroup) for (const s of sets.get(h)?.below ?? []) other.add(s);
    }
  }
  const removed = new Set<string>();
  if (!other.has(group)) removed.add(group);
  for (const s of sets.get(group)?.below ?? []) if (!other.has(s)) removed.add(s);
  updateActivitiesWhenRemoving(m, removed);
  y.below = y.below.filter((g) => g !== group);
  renumber(m);
  if (removed.size) updateConstraints(m);
  return null;
}

/** Rules::removeSubgroup (11391): from this group, which every year that has the group shares; the subgroup itself goes only if no
 * other group has it. */
export function removeSubgroup(m: FetModel, year: string, group: string, subgroup: string): string | null {
  const sets = setsOf(m);
  if (!m.years.includes(year)) return "Invalid selected year";
  if (!sets.get(year)!.below.includes(group)) return "Invalid selected group";
  const g = sets.get(group)!;
  if (!g.below.includes(subgroup)) return "Invalid selected subgroup";
  let elsewhere = false;
  for (const yn of m.years) for (const h of sets.get(yn)!.below) if ((yn !== year || h !== group) && sets.get(h)?.below.includes(subgroup)) elsewhere = true;
  const removed = new Set<string>(elsewhere ? [] : [subgroup]);
  updateActivitiesWhenRemoving(m, removed);
  g.below = g.below.filter((s) => s !== subgroup);
  renumber(m);
  if (removed.size) updateConstraints(m);
  return null;
}

/** AddExistingStudentsGroupsForm::ok (addexistingstudentsgroupsform.cpp 107), Rules::addGroupFast: a group of another year, at the
 * end of this one's. */
export function addExistingGroup(m: FetModel, year: string, group: string): string | null {
  const sets = setsOf(m);
  if (!m.years.includes(year)) return "Invalid selected year";
  const y = sets.get(year)!;
  if (y.below.includes(group)) return "The year has this group already";
  if (sets.get(group)?.level !== 1) return "Invalid selected group";
  y.below.push(group);
  renumber(m);
  return null;
}

/** AddExistingStudentsSubgroupsForm::ok, Rules::addSubgroupFast: a subgroup of another group, at the end of this one's. */
export function addExistingSubgroup(m: FetModel, year: string, group: string, subgroup: string): string | null {
  const sets = setsOf(m);
  if (!m.years.includes(year)) return "Invalid selected year";
  if (!sets.get(year)!.below.includes(group)) return "Invalid selected group";
  if (sets.get(subgroup)?.level !== 2) return "Invalid selected subgroup";
  const g = sets.get(group)!;
  if (g.below.includes(subgroup)) return "The group has this subgroup already";
  g.below.push(subgroup);
  renumber(m);
  return null;
}

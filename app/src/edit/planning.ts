// FET's activity planning (Data > Activities > "Activity planning", interface/activityplanningform.cpp): a table of students sets
// by subjects, each cell the hours of the activities of that set and subject, and a table of teachers with their target, subjects
// and students. From a cell, a row, a column or a teacher, activities can be deleted, given a new teacher, or have their teachers
// or students swapped with another's, as FET does them.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Activity, FetModel } from "../translator/model.js";
import { removeActivities, updateConstraints } from "./remove.js";

/** FET's "Active", "Inactive", "All" (ACTIVE_ONLY, INACTIVE_ONLY, ACTIVE_OR_INACTIVE). */
export type Shown = "active" | "inactive" | "all";
export const SHOWN: Shown[] = ["active", "inactive", "all"];
const shows = (a: Activity, shown: Shown) => (shown === "all" ? true : shown === "active" ? a.active : !a.active);

/** FET's translatedCommaSpace(), in English. */
const COMMA = ", ";

/**
 * The order of QMap<LocaleString, ...>, QString::localeAwareCompare. FET under the C locale compares code points; on a desktop
 * it follows the language. The app sorts as English does, and the check against FET passes the code point order.
 */
export type Compare = (a: string, b: string) => number;
export const codePoints: Compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const english = new Intl.Collator("en");
export const localeAware: Compare = (a, b) => english.compare(a, b);

export interface PlanStudents {
  name: string;
  level: 0 | 1 | 2;
  /** The set was listed before, under another year or group (FET's studentsDuplicates). */
  duplicate: boolean;
  /** Hours of its activities, and the hours times the number of teachers (studentsTotalNumberOfHours and ...2). */
  hours: number;
  hours2: number;
}
export interface PlanSubject {
  name: string;
  /** Hours, and hours times students sets times teachers (subjectsTotalNumberOfHours and ...4). */
  hours: number;
  hours4: number;
}
export interface PlanTeacher {
  name: string;
  target: number;
  /** Hours, and hours times the number of students sets (teachersTotalNumberOfHours and ...2). */
  hours: number;
  hours2: number;
  /** "hours subject tags" lines, and "hours students tags" lines, in FET's order. */
  subjects: { hours: number; key: string }[];
  students: { hours: number; key: string }[];
}
export interface Plan {
  students: PlanStudents[];
  subjects: PlanSubject[];
  /** cells[students][subject]: "hours teachers tags" lines, or null where there are no activities. */
  cells: ({ hours: number; key: string }[] | null)[][];
  teachers: PlanTeacher[];
}

/** StartActivityPlanning::startActivityPlanning: every year, its groups and, with SHOW_SUBGROUPS_IN_ACTIVITY_PLANNING, their subgroups. */
export function planStudents(m: FetModel): { name: string; level: 0 | 1 | 2; duplicate: boolean }[] {
  const byName = new Map(m.studentsSets.map((s) => [s.name, s]));
  const seen = new Set<string>();
  const out: { name: string; level: 0 | 1 | 2; duplicate: boolean }[] = [];
  const add = (name: string, level: 0 | 1 | 2) => {
    out.push({ name, level, duplicate: seen.has(name) });
    seen.add(name);
  };
  for (const y of m.years) {
    add(y, 0);
    for (const g of byName.get(y)?.below ?? []) {
      add(g, 1);
      for (const s of byName.get(g)?.below ?? []) add(s, 2);
    }
  }
  return out;
}

/** A QMap<LocaleString, int> built by adding durations, as a list in the map's order. */
function sums(compare: Compare) {
  const map = new Map<string, number>();
  return {
    add: (key: string, d: number) => map.set(key, (map.get(key) ?? 0) + d),
    list: () => [...map.entries()].sort((x, y) => compare(x[0], y[0])).map(([key, hours]) => ({ hours, key })),
  };
}

/** updateTables_Students_Subjects and updateTables_Teachers: the tables' contents, before rows are hidden. */
export function plan(m: FetModel, opts: { shown: Shown; teachers: boolean; tags: boolean; compare?: Compare }): Plan {
  const compare = opts.compare ?? localeAware;
  const acts = m.activities.filter((a) => shows(a, opts.shown));
  const subjHours = new Map<string, number>();
  const subjHours4 = new Map<string, number>();
  const stHours = new Map<string, number>();
  const stHours2 = new Map<string, number>();
  const ofStudents = new Map<string, Activity[]>();
  const add = (map: Map<string, number>, k: string, d: number) => map.set(k, (map.get(k) ?? 0) + d);
  for (const a of acts) {
    add(subjHours, a.subject, a.duration);
    for (const s of a.students) {
      ofStudents.set(s, [...(ofStudents.get(s) ?? []), a]);
      add(stHours, s, a.duration);
    }
    for (const s of a.students) add(stHours2, s, a.duration * a.teachers.length);
    add(subjHours4, a.subject, a.duration * a.students.length * a.teachers.length);
  }
  const tagsOf = (a: Activity) => (opts.tags ? a.tags.join(COMMA) : "");
  const students = planStudents(m).map((s) => ({ ...s, hours: stHours.get(s.name) ?? 0, hours2: stHours2.get(s.name) ?? 0 }));
  const subjects = m.subjects.map((s) => ({ name: s.name, hours: subjHours.get(s.name) ?? 0, hours4: subjHours4.get(s.name) ?? 0 }));
  const subjectIndex = new Map(m.subjects.map((s, i) => [s.name, i]));
  const cells = students.map((st) => {
    const row: ({ hours: number; key: string }[] | null)[] = subjects.map(() => null);
    const bySubject = new Map<number, ReturnType<typeof sums>>();
    for (const a of ofStudents.get(st.name) ?? []) {
      const j = subjectIndex.get(a.subject);
      if (j === undefined) continue;
      let s = bySubject.get(j);
      if (!s) bySubject.set(j, (s = sums(compare)));
      s.add((opts.teachers ? a.teachers.join(COMMA) : "") + " " + tagsOf(a), a.duration);
    }
    for (const [j, s] of bySubject) row[j] = s.list();
    return row;
  });
  const tHours = new Map<string, number>();
  const tHours2 = new Map<string, number>();
  const ofTeacher = new Map<string, Activity[]>();
  for (const a of acts) {
    for (const t of a.teachers) {
      ofTeacher.set(t, [...(ofTeacher.get(t) ?? []), a]);
      add(tHours, t, a.duration);
    }
    for (const t of a.teachers) add(tHours2, t, a.duration * a.students.length);
  }
  const teachers = m.teachers.map((t) => {
    const subj = sums(compare);
    const st = sums(compare);
    for (const a of ofTeacher.get(t.name) ?? []) {
      st.add(a.students.join(COMMA) + " " + tagsOf(a), a.duration);
      subj.add(a.subject + " " + tagsOf(a), a.duration);
    }
    return { name: t.name, target: t.target, hours: tHours.get(t.name) ?? 0, hours2: tHours2.get(t.name) ?? 0, subjects: subj.list(), students: st.list() };
  });
  return { students, subjects, cells, teachers };
}

/** FET's text of a cell: "hours key" lines. */
export const cellText = (lines: { hours: number; key: string }[]) => lines.map((l) => `${l.hours} ${l.key}`).join("\n");
/** The teachers table's subjects and students cells end each line with a line break. */
export const teacherCellText = (lines: { hours: number; key: string }[]) => lines.map((l) => `${l.hours} ${l.key}\n`).join("");
/** A students set's heading: its name, hours, and the hours with teachers counted if they differ. */
export const studentsLabel = (s: PlanStudents) => `${s.name}\n${s.hours}${s.hours !== s.hours2 ? ` (${s.hours2})` : ""}`;
export const subjectLabel = (s: PlanSubject) => `${s.name}\n${s.hours}${s.hours !== s.hours4 ? ` (${s.hours4})` : ""}`;
/** A teacher's heading: hours less the target, with "+" when over it and "=" when at it, if there is a target. */
export function teacherLabel(t: PlanTeacher): string {
  const prefix = (h: number) => (t.target === 0 ? "" : h > t.target ? "+" : h === t.target ? "=" : "");
  let s = `${t.name}\n${prefix(t.hours)}${t.hours - t.target}`;
  if (t.hours !== t.hours2) s += ` (${prefix(t.hours2)}${t.hours2 - t.target})`;
  return s;
}

/** updateTablesVisual: which students sets, subjects and teachers are shown. */
export function shownRows(p: Plan, o: { years: boolean; groups: boolean; subgroups: boolean; duplicates: boolean; hideEmpty: boolean; hideFullTeachers: boolean }) {
  return {
    students: p.students.map((s) => (s.level === 0 ? o.years : s.level === 1 ? o.groups : o.subgroups) && (!s.duplicate || o.duplicates) && !(o.hideEmpty && s.hours === 0 && s.hours2 === 0)),
    subjects: p.subjects.map((s) => !(o.hideEmpty && s.hours === 0 && s.hours4 === 0)),
    // Only the first number counts (the second is commented out in FET).
    teachers: p.teachers.map((t) => !(o.hideFullTeachers && t.target - t.hours === 0)),
  };
}

/** Which activities: a cell (students and subject), a students set's row, a subject's column, or a teacher. */
export interface Where {
  students?: string;
  subject?: string;
  teacher?: string;
}

/**
 * The loops in activitiesCellSelected, activitiesTable*HeaderClicked and teachersTableHorizontalHeaderClicked: the shown activities
 * of the subject that name the students set (or of the teacher), each once, in the activities' order.
 */
export function selected(m: FetModel, shown: Shown, w: Where): Activity[] {
  const out: Activity[] = [];
  for (const a of m.activities) {
    if (!shows(a, shown)) continue;
    if (w.teacher !== undefined) {
      if (a.teachers.includes(w.teacher)) out.push(a);
      continue;
    }
    if (w.subject !== undefined && a.subject !== w.subject) continue;
    if (w.students !== undefined && !a.students.includes(w.students)) continue;
    out.push(a);
  }
  return out;
}

export interface Change {
  /** The activities FET changes: for deleting, the first of each split activity; for modifying, each one. */
  ids: number[];
  /** For each, whether its split activity has a part with other teachers, students sets or subjects than the one asked for. */
  otherTeachers: boolean[];
  otherStudents: boolean[];
  otherSubjects: boolean[];
  /** All the activities of the split activities touched (nTotalActsDeleted / nTotalActsModified). */
  total: number;
}

/**
 * ActivityPlanningForm::computeActivitiesForDeletion and computeActivitiesForModification (activityplanningform.cpp 537, 659): a
 * split activity "affects others" when any of its parts has more than one teacher (or students set) or another one, or another
 * subject, than the name given. Deleting keeps one id per split activity; modifying keeps them all.
 */
export function forChange(m: FetModel, w: Where, ids: number[], deleting: boolean): Change {
  const repr = new Map<number, number>();
  const parts = new Map<number, number>();
  const affT = new Set<number>();
  const affS = new Set<number>();
  const affJ = new Set<number>();
  for (const a of m.activities) {
    const g = a.groupId === 0 ? a.id : a.groupId;
    repr.set(a.id, g);
    parts.set(g, (parts.get(g) ?? 0) + 1);
    if (w.teacher !== undefined && !(a.teachers.length === 1 && a.teachers[0] === w.teacher)) affT.add(g);
    if (w.students !== undefined && !(a.students.length === 1 && a.students[0] === w.students)) affS.add(g);
    if (w.subject !== undefined && a.subject !== w.subject) affJ.add(g);
  }
  const counted = new Set<number>();
  const out: Change = { ids: [], otherTeachers: [], otherStudents: [], otherSubjects: [], total: 0 };
  for (const id of ids) {
    const g = repr.get(id)!;
    const first = !counted.has(g);
    if (first) {
      counted.add(g);
      out.total += parts.get(g)!;
    }
    if (deleting && !first) continue;
    out.ids.push(id);
    out.otherTeachers.push(affT.has(g));
    out.otherStudents.push(affS.has(g));
    out.otherSubjects.push(affJ.has(g));
  }
  return out;
}

/** Activities without teachers and students, without teachers, and without students (ActivityPlanningForm::pseudoActivities). */
export function pseudo(m: FetModel, shown: Shown): { neither: Activity[]; noTeachers: Activity[]; noStudents: Activity[] } {
  const out = { neither: [] as Activity[], noTeachers: [] as Activity[], noStudents: [] as Activity[] };
  for (const a of m.activities) {
    if (!shows(a, shown)) continue;
    if (!a.teachers.length && !a.students.length) out.neither.push(a);
    else if (!a.teachers.length) out.noTeachers.push(a);
    else if (!a.students.length) out.noStudents.push(a);
  }
  return out;
}

/** The teachers qualified for each subject, in the teachers' order (subjectListWithQualifiedTeachers). */
export function qualifiedFor(m: FetModel, subject: string): string[] {
  return m.teachers.filter((t) => t.qualified.includes(subject)).map((t) => t.name);
}

// ---- the actions

/** A cell, a students set's row, a subject's column, or a teacher, with FET's "Active / Inactive / All". */
export type PlanAction =
  | { action: "delete"; shown: Shown; where: Where; related: Related }
  | { action: "changeTeacher"; shown: Shown; where: Where; teacher: string; related: Related }
  | { action: "swapTeachers" | "swapStudents"; shown: Shown; a: Where; b: Where; clearEmpty: boolean }
  | { action: "swapTeacher"; shown: Shown; teacher: string; other: string; related: Related }
  | { action: "deleteAll" };
/** The answers to FET's "Delete related?" and "Modify related?" questions. */
export interface Related {
  teachers: boolean;
  students: boolean;
  subjects: boolean;
}

/** What FET would ask before an action, and how many activities it touches. */
export interface PlanAsk {
  /** The activities selected (FET's "Delete/Modify %1 activities"). */
  count: number;
  /** Activities of the same split activities that are also deleted, or that are not modified. */
  extra: number;
  /** Which "related?" questions FET would ask. */
  ask: { teachers: boolean; students: boolean; subjects: boolean };
  /** For swaps: FET's warnings for pairs it won't swap, and whether a pair has an empty cell (FET asks before taking the teachers away). */
  warnings: string[];
  empty: boolean;
}

const isCell = (w: Where) => w.students !== undefined && w.subject !== undefined;

/**
 * Which "related?" questions FET asks (activitiesCellSelected, activitiesTable*HeaderClicked, teachersTableHorizontalHeaderClicked,
 * as laid out with the students sets as rows): deleting asks about each name given; a new teacher asks about other students sets
 * for a cell or a students set's row, nothing for a subject's column (FET's answer is always yes there), and about other teachers
 * for a teacher.
 */
function questions(action: "delete" | "changeTeacher", w: Where): { teachers: boolean; students: boolean; subjects: boolean } {
  if (w.teacher !== undefined) return { teachers: true, students: false, subjects: false };
  if (action === "delete") return { teachers: false, students: w.students !== undefined, subjects: w.subject !== undefined };
  return { teachers: false, students: w.students !== undefined, subjects: false };
}

/** Which of the selected activities change, given the answers: those that affect nothing else asked about, or all if yes. */
function kept(c: Change, q: ReturnType<typeof questions>, r: Related): number[] {
  const out: number[] = [];
  c.ids.forEach((id, i) => {
    if (q.teachers && c.otherTeachers[i] && !r.teachers) return;
    if (q.students && c.otherStudents[i] && !r.students) return;
    if (q.subjects && c.otherSubjects[i] && !r.subjects) return;
    out.push(id);
  });
  return out;
}

const ACTIVITIES_CHANGED = "No activities were changed.";

/** What the action would ask and touch, for the app to ask the same before doing it. */
export function planAsk(m: FetModel, e: PlanAction): PlanAsk {
  const none = { count: 0, extra: 0, ask: { teachers: false, students: false, subjects: false }, warnings: [], empty: false };
  if (e.action === "deleteAll") return { ...none, count: m.activities.length };
  if (e.action === "delete" || e.action === "changeTeacher") {
    const sel = selected(m, e.shown, e.where).map((a) => a.id);
    const c = forChange(m, e.where, sel, e.action === "delete");
    const q = questions(e.action, e.where);
    const any = (l: boolean[]) => l.some(Boolean);
    return { ...none, count: sel.length, extra: c.total - sel.length, ask: { teachers: q.teachers && any(c.otherTeachers), students: q.students && any(c.otherStudents), subjects: q.subjects && any(c.otherSubjects) } };
  }
  if (e.action === "swapTeacher") {
    const sel = selected(m, e.shown, { teacher: e.teacher }).map((a) => a.id);
    const c = forChange(m, { teacher: e.teacher }, sel, false);
    return { ...none, count: sel.length, extra: c.total - sel.length, ask: { teachers: c.otherTeachers.some(Boolean), students: false, subjects: false } };
  }
  const copy = structuredClone(m);
  const r = swap(copy, e);
  return { ...none, count: r.changed, warnings: r.warnings, empty: r.empty };
}

/** Does the action, as FET does it with the answers given. Returns what FET warned about, or a refusal when nothing changes. */
export function planChange(m: FetModel, e: PlanAction): { warnings: string[] } | string {
  if (e.action === "deleteAll") {
    if (!m.activities.length) return "There are no activities.";
    removeActivities(m, new Set(m.activities.map((a) => a.id)));
    updateConstraints(m);
    return { warnings: [] };
  }
  if (e.action === "delete" || e.action === "changeTeacher") {
    const sel = selected(m, e.shown, e.where).map((a) => a.id);
    if (!sel.length) return "There are no activities here.";
    const ids = kept(forChange(m, e.where, sel, e.action === "delete"), questions(e.action, e.where), e.related);
    if (!ids.length) return ACTIVITIES_CHANGED;
    if (e.action === "delete") {
      removeActivities(m, new Set(ids));
      updateConstraints(m);
    } else {
      if (!m.teachers.some((t) => t.name === e.teacher)) return "Invalid teacher";
      const set = new Set(ids);
      // Rules::modifySubactivity with the same duration: only the teachers change, to the one chosen.
      for (const a of m.activities) if (set.has(a.id)) a.teachers = [e.teacher];
    }
    return { warnings: [] };
  }
  if (e.action === "swapTeacher") return swapTeacher(m, e);
  const r = swap(m, e);
  if (!r.changed) return r.warnings.length ? r.warnings.join("\n") : ACTIVITIES_CHANGED;
  return { warnings: r.warnings };
}

/**
 * The teachers table's "Swap teachers" (teachersTableHorizontalHeaderClicked): each activity of the teacher gets the other one as
 * its only teacher, and each of the other's gets this one. FET asks about related activities only if this teacher's affect other
 * teachers, and does nothing if the other has no activities.
 */
function swapTeacher(m: FetModel, e: Extract<PlanAction, { action: "swapTeacher" }>): { warnings: string[] } | string {
  if (!m.teachers.some((t) => t.name === e.other)) return "Invalid teacher";
  const sel1 = selected(m, e.shown, { teacher: e.teacher }).map((a) => a.id);
  if (!sel1.length) return "There are no activities here.";
  const sel2 = selected(m, e.shown, { teacher: e.other }).map((a) => a.id);
  if (!sel2.length) return `${e.other} has no activities to swap.`;
  const c1 = forChange(m, { teacher: e.teacher }, sel1, false);
  const c2 = forChange(m, { teacher: e.other }, sel2, false);
  const yes = c1.otherTeachers.some(Boolean) && e.related.teachers;
  const byId = new Map(m.activities.map((a) => [a.id, a]));
  c1.ids.forEach((id, i) => (!c1.otherTeachers[i] || yes) && (byId.get(id)!.teachers = [e.other]));
  c2.ids.forEach((id, i) => (!c2.otherTeachers[i] || yes) && (byId.get(id)!.teachers = [e.teacher]));
  return { warnings: [] };
}

/**
 * Swapping the teachers or the students of two cells (ActivityPlanningForm::swapTeachers and swapStudents), or of two rows or
 * columns, which FET does cell by cell: two students sets' rows subject by subject, two subjects' columns students set by students
 * set (every set of the list, a set listed twice twice, as FET does; swapping it twice puts it back). Swapping students between
 * two subjects isn't in FET (it would change nothing).
 */
function swap(m: FetModel, e: Extract<PlanAction, { action: "swapTeachers" | "swapStudents" }>): { warnings: string[]; changed: number; empty: boolean } {
  const out = { warnings: [] as string[], changed: 0, empty: false };
  let pairs: [Where, Where][] = [];
  if (isCell(e.a) && isCell(e.b)) pairs = [[e.a, e.b]];
  else if (e.a.students !== undefined && e.b.students !== undefined && e.a.subject === undefined && e.b.subject === undefined)
    pairs = m.subjects.map((s) => [{ students: e.a.students, subject: s.name }, { students: e.b.students, subject: s.name }]);
  else if (e.action === "swapTeachers" && e.a.subject !== undefined && e.b.subject !== undefined && e.a.students === undefined && e.b.students === undefined)
    pairs = planStudents(m).map((s) => [{ students: s.name, subject: e.a.subject }, { students: s.name, subject: e.b.subject }]);
  else {
    out.warnings.push("These can't be swapped.");
    return out;
  }
  for (const [x, y] of pairs) {
    const r = swapCells(m, e.shown, x, y, e.action === "swapTeachers" ? "teachers" : "students", e.clearEmpty);
    if (typeof r === "string") out.warnings.push(r);
    else {
      out.changed += r.changed;
      out.empty ||= r.empty;
    }
  }
  return out;
}

const sameSet = (a: string[], b: string[]) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((v) => y.has(v));
};

/** ActivityPlanningForm::swapTeachers / swapStudents for two cells (activityplanningform.cpp 780, 1041). */
function swapCells(m: FetModel, shown: Shown, c1: Where, c2: Where, what: "teachers" | "students", clearEmpty: boolean): { changed: number; empty: boolean } | string {
  const sel1 = selected(m, shown, c1);
  const sel2 = selected(m, shown, c2);
  const list = (sel: Activity[], c: Where): string[] | string => {
    if (!sel.length) return [];
    const first = sel[0][what];
    for (const a of sel)
      if (!sameSet(a[what], first)) return what === "teachers" ? `Cannot change teachers, because there are different teachers in ${c.students} ${c.subject}.` : `Cannot change students, because there are different students in ${c.students} ${c.subject}.`;
    return [...first];
  };
  let l1 = list(sel1, c1);
  if (typeof l1 === "string") return l1;
  let l2 = list(sel2, c2);
  if (typeof l2 === "string") return l2;
  const empty = !sel1.length || !sel2.length;
  if (what === "teachers") {
    // "One cell is without activities, so swapping the teachers will remove the teachers from the existing activities."
    if (empty && !clearEmpty) return { changed: 0, empty };
  } else {
    // An empty cell's students are the cell's students set.
    if (!sel1.length) l1 = [c1.students!];
    if (!sel2.length) l2 = [c2.students!];
  }
  // All of the first cell's activities first, then the second's, each from the lists taken before (an activity in both ends with
  // the first cell's).
  for (const a of sel1) a[what] = [...l2];
  for (const a of sel2) a[what] = [...l1];
  return { changed: sel1.length + sel2.length, empty };
}

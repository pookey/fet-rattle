// FET's advanced filter of activities, as the advanced lock and unlock dialogs use it (LockAdvancedDialog::filterOk and
// UnlockAdvancedDialog::filterOk, interface/advancedlockunlockform.cpp 3331, 3921; AdvancedFilterForm): each row searches one of
// three texts of an activity (its description, its detailed description, or its detailed description with the constraints and
// generation options related to it) for a text, or a regular expression, that it must contain or must not; all rows must hold,
// or any one. Also the three texts, ports of Activity::getDescription, getDetailedDescription and
// getDetailedDescriptionWithConstraints (engine/activity.cpp 560, 663, 758) with the isRelatedToActivity of each constraint.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { activityDescription, contextOf, type DescribeContext, longDescription } from "../translator/describe.js";
import type { Activity, Constraint, FetModel } from "../translator/model.js";
import { TYPES } from "../translator/schema.js";

/** What a row searches, in FET's order (DESCRIPTION, DETDESCRIPTION, DETDESCRIPTIONWITHCONSTRAINTS). */
export const FILTER_ON = ["description", "detailed", "withConstraints"] as const;
/** How it searches (CONTAINS, DOESNOTCONTAIN, REGEXP, NOTREGEXP). */
export const FILTER_HOW = ["contains", "notContains", "regexp", "notRegexp"] as const;
export interface FilterRow {
  on: (typeof FILTER_ON)[number];
  how: (typeof FILTER_HOW)[number];
  text: string;
}
export interface ActivityFilter {
  /** All rows must hold ("All"), or any one ("Any"). */
  all: boolean;
  caseSensitive: boolean;
  rows: FilterRow[];
}

const isSplit = (a: Activity) => a.totalDuration !== a.duration;

/** Activity::getDescription. */
export function describeActivity(a: Activity): string {
  let s = isSplit(a) && a.id !== a.groupId ? "    " : "";
  s += `${a.id} - `;
  if (isSplit(a) && a.id === a.groupId) s += "    ";
  if (!a.active) s += "✗ - ";
  s += String(a.duration) + (isSplit(a) ? `/${a.totalDuration}` : "") + " - ";
  s += (a.teachers.length ? a.teachers.join(",") : "no teachers") + " - " + a.subject + " - ";
  if (a.tags.length) s += a.tags.join(",") + " - ";
  s += a.students.length ? a.students.join(",") : "no students";
  if (a.number !== null) s += ` - ${a.number}`;
  if (a.comments) s += ` - ${a.comments}`;
  return s;
}

/** The number of students FET gives an activity after reading the file: the one given, or the sum of its students sets'. */
function studentsOf(m: FetModel): (a: Activity) => number {
  const number = new Map(m.studentsSets.map((s) => [s.name, s.number]));
  return (a) => a.number ?? a.students.reduce((n, s) => n + (number.get(s) ?? 0), 0);
}

/** Activity::getDetailedDescription. */
export function detailedActivity(a: Activity, students: number): string {
  let s = "Activity:\n" + `Id=${a.id}\n`;
  if (isSplit(a)) s += `Activity group id=${a.groupId}\n`;
  const component = a.groupId === 0 ? 1 : a.id - a.groupId + 1;
  s += isSplit(a) ? `Component number=${component} (in a larger split activity)\n` : `Component number=${component} (single component activity)\n`;
  s += `Duration=${a.duration}\n`;
  if (isSplit(a)) s += `Total duration=${a.totalDuration}\n`;
  if (!a.teachers.length) s += "No teachers for this activity\n";
  for (const t of a.teachers) s += `Teacher=${t}\n`;
  s += `Subject=${a.subject}\n`;
  for (const t of a.tags) s += `Activity tag=${t}\n`;
  if (!a.students.length) s += "No students sets for this activity\n";
  for (const t of a.students) s += `Students=${t}\n`;
  s += `Total number of students=${students} (${a.number === null ? "computed" : "specified"})\n`;
  if (!a.active) s += "Active activity=no\n";
  if (a.comments) s += `Comments=${a.comments}\n`;
  return s;
}

/** Rules::setsShareStudents: the two sets, each with everything below it, have a set in common. */
function sharing(m: FetModel): (x: string, y: string) => boolean {
  const byName = new Map(m.studentsSets.map((s) => [s.name, s]));
  const memo = new Map<string, Set<string>>();
  const down = (name: string) => {
    let d = memo.get(name);
    if (!d) {
      d = new Set([name]);
      for (const g of byName.get(name)?.below ?? []) {
        d.add(g);
        for (const s of byName.get(g)?.below ?? []) d.add(s);
      }
      memo.set(name, d);
    }
    return d;
  };
  return (x, y) => {
    const a = down(x);
    for (const s of down(y)) if (a.has(s)) return true;
    return false;
  };
}

const ID_KINDS = new Set(["ActivityId", "ActivityIds", "ActivityIdSet"]);
const BY_FILTER = /^(Activities|Subactivities)Preferred(TimeSlots|StartingTimes)$|^Activities(Begin|End|BeginOrEnd)(Students|Teachers)Day$/;

/** isRelatedToActivity of each constraint (timeconstraint.cpp, spaceconstraint.cpp): those naming activities, by their ids; the
 * not available times of a teacher or students set; the filters of preferred times and of beginning or ending days; home rooms
 * of an activity's only teacher or students set; the preferred rooms of a subject or activity tag. Any other is related to none. */
export function relatedTo(m: FetModel): (c: Constraint, a: Activity) => boolean {
  const share = sharing(m);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return (c, a) => {
    const v = c.values;
    const fields = TYPES[c.type].fields;
    const ids = fields.filter((f) => ID_KINDS.has(f.kind));
    if (ids.length) return ids.some((f) => (Array.isArray(v[f.name]) ? (v[f.name] as number[]).includes(a.id) : v[f.name] === a.id));
    switch (c.type) {
      case "TeacherNotAvailableTimes":
        return a.teachers.includes(str(v.Teacher));
      case "StudentsSetNotAvailableTimes":
        return a.students.some((s) => share(s, str(v.Students)));
      case "ActivityTagsNotOverlapping":
        return a.tags.some((t) => (v.ActivityTags as string[]).includes(t));
      case "StudentsSetHomeRoom":
      case "StudentsSetHomeRooms":
        return a.students.length === 1 && a.students[0] === str(v.Students);
      case "TeacherHomeRoom":
      case "TeacherHomeRooms":
        return a.teachers.length === 1 && a.teachers[0] === str(v.Teacher);
      case "SubjectPreferredRoom":
      case "SubjectPreferredRooms":
        return a.subject === str(v.Subject);
      case "SubjectActivityTagPreferredRoom":
      case "SubjectActivityTagPreferredRooms":
        return a.subject === str(v.Subject) && a.tags.includes(str(v.ActivityTag));
      case "ActivityTagPreferredRoom":
      case "ActivityTagPreferredRooms":
        return a.tags.includes(str(v.ActivityTag));
    }
    if (!BY_FILTER.test(c.type)) return false;
    if (c.type.startsWith("Subactivities") && (a.groupId === 0 ? 1 : a.id - a.groupId + 1) !== v.ComponentNumber) return false;
    if (str(v.Teacher) && !a.teachers.includes(str(v.Teacher))) return false;
    if (str(v.Students) && !a.students.some((s) => share(s, str(v.Students)))) return false;
    if (str(v.Subject) && a.subject !== str(v.Subject)) return false;
    if (str(v.ActivityTag) && !a.tags.includes(str(v.ActivityTag))) return false;
    if ("Duration" in v && (v.Duration as number) >= 1 && a.duration !== v.Duration) return false;
    return true;
  };
}

/** GroupActivitiesInInitialOrderItem::getDetailedDescription (activity.cpp 160). */
function orderItem(ctx: DescribeContext, g: FetModel["initialOrder"][number]): string {
  let s = "Timetable generation option\nGroup activities in the initial order item\n" + `Number of activities=${g.ids.length}\n`;
  for (const id of g.ids) s += `Activity with id=${id} (${activityDescription(ctx, id, true)})\n`;
  if (!g.active) s += "Active group activities in the initial order item=no\n";
  if (g.comments) s += `Comments=${g.comments}\n`;
  return s;
}

const LINE = "--------------------------------------------------\n";

/** The three texts of each activity, each made only when asked for, and the constraints' descriptions only once. */
export function describer(m: FetModel) {
  const ctx = contextOf(m);
  const students = studentsOf(m);
  const related = relatedTo(m);
  const long = new Map<Constraint, string>();
  const describe = (c: Constraint) => {
    let d = long.get(c);
    if (d === undefined) long.set(c, (d = longDescription(ctx, c)));
    return d;
  };
  return {
    description: describeActivity,
    detailed: (a: Activity) => detailedActivity(a, students(a)),
    /** Activity::getDetailedDescriptionWithConstraints, as plain text. */
    withConstraints(a: Activity): string {
      let s = detailedActivity(a, students(a)) + LINE + "Time constraints directly related to this activity:\n";
      for (const c of m.timeConstraints) if (related(c, a)) s += "\n" + describe(c);
      s += LINE + "Space constraints directly related to this activity:\n";
      for (const c of m.spaceConstraints) if (related(c, a)) s += "\n" + describe(c);
      s += LINE;
      if (m.initialOrder.length) {
        s += "Timetable generation options directly related to this activity:\n";
        for (const g of m.initialOrder) if (g.ids.includes(a.id)) s += "\n" + orderItem(ctx, g);
        s += LINE;
      }
      return s;
    },
  };
}

/** Qt's case-insensitive comparison folds case; lower case is the same for the texts FET's examples hold. */
const fold = (s: string) => s.toLowerCase();

/** A regular expression as QRegularExpression takes it; one that isn't valid matches nothing, as there. */
function regexp(text: string, caseSensitive: boolean): RegExp | null {
  try {
    return new RegExp(text, caseSensitive ? "" : "i");
  } catch {
    return null;
  }
}

/** Whether the filter is valid: FET's dialog takes any text; a regular expression JavaScript can't read is refused here. */
export function filterProblem(f: ActivityFilter): string | null {
  if (!f.rows.length) return "Give the filter at least one row";
  for (const r of f.rows) if ((r.how === "regexp" || r.how === "notRegexp") && !regexp(r.text, f.caseSensitive)) return `“${r.text}” isn't a regular expression this app can read`;
  return null;
}

/**
 * LockAdvancedDialog::filterOk: the rows are taken in a stable order of what they search (descriptions first, as they are the
 * cheapest), each text made once; with "all" the first row that fails rejects, with "any" the first that holds accepts.
 */
export function filterOk(f: ActivityFilter, d: ReturnType<typeof describer>, a: Activity): boolean {
  const order = f.rows.map((r, i) => i).sort((x, y) => FILTER_ON.indexOf(f.rows[x].on) - FILTER_ON.indexOf(f.rows[y].on) || x - y);
  const made = new Map<string, string>();
  for (const i of order) {
    const r = f.rows[i];
    let s = made.get(r.on);
    if (s === undefined) made.set(r.on, (s = d[r.on](a)));
    let ok: boolean;
    if (r.how === "contains" || r.how === "notContains") {
      const has = f.caseSensitive ? s.includes(r.text) : fold(s).includes(fold(r.text));
      ok = r.how === "contains" ? has : !has;
    } else {
      const re = regexp(r.text, f.caseSensitive);
      const has = re ? re.test(s) : false;
      ok = r.how === "regexp" ? has : !has;
    }
    if (f.all && !ok) return false;
    if (!f.all && ok) return true;
  }
  return f.all;
}

/** The ids of the activities the filter picks, from those given, in their order. */
export function filtered(m: FetModel, f: ActivityFilter, among: Activity[] = m.activities): number[] {
  const d = describer(m);
  const out: number[] = [];
  for (const a of among) if (filterOk(f, d, a)) out.push(a.id);
  return out;
}

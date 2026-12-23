// FET's CSV export (File > Export > CSV, and fet-cl --exportcsv=true): the data as nine spreadsheet files, and the timetable.
// A port of Export::exportCSV and its parts in src/cl/exportcl.cpp (the interface's exportinterface.cpp writes the same files).
// Not ported: the notes FET prints while exporting (which min days constraints it passed over, names holding "+" or "|",
// subactivities edited separately, virtual rooms); they change no file.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Activity, Constraint, FetModel } from "./model.js";
import { fetNumber } from "./numbers.js";
import type { Placement } from "./results.js";

export interface CsvOptions {
  /** FET's choices: comma, semicolon or vertical bar. */
  fieldSeparator: "," | ";" | "|";
  /** Double quotes, single quotes or none. */
  textQuote: '"' | "'" | "";
  /** Whether the first line names the columns. */
  head: boolean;
}

/** fet-cl's defaults, and the export dialog's. */
export const CSV_DEFAULTS: CsvOptions = { fieldSeparator: ",", textQuote: '"', head: true };

/** The files' names after FET's prefix (the .fet file's name and "_"), in the order FET writes them. */
export const CSV_FILES = [
  "activity_tags.csv",
  "rooms_and_buildings.csv",
  "subjects.csv",
  "teachers.csv",
  "students.csv",
  "activities.csv",
  "statistics_activities.csv",
  "teacher_not_available.csv",
  "timetable.csv",
] as const;

/** A weight as CustomFETString::number writes it; a weight that isn't finite is read as "inf". */
const weightText = (w: number) => (Number.isFinite(w) ? fetNumber(w) : "inf");
const weightOf = (c: Constraint) => (c.weight === "inf" ? Infinity : c.weight);

/** Export::protectCSV: doubles each double quote, whatever the quote character is. */
const protect = (s: string) => s.replaceAll('"', '""');
/** Export::protectCSVComments: also a new line becomes a space. */
const protectComments = (s: string) => protect(s).replaceAll("\n", " ");

/** A QTextStream with a byte order mark: the mark goes before the first thing written. */
class Out {
  private parts: string[] = [];
  put(...xs: (string | number)[]) {
    for (const x of xs) this.parts.push(String(x));
  }
  line(...xs: (string | number)[]) {
    this.put(...xs, "\n");
  }
  text() {
    const s = this.parts.join("");
    return s ? "\uFEFF" + s : "";
  }
}

/**
 * The nine files, by their names in CSV_FILES. timetable.csv lists the placements, or is only its heading when there are none
 * (FET writes it so when no timetable has been generated).
 */
export function exportCsv(m: FetModel, placements: Placement[] | null, o: CsvOptions = CSV_DEFAULTS): Record<(typeof CSV_FILES)[number], string> {
  return {
    "activity_tags.csv": activityTags(m, o),
    "rooms_and_buildings.csv": roomsAndBuildings(m, o),
    "subjects.csv": subjects(m, o),
    "teachers.csv": teachers(m, o),
    "students.csv": students(m, o),
    "activities.csv": activities(m, o),
    "statistics_activities.csv": statistics(m, o),
    "teacher_not_available.csv": teacherNotAvailable(m, o),
    "timetable.csv": timetable(m, placements, o),
  };
}

function heading(out: Out, o: CsvOptions, names: string[]) {
  if (o.head) out.line(names.map((n) => o.textQuote + n + o.textQuote).join(o.fieldSeparator));
}

/** Export::exportCSVActivityTags, exportCSVSubjects, exportCSVTeachers: a name and comments each. */
function nameAndComments(o: CsvOptions, title: string, list: { name: string; comments: string }[]) {
  const out = new Out();
  const q = o.textQuote;
  heading(out, o, [title, "Comments"]);
  for (const x of list) out.line(q, protect(x.name), q, o.fieldSeparator, q, protectComments(x.comments), q);
  return out.text();
}
const activityTags = (m: FetModel, o: CsvOptions) => nameAndComments(o, "Activity Tag", m.activityTags);
const subjects = (m: FetModel, o: CsvOptions) => nameAndComments(o, "Subject", m.subjects);
const teachers = (m: FetModel, o: CsvOptions) => nameAndComments(o, "Teacher", m.teachers);

/** Export::exportCSVRoomsAndBuildings: virtual rooms as ordinary ones; buildings only through their rooms. */
function roomsAndBuildings(m: FetModel, o: CsvOptions) {
  const out = new Out();
  const q = o.textQuote;
  const f = o.fieldSeparator;
  heading(out, o, ["Room", "Room Capacity", "Building", "Comments"]);
  for (const r of m.rooms) out.line(q, protect(r.name), q, f, r.capacity, f, q, protect(r.building), q, f, q, protectComments(r.comments), q);
  return out.text();
}

/** Export::exportCSVStudents: a line for each year, then each of its groups, then each of their subgroups, repeating the years and groups. */
function students(m: FetModel, o: CsvOptions) {
  const out = new Out();
  const q = o.textQuote;
  const f = o.fieldSeparator;
  heading(out, o, ["Year", "Number of Students per Year", "Group", "Number of Students per Group", "Subgroup", "Number of Students per Subgroup", "Comments"]);
  const byName = new Map(m.studentsSets.map((s) => [s.name, s]));
  for (const yn of m.years) {
    const y = byName.get(yn);
    if (!y) continue;
    out.line(q, protect(y.name), q, f, y.number, f, f, f, f, f, q, protectComments(y.comments), q);
    for (const gn of y.below) {
      const g = byName.get(gn);
      if (!g) continue;
      out.line(q, protect(y.name), q, f, y.number, f, q, protect(g.name), q, f, g.number, f, f, f, q, protectComments(g.comments), q);
      for (const sn of g.below) {
        const s = byName.get(sn);
        if (!s) continue;
        out.line(q, protect(y.name), q, f, y.number, f, q, protect(g.name), q, f, g.number, f, q, protect(s.name), q, f, s.number, f, q, protectComments(s.comments), q);
      }
    }
  }
  return out.text();
}

type MinDays = Constraint & { type: "MinDaysBetweenActivities" | "MinHalfDaysBetweenActivities" };

/**
 * The min days or min half days constraint shown with each split activity: Export::exportCSVActivities' first part. Only an
 * active constraint over exactly the whole activity counts. Of several, a min days one wins over a min half days one, then the
 * larger weight, then more days, then "consecutive if on the same day"; on a full tie the first stays.
 */
function minDaysOfActivities(m: FetModel): Map<number, MinDays> {
  const groupOf = new Map<number, number>();
  const parts = new Map<number, number>();
  for (const a of m.activities) {
    groupOf.set(a.id, a.groupId);
    if (a.groupId > 0) parts.set(a.groupId, (parts.get(a.groupId) ?? 0) + 1);
  }
  const chosen = new Map<number, MinDays>();
  for (const c of m.timeConstraints) {
    if (!c.active || (c.type !== "MinDaysBetweenActivities" && c.type !== "MinHalfDaysBetweenActivities")) continue;
    const ids = new Set(c.values.ActivityIds as number[]);
    let repres = -1;
    for (const id of c.values.ActivityIds as number[]) if ((groupOf.get(id) ?? 0) === id) repres = id;
    if (repres <= 0 || ids.size !== (parts.get(repres) ?? 0)) continue;
    let whole = true;
    for (const id of ids) if ((groupOf.get(id) ?? 0) !== repres) whole = false;
    if (!whole) continue;
    const old = chosen.get(repres);
    if (!old) {
      chosen.set(repres, c as MinDays);
      continue;
    }
    if (old.type !== c.type) {
      // A min days constraint is stronger than a min half days one.
      if (c.type === "MinDaysBetweenActivities") chosen.set(repres, c as MinDays);
      continue;
    }
    const [od, cd] = [old.values.MinDays as number, c.values.MinDays as number];
    if (weightOf(old) < weightOf(c)) chosen.set(repres, c as MinDays);
    else if (weightOf(old) > weightOf(c)) continue;
    else if (od > cd) continue;
    else if (od < cd) chosen.set(repres, c as MinDays);
    else if (old.values.ConsecutiveIfSameDay) continue;
    else if (c.values.ConsecutiveIfSameDay) chosen.set(repres, c as MinDays);
  }
  return chosen;
}

/**
 * Export::isActivityNotManuallyEditedPart1: a split activity's students, subject, teachers and tags, from its first part, or,
 * where its parts differ, each part's separated by "|". The parts are those that follow it in the list with its group id.
 */
function fieldsOf(m: FetModel, at: number) {
  const a = m.activities[at];
  const group: Activity[] = [];
  if (a.groupId !== 0) {
    for (let i = at; i < m.activities.length; i++) {
      const b = m.activities[i];
      if (b.groupId !== 0 && b.groupId === a.groupId) group.push(b);
      else break;
    }
  }
  const plus = (l: string[]) => l.map(protect).join("+");
  // The parts differ where their lists (or subjects) aren't equal, as QStringList's ==.
  const field = (k: (x: Activity) => string[]) => (group.every((b) => JSON.stringify(k(b)) === JSON.stringify(k(a))) ? plus(k(a)) : group.map((b) => plus(k(b))).join("|"));
  return {
    students: field((x) => x.students),
    subject: field((x) => [x.subject]),
    teachers: field((x) => x.teachers),
    tags: field((x) => x.tags),
  };
}

/** Export::exportCSVActivities: one line for each activity that isn't a later part of a split one, inactive ones too. */
function activities(m: FetModel, o: CsvOptions) {
  const out = new Out();
  const q = o.textQuote;
  const f = o.fieldSeparator;
  heading(out, o, ["Students Sets", "Subject", "Teachers", "Activity Tags", "Total Duration", "Split Duration", "Min Days", "Weight", "Consecutive", "Comments"]);
  const minDays = minDaysOfActivities(m);
  for (let ai = 0; ai < m.activities.length; ai++) {
    const a = m.activities[ai];
    if (a.groupId !== a.id && a.groupId !== 0) continue;
    const x = fieldsOf(m, ai);
    out.put(q, x.students, q, f, q, x.subject, q, f, q, x.teachers, q, f, q, x.tags, q, f, a.totalDuration, f, q);
    if (a.groupId !== 0) {
      const ds: number[] = [];
      for (let i = ai; i < m.activities.length && m.activities[i].groupId === a.groupId; i++) ds.push(m.activities[i].duration);
      out.put(ds.join("+"));
    } else if (a.duration > 1) out.put(a.duration);
    out.put(q, f);
    const c = minDays.get(a.id);
    if (c) {
      // A QTextStream writes a bool as 1 or 0.
      const days = fetNumber(c.values.MinDays as number) + (c.type === "MinHalfDaysBetweenActivities" ? "h" : "");
      out.line(days, f, weightText(weightOf(c)), f, c.values.ConsecutiveIfSameDay ? 1 : 0, f, q, protectComments(a.comments), q);
    } else out.line(f, f, f, q, protectComments(a.comments), q);
  }
  return out.text();
}

/** QString::localeAwareCompare in the C locale, as fet-cl runs: by UTF-16 code units. */
const codeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Export::exportCSVActivitiesStatistics: the active activities' durations summed by students, subject and teachers, the lines
 * in the order of a QMap of LocaleString over the whole start of the line (quotes and separators included). FET writes the
 * heading's end of line even with no heading.
 */
function statistics(m: FetModel, o: CsvOptions) {
  const out = new Out();
  const q = o.textQuote;
  const f = o.fieldSeparator;
  // The heading's end of line is written with no heading too (exportcl.cpp), so the file then starts with an empty line.
  if (o.head) out.put(q, "Students Sets", q, f, q, "Subject", q, f, q, "Teachers", q, f, q, "Total Duration", q);
  out.line();
  const sums = new Map<string, number>();
  for (const a of m.activities) {
    if (!a.active) continue;
    const key = q + a.students.map(protect).join("+") + q + f + q + protect(a.subject) + q + f + q + a.teachers.map(protect).join("+") + q + f;
    sums.set(key, (sums.get(key) ?? 0) + a.duration);
  }
  for (const key of [...sums.keys()].sort(codeUnits)) out.line(key, q, sums.get(key)!, q);
  return out.text();
}

/**
 * Export::exportCSVTimetable: for each placed active activity, in the order of the activities list, a line for each hour it
 * lasts. Only printable activity tags. A virtual room shows as its real rooms joined by "+", as fet-cl's default
 * (SHOW_VIRTUAL_ROOMS_IN_TIMETABLES false) does.
 */
function timetable(m: FetModel, placements: Placement[] | null, o: CsvOptions) {
  const out = new Out();
  const q = o.textQuote;
  const f = o.fieldSeparator;
  heading(out, o, ["Activity Id", "Day", "Hour", "Students Sets", "Subject", "Teachers", "Activity Tags", "Room", "Comments"]);
  if (!placements) return out.text();
  const printable = new Set(m.activityTags.filter((t) => t.printable).map((t) => t.name));
  const at = new Map<number, Placement>();
  for (const p of placements) if (!at.has(p.activityId)) at.set(p.activityId, p);
  const rooms = new Map(m.rooms.map((r) => [r.name, r]));
  for (const a of m.activities) {
    const p = at.get(a.id);
    if (!a.active || !p || p.day === null || p.hour === null) continue;
    const room = rooms.get(p.room);
    const where = !room ? "" : room.virtual ? protect(p.realRooms.join("+")) : protect(room.name);
    for (let dd = 0; dd < a.duration; dd++) {
      out.line(
        q, a.id, q, f,
        q, protect(m.days[p.day]?.name ?? ""), q, f,
        q, protect(m.hours[p.hour + dd]?.name ?? ""), q, f,
        q, a.students.map(protect).join("+"), q, f,
        q, protect(a.subject), q, f,
        q, a.teachers.map(protect).join("+"), q, f,
        q, a.tags.filter((t) => printable.has(t)).map(protect).join("+"), q, f,
        q, where, q, f,
        q, protectComments(a.comments), q,
      );
    }
  }
  return out.text();
}

/**
 * Export::exportCSVTeacherNotAvailable: for each teacher and hour, the weight of not being available each day: 100 where their
 * not available times constraint (active or not) says so, else the largest weight of an active preferred time slots constraint
 * of that teacher alone that leaves the slot out. The comments, on the teacher's first line, are those of the not available
 * constraint, then each such preferred time slots constraint's after a space.
 */
function teacherNotAvailable(m: FetModel, o: CsvOptions) {
  const out = new Out();
  const q = o.textQuote;
  const f = o.fieldSeparator;
  if (o.head) {
    out.put(q, protect("Teacher Name"), q, f, q, protect("Hour"), q, f);
    for (const d of m.days) out.put(q, protect(d.name), q, f);
    out.line(q, protect("Comments"), q);
  }
  const nd = m.days.length;
  const nh = m.hours.length;
  const index = new Map(m.teachers.map((t, i) => [t.name, i]));
  const weights = m.teachers.map(() => Array.from({ length: nd * nh }, () => 0));
  const comments = m.teachers.map(() => "");
  for (const c of m.timeConstraints) {
    if (c.type !== "TeacherNotAvailableTimes") continue;
    const t = index.get(c.values.Teacher as string);
    if (t === undefined) continue;
    for (const s of c.values.Slots as { day: number; hour: number }[]) weights[t][s.day * nh + s.hour] = 100;
    comments[t] = c.comments;
  }
  for (const c of m.timeConstraints) {
    const v = c.values;
    if (c.type !== "ActivitiesPreferredTimeSlots" || !c.active || !v.Teacher || v.Students || v.Subject || v.ActivityTag) continue;
    const t = index.get(v.Teacher as string);
    if (t === undefined) continue;
    const preferred = new Set((v.Slots as { day: number; hour: number }[]).map((s) => s.day * nh + s.hour));
    for (let i = 0; i < nd * nh; i++) if (!preferred.has(i) && weights[t][i] < weightOf(c)) weights[t][i] = weightOf(c);
    if (c.comments) comments[t] += " " + c.comments.replaceAll("\n", " ");
  }
  for (let t = 0; t < m.teachers.length; t++) {
    for (let h = 0; h < nh; h++) {
      out.put(q, protect(m.teachers[t].name), q, f, q, protect(m.hours[h].name), q, f);
      for (let d = 0; d < nd; d++) {
        const w = weights[t][d * nh + h];
        if (w > 0) out.put(weightText(w));
        out.put(f);
      }
      out.line(q, h === 0 ? protect(comments[t].replaceAll("\n", " ")) : "", q);
    }
  }
  return out.text();
}

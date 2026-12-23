// Whether the rules of "Find a rule" (src/needs/catalog.ts) do what their needs say, by FET itself. For each case below: a small
// made-up school is generated with a few seeds, once as it is and once with the need's rule, filled in as the app fills it in plus
// what a person must choose (which teacher, which lessons). A checker written from the need's sentence, not from FET's constraint,
// counts how often each timetable breaks the need. It must never be broken with the rule, FET must find timetables with it, and it
// must be broken at least once without it, or the case would prove nothing. Where it
// can be said simply, something at the need's limit must also turn up with the rule, so that a rule that is too strict fails.
//   FET_CL=/path/to/fet-cl npx tsx scripts/needs-check.ts [need ...] [--seeds N]
// Left out: needs answered by a page of the app or that FET can't meet; docs/status/find-rule.md lists the needs without a case.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyEdit, type Edit } from "../src/edit/index.js";
import DEFAULTS from "../src/edit/defaults.json" with { type: "json" };
import { generate } from "../src/engine/fetcl.js";
import { isRule, NEEDS, typeIn, type Values } from "../src/needs/catalog.js";
import { evalLimit } from "../src/translator/limit.js";
import { emptyModel, type FetModel, type Mode } from "../src/translator/model.js";
import { readActivitiesXml } from "../src/translator/results.js";
import { TYPES } from "../src/translator/schema.js";
import { writeFet } from "../src/translator/write.js";

const args = process.argv.slice(2);
const at = args.indexOf("--seeds");
const SEEDS = at >= 0 ? Number(args[at + 1]) : 12;
const only = args.filter((_, i) => at < 0 || (i !== at && i !== at + 1));

function edited(m: FetModel, ...edits: Edit[]): FetModel {
  for (const e of edits) {
    const r = applyEdit(m, e);
    if (!r.ok) throw new Error(`${e.op}: ${r.refusal}`);
    m = r.model;
  }
  return m;
}

/** Three classes with five subjects of four hours each, one teacher a subject, ten rooms in two buildings. Science has a double. */
function school(mode: Mode): FetModel {
  const halves = mode === "Mornings_Afternoons";
  const pair = (name: string) => ({ name, longName: "" });
  let m = emptyModel(mode);
  const week = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  m = { ...m, days: (halves ? week.flatMap((d) => [d + " am", d + " pm"]) : week).map(pair), hours: Array.from({ length: halves ? 4 : 6 }, (_, i) => pair(String(i + 1))) };
  if (halves) m = { ...m, realDays: week.map(pair), realHours: Array.from({ length: 8 }, (_, i) => pair(String(i + 1))) };
  m.timeConstraints = [{ type: "BasicCompulsoryTime", weight: 100, active: true, comments: "", values: {} }];
  m.spaceConstraints = [{ type: "BasicCompulsorySpace", weight: 100, active: true, comments: "", values: {} }];
  const teaches = { Maths: "Ada", English: "Ben", Science: "Cleo", Art: "Dan", PE: "Eve" };
  for (const [subject, teacher] of Object.entries(teaches)) m = edited(m, { op: "add", what: "subject", name: subject }, { op: "add", what: "teacher", name: teacher, ...(halves ? { behavior: "Unrestricted" as const } : {}) });
  for (const c of ["7A", "7B", "7C"]) {
    m = edited(m, { op: "add", what: "students", name: c });
    for (const [subject, teacher] of Object.entries(teaches))
      for (const duration of subject === "Science" ? [2, 1, 1] : [1, 1, 1, 1]) m = edited(m, { op: "addActivity", activity: { teachers: [teacher], subject, tags: [], students: [c], duration, active: true, comments: "" } });
  }
  m = edited(m, { op: "addBuilding", name: "North" }, { op: "addBuilding", name: "South" });
  for (let i = 1; i <= 10; i++) m = edited(m, { op: "addRoom", name: `R${i}`, building: i % 2 ? "North" : "South", capacity: 100 });
  return m;
}

interface Lesson { id: number; subject: string; teacher: string; group: string; duration: number; day: number; hour: number; room: string; tags: string[] }
/** A timetable, for the checkers. Days are real days: in the mornings-afternoons mode the afternoon's hours follow the morning's. */
class Week {
  constructor(readonly lessons: Lesson[], readonly days: number, readonly hours: number) {}
  of(f: Partial<Lesson>): Lesson[] {
    return this.lessons.filter((l) => Object.entries(f).every(([k, v]) => l[k as keyof Lesson] === v));
  }
  /** For each day, which hours these lessons take, in order. */
  byDay(ls: Lesson[]): number[][] {
    return Array.from({ length: this.days }, (_, d) => ls.filter((l) => l.day === d).flatMap((l) => Array.from({ length: l.duration }, (_, i) => l.hour + i)).sort((a, b) => a - b));
  }
}
const TEACHERS = ["Ada", "Ben", "Cleo", "Dan", "Eve"];
const CLASSES = ["7A", "7B", "7C"];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const gaps = (day: number[]) => (day.length ? day[day.length - 1] - day[0] + 1 - new Set(day).size : 0);
const longest = (day: number[]) => day.reduce((r, h, i) => ({ now: i && day[i - 1] === h - 1 ? r.now + 1 : 1, max: Math.max(r.max, i && day[i - 1] === h - 1 ? r.now + 1 : 1) }), { now: 0, max: 0 }).max;
const every = (names: string[], w: Week, key: "teacher" | "group", bad: (days: number[][]) => number) => sum(names.map((n) => bad(w.byDay(w.of({ [key]: n })))));
const ends = (ls: Lesson[]) => [...ls].sort((a, b) => a.day * 100 + a.hour - b.day * 100 - b.hour);

interface Case {
  need: string;
  /** The answer's constraint, by its name in the official mode; none for the app's own forms. */
  type?: string;
  mode?: Mode;
  /** What a person chooses. */
  fill?: (m: FetModel) => Values;
  /** The app's own form, or anything else that is done first. */
  edits?: (m: FetModel) => Edit[];
  before?: (m: FetModel) => FetModel;
  bad: (w: Week) => number;
  /** What the rule must still allow, seen in at least one timetable: a rule that is stricter than the need is wrong too. */
  still?: (w: Week) => boolean;
}

const ids = (m: FetModel, f: (a: FetModel["activities"][number]) => boolean) => m.activities.filter(f).map((a) => a.id);
const maths7A = (m: FetModel) => ids(m, (a) => a.subject === "Maths" && a.students[0] === "7A");
const pe7A = (m: FetModel) => ids(m, (a) => a.subject === "PE" && a.students[0] === "7A");
const tagged = (tags: Record<string, (a: FetModel["activities"][number]) => boolean>) => (m0: FetModel) => {
  let m = edited(m0, ...Object.keys(tags).map((name): Edit => ({ op: "add", what: "tag", name })));
  for (const a of m.activities) a.tags = Object.keys(tags).filter((t) => tags[t](a));
  return m;
};
/** Every lesson may use any of these rooms, so that FET chooses one. */
const roomed = (m: FetModel) => edited(m, ...m.subjects.map((s): Edit => ({ op: "addConstraint", space: true, constraint: { type: "SubjectPreferredRooms", weight: 100, active: true, comments: "", values: { Subject: s.name, Rooms: m.rooms.map((r) => r.name) } } })));
const building = (l: Lesson) => (Number(l.room.slice(1)) % 2 ? "North" : "South");
const changes = (ls: Lesson[], of: (l: Lesson) => string, days = 5) => Array.from({ length: days }, (_, d) => { const x = ends(ls.filter((l) => l.day === d)); return x.slice(1).filter((l, i) => of(l) !== of(x[i])).length; });
const together = (w: Week, f: (l: Lesson) => boolean) => { const n = new Map<number, number>(); for (const l of w.lessons.filter(f)) for (let h = l.hour; h < l.hour + l.duration; h++) n.set(l.day * 100 + h, (n.get(l.day * 100 + h) ?? 0) + 1); return n; };
const shiftsShared = (w: Week, a: string, b: string, cut: number) => sum(Array.from({ length: w.days }, (_, d) => [0, 1].filter((s) => [a, b].every((t) => w.byDay(w.of({ teacher: t }))[d].some((h) => (h >= cut ? 1 : 0) === s))).length));
const used = (w: Week, t: string) => w.byDay(w.of({ teacher: t })).filter((d) => d.length).length;
const anyDay = (names: string[], w: Week, key: "teacher" | "group", f: (d: number[]) => boolean) => names.some((n) => w.byDay(w.of({ [key]: n })).some(f));
const MA = "Mornings_Afternoons" as const;

const CASES: Case[] = [
  { need: "teacher-away", edits: () => [{ op: "addConstraint", space: false, constraint: { type: "TeacherNotAvailableTimes", weight: 100, active: true, comments: "", values: { Teacher: "Ada", Slots: [0, 1, 2].map((hour) => ({ day: 4, hour })) } } }], bad: (w) => w.byDay(w.of({ teacher: "Ada" }))[4].filter((h) => h < 3).length },
  { need: "teacher-few-days", type: "TeacherMaxDaysPerWeek", fill: () => ({ Teacher: "Ada" }), bad: (w) => Math.max(0, w.byDay(w.of({ teacher: "Ada" })).filter((d) => d.length).length - 3), still: (w) => used(w, "Ada") === 3 },
  { need: "teacher-few-days", type: "TeacherMaxDaysPerWeek", mode: MA, fill: () => ({ Teacher: "Ada" }), bad: (w) => Math.max(0, w.byDay(w.of({ teacher: "Ada" })).filter((d) => d.length).length - 3), still: (w) => used(w, "Ada") === 3 },
  { need: "teacher-day-off", type: "TeachersMaxDaysPerWeek", bad: (w) => every(TEACHERS, w, "teacher", (ds) => (ds.every((d) => d.length) ? 1 : 0)), still: (w) => TEACHERS.some((t) => used(w, t) === 4) },
  { need: "teacher-day-off", type: "TeachersMaxDaysPerWeek", mode: MA, bad: (w) => every(TEACHERS, w, "teacher", (ds) => (ds.every((d) => d.length) ? 1 : 0)), still: (w) => TEACHERS.some((t) => used(w, t) === 4 && w.byDay(w.of({ teacher: t })).reduce((n, d) => n + (d[0] < 4 ? 1 : 0) + (d.length && d.at(-1)! >= 4 ? 1 : 0), 0) > 4) },
  { need: "teacher-day-off-either", type: "TeacherPairOfMutuallyExclusiveSetsOfTimeSlots", fill: () => ({ Teacher: "Ada" }), bad: (w) => { const d = w.byDay(w.of({ teacher: "Ada" })); return d[0].length && d[4].length ? 1 : 0; } },
  { need: "teacher-day-off-either", type: "TeacherPairOfMutuallyExclusiveSetsOfTimeSlots", mode: MA, fill: () => ({ Teacher: "Ada" }), bad: (w) => { const d = w.byDay(w.of({ teacher: "Ada" })); return d[0].length && d[4].length ? 1 : 0; } },
  { need: "teacher-no-consecutive-days", type: "TeacherNoTwoConsecutiveDays", fill: () => ({ Teacher: "Ada" }), bad: (w) => w.byDay(w.of({ teacher: "Ada" })).filter((d, i, all) => i && d.length && all[i - 1].length).length },
  { need: "teacher-late-some-days", type: "TeacherIntervalMaxDaysPerWeek", fill: () => ({ Teacher: "Ada" }), bad: (w) => Math.max(0, w.byDay(w.of({ teacher: "Ada" })).filter((d) => d.some((h) => h >= 3)).length - 2), still: (w) => w.byDay(w.of({ teacher: "Ada" })).filter((d) => d.some((h) => h >= (w.hours === 8 ? 4 : 3))).length === 2 },
  { need: "teacher-late-some-days", type: "TeachersIntervalMaxDaysPerWeek", mode: MA, bad: (w) => every(TEACHERS, w, "teacher", (ds) => Math.max(0, ds.filter((d) => d.some((h) => h >= 4)).length - 2)), still: (w) => w.byDay(w.of({ teacher: "Ada" })).filter((d) => d.some((h) => h >= (w.hours === 8 ? 4 : 3))).length === 2 },
  { need: "one-shift", edits: () => [{ op: "oneShift", teachers: ["Ada", "Ben"], starts: [3], wholeDay: false }], bad: (w) => every(["Ada", "Ben"], w, "teacher", (ds) => ds.filter((d) => d.some((h) => h < 3) && d.some((h) => h >= 3)).length), still: (w) => anyDay(["Ada"], w, "teacher", (d) => d[0] < 3) && anyDay(["Ada"], w, "teacher", (d) => d[0] >= 3) },
  { need: "one-shift", mode: MA, edits: () => [{ op: "oneShift", teachers: ["Ada"], starts: [], wholeDay: false }], bad: (w) => every(["Ada"], w, "teacher", (ds) => ds.filter((d) => d.some((h) => h < 4) && d.some((h) => h >= 4)).length), still: (w) => anyDay(["Ada"], w, "teacher", (d) => d[0] < 3) && anyDay(["Ada"], w, "teacher", (d) => d[0] >= 3) },
  { need: "couple-apart", edits: () => [{ op: "keepApart", teachers: ["Ada", "Ben"], starts: [3], wholeDay: false }], bad: (w) => shiftsShared(w, "Ada", "Ben", 3), still: (w) => w.byDay(w.of({ teacher: "Ada" })).some((d, i) => d.length > 0 && w.byDay(w.of({ teacher: "Ben" }))[i].length > 0) },
  { need: "couple-apart", edits: () => [{ op: "keepApart", teachers: ["Ada", "Ben"], starts: [], wholeDay: false }], bad: (w) => shiftsShared(w, "Ada", "Ben", 99), still: (w) => used(w, "Ada") + used(w, "Ben") <= 5 },
  { need: "couple-apart", mode: MA, edits: () => [{ op: "keepApart", teachers: ["Ada", "Ben"], starts: [], wholeDay: false }], bad: (w) => shiftsShared(w, "Ada", "Ben", 4), still: (w) => w.byDay(w.of({ teacher: "Ada" })).some((d, i) => d.length > 0 && w.byDay(w.of({ teacher: "Ben" }))[i].length > 0) },
  { need: "couple-apart", mode: MA, edits: () => [{ op: "keepApart", teachers: ["Ada", "Ben"], starts: [], wholeDay: true }], bad: (w) => shiftsShared(w, "Ada", "Ben", 99), still: (w) => used(w, "Ada") + used(w, "Ben") <= 5 },
  { need: "teacher-max-hours", type: "TeachersMaxHoursDaily", fill: () => ({ MaxHoursDaily: 3 }), bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d) => d.length > 3).length), still: (w) => anyDay(TEACHERS, w, "teacher", (d) => d.length === 3) },
  { need: "teacher-max-hours", type: "TeachersMaxHoursDaily", mode: MA, fill: () => ({ MaxHoursDaily: 3 }), bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d) => d.length > 3).length), still: (w) => anyDay(TEACHERS, w, "teacher", (d) => d.length === 3) },
  { need: "teacher-min-hours", type: "TeachersMinHoursDaily", bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d) => d.length === 1).length), still: (w) => anyDay(TEACHERS, w, "teacher", (d) => d.length === 2) },
  { need: "teacher-min-hours", type: "TeachersMinHoursDaily", mode: MA, bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d) => d.length === 1).length), still: (w) => anyDay(TEACHERS, w, "teacher", (d) => d.length === 2) },
  { need: "teacher-long-day", type: "TeachersMaxSpanPerDay", bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d) => d.includes(0) && d.includes(5)).length), still: (w) => anyDay(TEACHERS, w, "teacher", (d) => d.length > 0 && d.at(-1)! - d[0] === 4) },
  { need: "teacher-night-rest", type: "TeachersMinRestingHours", bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d, i) => i && d.length && ds[i - 1].length && 5 - ds[i - 1].at(-1)! + d[0] < 2).length) },
  { need: "teacher-gaps", type: "TeachersMaxGapsPerWeek", bad: (w) => every(TEACHERS, w, "teacher", (ds) => Math.max(0, sum(ds.map(gaps)) - 3)), still: (w) => TEACHERS.some((t) => sum(w.byDay(w.of({ teacher: t })).map(gaps)) === 3) },
  { need: "teacher-gaps", type: "TeachersMaxGapsPerWeek", mode: MA, bad: (w) => every(TEACHERS, w, "teacher", (ds) => Math.max(0, sum(ds.map(gaps)) - 3)), still: (w) => TEACHERS.some((t) => sum(w.byDay(w.of({ teacher: t })).map(gaps)) === 3) },
  { need: "teacher-two-gaps-in-a-row", type: "TeachersMaxGapsPerDay", bad: (w) => every(TEACHERS, w, "teacher", (ds) => sum(ds.map((d) => d.slice(1).filter((h, i) => h - d[i] > 2).length))) },
  { need: "teacher-lunch", type: "TeachersMaxHoursDailyInInterval", bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d) => d.includes(2) && d.includes(3)).length), still: (w) => anyDay(TEACHERS, w, "teacher", (d) => d.includes(w.hours / 2)) && anyDay(TEACHERS, w, "teacher", (d) => d.includes(w.hours / 2 - 1)) },
  { need: "teacher-lunch", type: "TeachersMaxHoursDailyInInterval", mode: MA, bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d) => d.includes(3) && d.includes(4)).length), still: (w) => anyDay(TEACHERS, w, "teacher", (d) => d.includes(w.hours / 2)) && anyDay(TEACHERS, w, "teacher", (d) => d.includes(w.hours / 2 - 1)) },
  { need: "teacher-breather", type: "TeachersMaxHoursContinuously", bad: (w) => every(TEACHERS, w, "teacher", (ds) => ds.filter((d) => longest(d) > 3).length), still: (w) => anyDay(TEACHERS, w, "teacher", (d) => longest(d) === 3) },
  { need: "cover", type: "ActivitiesMaxSimultaneousInSelectedTimeSlots", bad: (w) => [...together(w, () => true).values()].filter((n) => n > 3).length, before: (m) => edited(m, ...["8A", "8B"].flatMap((name): Edit[] => [{ op: "add", what: "students", name }, ...["Maths", "Art"].map((subject): Edit => ({ op: "addActivity", activity: { teachers: [subject === "Maths" ? "Ada" : "Dan"], subject, tags: [], students: [name], duration: 1, active: true, comments: "" } }))])) },
  { need: "students-gaps", type: "StudentsMaxGapsPerWeek", bad: (w) => every(CLASSES, w, "group", (ds) => sum(ds.map(gaps))) },
  { need: "students-gaps", type: "StudentsMaxGapsPerWeek", mode: MA, bad: (w) => every(CLASSES, w, "group", (ds) => sum(ds.map(gaps))) },
  { need: "students-start", type: "StudentsEarlyMaxBeginningsAtSecondHour", bad: (w) => every(CLASSES, w, "group", (ds) => ds.filter((d) => d.length && d[0] > 0).length) },
  { need: "students-start-later", type: "ActivitiesOccupyMinTimeSlotsFromSelection", fill: (m) => ({ ActivityIds: ids(m, (a) => a.students[0] === "7A") }), bad: (w) => w.byDay(w.of({ group: "7A" })).filter((d) => !d.length || d[0] > 2).length },
  { need: "students-max-hours", type: "StudentsMaxHoursDaily", fill: () => ({ MaxHoursDaily: 4 }), bad: (w) => every(CLASSES, w, "group", (ds) => ds.filter((d) => d.length > 4).length), still: (w) => anyDay(CLASSES, w, "group", (d) => d.length === 4) },
  { need: "students-min-hours", type: "StudentsMinHoursDaily", bad: (w) => every(CLASSES, w, "group", (ds) => ds.filter((d) => d.length < 4).length), still: (w) => anyDay(CLASSES, w, "group", (d) => d.length === 4) },
  { need: "students-away", type: "StudentsSetNotAvailableTimes", fill: () => ({ Students: "7A", Slots: [3, 4, 5].map((hour) => ({ day: 2, hour })) }), bad: (w) => w.byDay(w.of({ group: "7A" }))[2].filter((h) => h >= 3).length },
  { need: "everyone-break", type: "BreakTimes", fill: () => ({ Slots: [0, 1, 2, 3, 4].map((day) => ({ day, hour: 3 })) }), bad: (w) => sum(w.byDay(w.lessons).map((d) => d.filter((h) => h === 3).length)) },
  { need: "students-lunch", type: "StudentsMaxHoursDailyInInterval", bad: (w) => every(CLASSES, w, "group", (ds) => ds.filter((d) => d.includes(2) && d.includes(3)).length), still: (w) => anyDay(CLASSES, w, "group", (d) => d.includes(w.hours / 2)) && anyDay(CLASSES, w, "group", (d) => d.includes(w.hours / 2 - 1)) },
  { need: "students-lunch", type: "StudentsMaxHoursDailyInInterval", mode: MA, bad: (w) => every(CLASSES, w, "group", (ds) => ds.filter((d) => d.includes(3) && d.includes(4)).length), still: (w) => anyDay(CLASSES, w, "group", (d) => d.includes(w.hours / 2)) && anyDay(CLASSES, w, "group", (d) => d.includes(w.hours / 2 - 1)) },
  { need: "students-free-afternoon", type: "StudentsSetIntervalMaxDaysPerWeek", fill: () => ({ Students: "7A" }), bad: (w) => (w.byDay(w.of({ group: "7A" })).every((d) => d.some((h) => h >= 3)) ? 1 : 0) },
  { need: "students-days", type: "StudentsSetMaxDaysPerWeek", fill: () => ({ Students: "7A" }), bad: (w) => (w.byDay(w.of({ group: "7A" })).every((d) => d.length) ? 1 : 0), still: (w) => w.byDay(w.of({ group: "7A" })).filter((d) => d.length).length === 4 },
  { need: "students-hard-subjects", type: "StudentsActivityTagMaxHoursContinuously", before: tagged({ Hard: (a) => a.subject === "Maths" || a.subject === "Science" }), fill: () => ({ ActivityTag: "Hard" }), bad: (w) => sum(CLASSES.map((c) => w.byDay(w.of({ group: c }).filter((l) => l.tags.includes("Hard"))).filter((d) => longest(d) > 2).length)) },
  { need: "students-hard-subjects", type: "StudentsActivityTagMaxHoursDaily", before: tagged({ Hard: (a) => a.subject === "Maths" || a.subject === "Science" }), fill: () => ({ ActivityTag: "Hard" }), bad: (w) => sum(CLASSES.map((c) => w.byDay(w.of({ group: c }).filter((l) => l.tags.includes("Hard"))).filter((d) => d.length > 3).length)) },
  { need: "days-between", type: "MinDaysBetweenActivities", fill: (m) => ({ ActivityIds: maths7A(m).slice(0, 3), Weight: 100 }), bad: (w) => { const d = maths(w).slice(0, 3).map((l) => l.day).sort((a, b) => a - b); return d.slice(1).filter((x, i) => x - d[i] < 2).length; } },
  { need: "different-days", type: "MinDaysBetweenActivities", fill: (m) => ({ ActivityIds: maths7A(m), Weight: 100 }), bad: (w) => 4 - new Set(maths(w).map((l) => l.day)).size },
  { need: "double-if-same-day", type: "MinDaysBetweenActivities", fill: (m) => ({ ActivityIds: maths7A(m) }), bad: (w) => w.byDay(maths(w)).filter((d) => d.length > 2 || (d.length === 2 && d[1] - d[0] > 1)).length },
  { need: "subject-morning", type: "ActivitiesPreferredTimeSlots", bad: (w) => w.of({ subject: "Maths" }).filter((l) => l.hour >= 3).length },
  { need: "fixed-time", type: "ActivityPreferredStartingTime", fill: (m) => ({ ActivityId: maths7A(m)[0], Day: 1, Hour: 2 }), bad: (w) => (maths(w)[0].day === 1 && maths(w)[0].hour === 2 ? 0 : 1) },
  { need: "double-start", type: "ActivitiesPreferredStartingTimes", bad: (w) => w.of({ duration: 2 }).filter((l) => l.hour % 2).length },
  { need: "last-lesson", type: "ActivitiesEndStudentsDay", fill: () => ({ Subject: "PE", Students: "7A" }), bad: (w) => w.of({ subject: "PE", group: "7A" }).filter((l) => l.hour !== w.byDay(w.of({ group: "7A" }))[l.day].at(-1)).length },
  { need: "last-lesson", type: "ActivitiesBeginOrEndStudentsDay", fill: () => ({ Subject: "PE", Students: "7A" }), bad: (w) => w.of({ subject: "PE", group: "7A" }).filter((l) => { const d = w.byDay(w.of({ group: "7A" }))[l.day]; return l.hour !== d.at(-1) && l.hour !== d[0]; }).length },
  { need: "not-always-last", type: "ActivitiesOccupyMaxTimeSlotsFromSelection", fill: (m) => ({ ActivityIds: ids(m, (a) => a.subject === "Maths") }), bad: (w) => Math.max(0, w.of({ subject: "Maths" }).filter((l) => l.hour === 5).length - 1) },
  { need: "last-then-first", type: "ActivitiesPairOfMutuallyExclusiveTimeSlots", fill: (m) => ({ ActivityIds: ids(m, (a) => a.subject === "Maths") }), bad: (w) => { const d = w.byDay(w.of({ subject: "Maths" })); return d[0].includes(5) && d[1].includes(0) ? 1 : 0; } },
  { need: "max-at-once", type: "ActivitiesMaxSimultaneousInSelectedTimeSlots", fill: (m) => ({ ActivityIds: m.activities.map((a) => a.id) }), bad: (w) => [...together(w, () => true).values()].filter((n) => n > 2).length, still: (w) => [...together(w, () => true).values()].some((n) => n === 2) },
  { need: "teacher-same-class", type: "TeacherActivityTagMaxHoursDaily", before: tagged({ "Ada 7A": (a) => a.teachers[0] === "Ada" && a.students[0] === "7A" }), fill: () => ({ Teacher: "Ada", ActivityTag: "Ada 7A" }), bad: (w) => w.byDay(maths(w)).filter((d) => d.length > 2).length },
  { need: "not-same-day", type: "StudentsMaxActivityTagsPerDayFromSet", before: tagged({ Art: (a) => a.subject === "Art", PE: (a) => a.subject === "PE" }), fill: () => ({ ActivityTags: ["Art", "PE"] }), bad: (w) => sum(CLASSES.map((c) => Array.from({ length: 5 }, (_, d) => ["Art", "PE"].every((s) => w.of({ group: c, subject: s, day: d }).length)).filter(Boolean).length)) },
  { need: "must-cover-times", type: "ActivitiesOccupyMinTimeSlotsFromSelection", fill: (m) => ({ ActivityIds: ids(m, (a) => a.teachers[0] === "Ada") }), bad: (w) => Math.max(0, 2 - w.of({ teacher: "Ada", hour: 0 }).length) },
  { need: "same-time", type: "ActivitiesSameStartingTime", fill: (m) => ({ ActivityIds: [maths7A(m)[0], ids(m, (a) => a.subject === "Art" && a.students[0] === "7B")[0]] }), bad: (w) => { const a = maths(w)[0]; const b = w.of({ subject: "Art", group: "7B" })[0]; return a.day === b.day && a.hour === b.hour ? 0 : 1; } },
  { need: "never-same-time", type: "ActivitiesNotOverlapping", fill: (m) => ({ ActivityIds: ids(m, (a) => a.subject === "Maths" || a.subject === "Art") }), bad: (w) => [...together(w, (l) => l.subject === "Maths" || l.subject === "Art").values()].filter((n) => n > 1).length },
  { need: "one-after-other", type: "TwoActivitiesConsecutive", fill: (m) => ({ FirstActivityId: maths7A(m)[0], SecondActivityId: pe7A(m)[0] }), bad: (w) => { const [a, b] = [maths(w)[0], w.of({ subject: "PE", group: "7A" })[0]]; return a.day === b.day && b.hour === a.hour + 1 ? 0 : 1; } },
  { need: "one-after-other", type: "TwoActivitiesGrouped", fill: (m) => ({ FirstActivityId: maths7A(m)[0], SecondActivityId: pe7A(m)[0] }), bad: (w) => { const [a, b] = [maths(w)[0], w.of({ subject: "PE", group: "7A" })[0]]; return a.day === b.day && Math.abs(b.hour - a.hour) === 1 ? 0 : 1; } },
  { need: "before", type: "TwoActivitiesOrdered", fill: (m) => ({ FirstActivityId: maths7A(m)[0], SecondActivityId: pe7A(m)[0] }), bad: (w) => { const [a, b] = [maths(w)[0], w.of({ subject: "PE", group: "7A" })[0]]; return b.day > a.day || (b.day === a.day && b.hour > a.hour) ? 0 : 1; } },
  { need: "same-day", type: "ActivitiesSameStartingDay", fill: (m) => ({ ActivityIds: [maths7A(m)[0], pe7A(m)[0], pe7A(m)[1]] }), bad: (w) => { const p = w.of({ subject: "PE", group: "7A" }); return new Set([maths(w)[0].day, p[0].day, p[1].day]).size - 1; } },
  { need: "on-few-days", type: "ActivitiesOccupyMaxSetsOfTimeSlotsFromSelection", fill: (m) => ({ ActivityIds: ids(m, (a) => a.subject === "Art") }), bad: (w) => Math.max(0, w.byDay(w.of({ subject: "Art" })).filter((d) => d.length).length - 2), still: (w) => w.byDay(w.of({ subject: "Art" })).filter((d) => d.length).length === 2 },
  { need: "on-few-days", type: "ActivitiesOccupyMaxSetsOfTimeSlotsFromSelection", mode: MA, fill: (m) => ({ ActivityIds: ids(m, (a) => a.subject === "Art") }), bad: (w) => Math.max(0, w.byDay(w.of({ subject: "Art" })).filter((d) => d.length).length - 2), still: (w) => w.byDay(w.of({ subject: "Art" })).filter((d) => d.length).length === 2 },
  { need: "gap-between-lessons", type: "MinGapsBetweenActivities", fill: (m) => ({ ActivityIds: [...maths7A(m), ...pe7A(m)] }), bad: (w) => sum(w.byDay(w.of({ group: "7A" }).filter((l) => l.subject === "Maths" || l.subject === "PE")).map((d) => d.slice(1).filter((h, i) => h - d[i] < 2).length)) },
  { need: "not-after", type: "StudentsMinGapsBetweenOrderedPairOfActivityTags", before: tagged({ Sport: (a) => a.subject === "PE", Numbers: (a) => a.subject === "Maths" }), fill: () => ({ FirstActivityTag: "Sport", SecondActivityTag: "Numbers" }), bad: (w) => sum(CLASSES.map((c) => w.of({ group: c, subject: "PE" }).filter((l) => w.of({ group: c, subject: "Maths", day: l.day, hour: l.hour + 1 }).length).length)) },
  { need: "teacher-room", type: "TeacherHomeRoom", fill: () => ({ Teacher: "Ada", Room: "R3" }), bad: (w) => w.of({ teacher: "Ada" }).filter((l) => l.room !== "R3").length },
  { need: "class-room", type: "StudentsSetHomeRoom", fill: () => ({ Students: "7A", Room: "R3" }), bad: (w) => w.of({ group: "7A" }).filter((l) => l.room !== "R3").length },
  { need: "subject-room", type: "SubjectPreferredRooms", fill: () => ({ Subject: "Science", Rooms: ["R1", "R2"] }), bad: (w) => w.of({ subject: "Science" }).filter((l) => l.room !== "R1" && l.room !== "R2").length },
  { need: "lesson-room", type: "ActivityPreferredRoom", fill: (m) => ({ ActivityId: maths7A(m)[0], Room: "R5" }), bad: (w) => (maths(w)[0].room === "R5" ? 0 : 1) },
  { need: "shared-gym", type: "SubjectPreferredRooms", fill: () => ({ Subject: "PE", Rooms: ["R1", "R2"] }), bad: (w) => w.of({ subject: "PE" }).filter((l, i, all) => !["R1", "R2"].includes(l.room) || all.slice(0, i).some((o) => o.room === l.room && o.day === l.day && o.hour === l.hour)).length },
  { need: "teacher-room-times", type: "TeacherRoomNotAvailableTimes", before: (m) => edited(m, { op: "addConstraint", space: true, constraint: { type: "TeacherHomeRooms", weight: 100, active: true, comments: "", values: { Teacher: "Ada", Rooms: ["R1", "R2"] } } }), fill: () => ({ Teacher: "Ada", Room: "R1", Slots: [0, 1, 2].flatMap((day) => [0, 1, 2, 3, 4, 5].map((hour) => ({ day, hour }))) }), bad: (w) => w.of({ teacher: "Ada", room: "R1" }).filter((l) => l.day < 3).length },
  { need: "room-closed", type: "RoomNotAvailableTimes", before: (m) => edited(m, ...["Art", "PE"].map((s): Edit => ({ op: "addConstraint", space: true, constraint: { type: "SubjectPreferredRooms", weight: 100, active: true, comments: "", values: { Subject: s, Rooms: ["R1", "R2"] } } }))), fill: () => ({ Room: "R1", Slots: [0, 1, 2, 3].flatMap((day) => [0, 1, 2].map((hour) => ({ day, hour }))) }), bad: (w) => w.of({ room: "R1" }).filter((l) => l.day < 4 && l.hour < 3).length },
  { need: "fewer-room-changes", type: "TeachersMaxRoomChangesPerDay", before: roomed, fill: () => ({ MaxRoomChangesPerDay: 0 }), bad: (w) => sum(TEACHERS.map((t) => sum(changes(w.of({ teacher: t }), (l) => l.room)))) },
  { need: "travel", type: "TeachersMinGapsBetweenBuildingChanges", before: roomed, bad: (w) => sum(TEACHERS.map((t) => { const x = ends(w.of({ teacher: t })); return x.slice(1).filter((l, i) => l.day === x[i].day && building(l) !== building(x[i]) && l.hour - (x[i].hour + x[i].duration) < 1).length; })) },
  { need: "one-building-a-day", type: "TeachersMaxBuildingChangesPerDay", before: roomed, bad: (w) => sum(TEACHERS.map((t) => sum(changes(w.of({ teacher: t }), building)))) },
  { need: "same-room-double", type: "ActivitiesSameRoomIfConsecutive", before: roomed, fill: (m) => ({ ActivityIds: ids(m, (a) => a.students[0] === "7A") }), bad: (w) => { const x = ends(w.of({ group: "7A" })); return x.slice(1).filter((l, i) => l.day === x[i].day && l.hour === x[i].hour + x[i].duration && l.room !== x[i].room).length; } },
  { need: "same-room-double", type: "ActivitiesOccupyMaxDifferentRooms", before: roomed, fill: (m) => ({ ActivityIds: maths7A(m) }), bad: (w) => new Set(maths(w).map((l) => l.room)).size - 1 },
  { need: "students-at-once", type: "ActivitiesMaxTotalNumberOfStudentsInSelectedTimeSlots", before: (m) => edited(m, ...CLASSES.map((name): Edit => ({ op: "studentsNumber", name, number: 45 }))), fill: (m) => ({ ActivityIds: m.activities.map((a) => a.id) }), bad: (w) => [...together(w, () => true).values()].filter((n) => n * 45 > 100).length },
];
function maths(w: Week) {
  return w.of({ subject: "Maths", group: "7A" });
}

/** What the app's form starts with (web/src/edit.tsx, startValues), for the kinds of field that `fill` leaves out here. */
function formValues(type: string, m: FetModel): Values {
  const vars = { days: m.days.length, hours: m.hours.length, terms: m.terms, days_per_term: m.daysPerTerm, ma: m.mode === MA };
  const num = (x: unknown) => (typeof x === "string" ? (evalLimit(x, vars) ?? 0) : x);
  const starts = (DEFAULTS as Record<string, Record<string, { other: unknown; halves: unknown }>>)[type] ?? {};
  const v: Values = {};
  for (const f of TYPES[type].fields) {
    const s = starts[f.name] ? (vars.ma ? starts[f.name].halves : starts[f.name].other) : null;
    if (["Teacher", "Students", "Subject", "ActivityTag", "Room", "Building"].includes(f.kind)) v[f.name] = "";
    else if (["ActivityIds", "ActivityIdSet", "ActivityTags", "Rooms", "RealRooms", "Slots", "SlotSets"].includes(f.kind)) v[f.name] = [];
    else v[f.name] = num(s ?? f.default ?? f.min ?? 0);
  }
  return v;
}

async function run(m: FetModel, seed: number): Promise<Week | string> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "needs-"));
  try {
    const r = await generate({ fet: writeFet(m), baseName: "s", timeLimitSeconds: 20, seeds: [seed, 2, 3, 4, 5, 6], workDir: dir });
    if (r.outcome !== "solved") return `${r.outcome}: ${r.stdout.trim().split("\n").slice(-4).join(" / ").slice(0, 400)}`;
    const file = r.files.find((f) => f.endsWith("_activities.xml"))!;
    const byId = new Map(m.activities.map((a) => [a.id, a]));
    const halves = m.mode === MA;
    const H = m.hours.length;
    const lessons = readActivitiesXml(readFileSync(path.join(r.outDir, file), "utf8"), m).map((p): Lesson => {
      const a = byId.get(p.activityId)!;
      const [day, hour] = [p.day!, p.hour!];
      return { id: p.activityId, subject: a.subject, teacher: a.teachers[0], group: a.students[0], duration: a.duration, tags: a.tags, room: p.room ?? "", day: halves ? day >> 1 : day, hour: halves ? hour + (day % 2) * H : hour };
    });
    return new Week(lessons.sort((a, b) => a.id - b.id), halves ? m.days.length / 2 : m.days.length, halves ? 2 * H : H);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function check(c: Case): Promise<string | null> {
  const base = (c.before ?? ((m) => m))(school(c.mode ?? "Official"));
  let ruled: FetModel;
  if (c.edits) ruled = edited(base, ...c.edits(base));
  else {
    const rule = NEEDS.find((n) => n.id === c.need)?.answers.filter(isRule).find((r) => r.type === c.type);
    if (!rule) return "the need has no such answer";
    const type = typeIn(rule, base.mode)!;
    const { Weight, ...fill } = { ...c.fill?.(base) } as Values;
    const t = TYPES[type];
    ruled = edited(base, { op: "addConstraint", space: t.space, constraint: { type, weight: t.any_weight ? ((Weight as number) ?? rule.weight ?? 100) : 100, active: true, comments: "", values: { ...formValues(type, base), ...rule.start?.(base), ...fill } } });
  }
  let without = 0;
  let solved = 0;
  let still = !c.still;
  let why = "";
  for (let s = 1; s <= SEEDS; s++) {
    const [a, b] = await Promise.all([run(base, s), run(ruled, s)]);
    if (typeof a !== "string") without += c.bad(a);
    if (typeof b === "string") why = b;
    else {
      solved++;
      still ||= c.still!(b);
      const n = c.bad(b);
      if (n) return `broken ${n} times with the rule, seed ${s}`;
    }
  }
  if (!solved) return `no timetable with the rule (${why})`;
  if (!without) return "never broken without the rule either, so this proves nothing";
  if (!still) return "the rule is stricter than the need: something that should still be allowed was never seen";
  console.log(`ok   ${c.need}${c.mode ? " (mornings-afternoons)" : ""}${c.type ? ` ${c.type}` : ""}: 0 with the rule in ${solved}/${SEEDS} timetables, ${without} without`);
  return null;
}

const cases = CASES.filter((c) => !only.length || only.includes(c.need));
const failed: string[] = [];
let next = 0;
await Promise.all(Array.from({ length: 2 }, async () => {
  while (next < cases.length) {
    const c = cases[next++];
    const why = await check(c).catch((e: Error) => e.message);
    if (why) failed.push(`FAIL ${c.need}${c.mode ? " (mornings-afternoons)" : ""} ${c.type ?? ""}: ${why}`);
  }
}));
for (const f of failed) console.log(f);
const covered = new Set(cases.map((c) => c.need));
console.log(`${cases.length - failed.length} of ${cases.length} cases passed, for ${covered.size} needs`);
if (!only.length) console.log("needs without a case: " + NEEDS.filter((n) => !covered.has(n.id)).map((n) => n.id).join(", "));
process.exit(failed.length ? 1 : 0);

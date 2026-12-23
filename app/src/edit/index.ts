// Edits of a timetable's data. Each is made on a copy, which is kept only if the file it gives can be written and read again as FET
// reads it, so what is kept can always be exported and opened by FET; a refused edit says why and changes nothing.
// A port of the port's rattle/web_edit and rattle/web_remove, whose behaviour comes from Rules::addTeacher, Rules::modifyTeacher and
// the like in rules.cpp, and from the dialogs of src/interface.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { z } from "zod";
import type { Activity, Constraint, FetModel, FieldValue, Slot } from "../translator/model.js";
import { readFet } from "../translator/read.js";
import { TYPES } from "../translator/schema.js";
import { writeFet } from "../translator/write.js";
import { removeActivity, removeSubject, removeTag, removeTeacher, removeGroup, removeSubgroup, removeYear, updateConstraints } from "./remove.js";
import { addGroup, addSubgroup, addYear, INCORRECT_NAME, renameSet } from "./students.js";

import { BEHAVIOURS, MAX_ROOM_CAPACITY } from "./behaviours.js";
import { resize, type Resized } from "./dayhour-run.js";
import { divideYear, MAX_CATEGORIES, plan } from "./divide.js";
import { changeOrder } from "./order.js";
import { setAllWishes, setTeacherTimes, teacherTimesProblem } from "./unavailable.js";
import { changeInOptions, evaluate, givenProblem, give, keepIf, optionsProblem, setOptions, shareOut, withOptions, type Shared } from "./teacherchoice.js";
import { keepApart, keepApartProblem, oneShift, oneShiftProblem } from "./shifts.js";
import { planRedundant, planSpread, removeRedundant, spread } from "./spread.js";
import { lock, lockMany, move, unlockAll, unlockMany } from "./lock.js";
import { type PlanAsk, planAsk, planChange, SHOWN } from "./planning.js";
import { describeActivity, FILTER_HOW, FILTER_ON, filtered, filterProblem } from "./activityfilter.js";
import { FIELDS, importCsv, MAX_CSV, type ImportResult } from "./importcsv.js";
export { BEHAVIOURS, MAX_ROOM_CAPACITY };

const what = z.enum(["subject", "tag", "teacher", "students"]);
const activityData = z.object({
  teachers: z.array(z.string()),
  subject: z.string(),
  tags: z.array(z.string()),
  students: z.array(z.string()),
  duration: z.number().int().min(1).max(1000),
  active: z.boolean(),
  comments: z.string(),
  /** The app's own: the possible teachers, one of whom it chooses (teacherchoice.ts); empty for none. */
  options: z.array(z.string()).optional(),
});
/** The parts of a split activity, in order: each one's duration and whether it is active (AddActivityForm's tabs). */
const parts = z.array(z.object({ duration: z.number().int().min(1).max(1000), active: z.boolean() })).min(1).max(1000);
/** AddActivityForm's "min days between activities", its weight and "consecutive if same day". */
const split = z.object({
  parts,
  minDays: z.number().int().min(0),
  weight: z.number().min(0).max(100),
  consecutive: z.boolean(),
  /** Mornings-afternoons mode: min half days instead of min days (FET's halfCheckBox). */
  half: z.boolean().optional(),
  /** FET's SecondMinDaysDialog, answered Yes: the weight of a second constraint, min days minus one. */
  second: z.number().min(0).max(100).optional(),
});
const constraint = z.object({
  type: z.string(),
  weight: z.number().min(0).max(100),
  active: z.boolean(),
  comments: z.string(),
  values: z.record(z.string(), z.unknown()),
});

/** The hours at which a new shift starts (shifts.ts). */
const starts = z.array(z.number().int().min(0)).max(100);
const lesson = z.object({ id: z.number().int(), day: z.number().int().min(0), hour: z.number().int().min(0), room: z.string(), realRooms: z.array(z.string()) });
const which = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("days"), days: z.array(z.number().int().min(0)).min(1, "Please select at least one day!") }),
  z.object({ kind: z.literal("tag"), tag: z.string() }),
  z.object({ kind: z.literal("endOfDay") }),
  z.object({
    kind: z.literal("filter"),
    filter: z.object({
      all: z.boolean(),
      caseSensitive: z.boolean(),
      rows: z.array(z.object({ on: z.enum(FILTER_ON), how: z.enum(FILTER_HOW), text: z.string().max(1000) })).max(50),
      // Set by the server only (filter-safely.ts); whatever a client sends here is thrown away (app.ts pickFirst).
      picked: z.array(z.number().int()).max(1_000_000).optional(),
    }),
  }),
]);
const nameP = z.object({ name: z.string(), longName: z.string() });
const shown = z.enum(SHOWN);
const where = z.object({ students: z.string().optional(), subject: z.string().optional(), teacher: z.string().optional() });
const related = z.object({ teachers: z.boolean(), students: z.boolean(), subjects: z.boolean() });
/** Activity planning's actions (src/edit/planning.ts). */
const planAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("delete"), shown, where, related }),
  z.object({ action: z.literal("changeTeacher"), shown, where, teacher: z.string(), related }),
  z.object({ action: z.literal("swapTeachers"), shown, a: where, b: where, clearEmpty: z.boolean() }),
  z.object({ action: z.literal("swapStudents"), shown, a: where, b: where, clearEmpty: z.boolean() }),
  z.object({ action: z.literal("swapTeacher"), shown, teacher: z.string(), other: z.string(), related }),
  z.object({ action: z.literal("deleteAll") }),
]);

export const Edit = z.discriminatedUnion("op", [
  z.object({ op: z.literal("general"), institution: z.string(), comments: z.string() }),
  z.object({ op: z.literal("add"), what, name: z.string(), behavior: z.enum(BEHAVIOURS).optional() }),
  z.object({ op: z.literal("addGroup"), year: z.string(), name: z.string() }),
  z.object({ op: z.literal("addSubgroup"), year: z.string(), group: z.string(), name: z.string() }),
  z.object({ op: z.literal("rename"), what, name: z.string(), newName: z.string() }),
  z.object({ op: z.literal("remove"), what: z.enum(["subject", "tag", "teacher"]), name: z.string() }),
  z.object({ op: z.literal("removeStudents"), year: z.string(), group: z.string(), subgroup: z.string() }),
  z.object({ op: z.literal("addActivity"), activity: activityData, split: split.optional() }),
  z.object({ op: z.literal("changeActivity"), id: z.number().int(), activity: activityData, parts: parts.optional() }),
  z.object({ op: z.literal("removeActivity"), id: z.number().int() }),
  z.object({ op: z.literal("addConstraint"), space: z.boolean(), constraint }),
  // The app's own: one constraint for each of several teachers or students sets, the same in all else (FET adds them one by one).
  z.object({ op: z.literal("addConstraintForEach"), space: z.boolean(), constraint, field: z.string(), names: z.array(z.string()).min(1).max(5000) }),
  // The app's own: a teacher's unavailable times marked "must" or "would like", with reasons (unavailable.ts).
  z.object({
    op: z.literal("teacherTimes"),
    teacher: z.string(),
    must: z.array(z.object({ day: z.number().int(), hour: z.number().int(), reason: z.string() })).max(5000),
    wish: z.array(z.object({ day: z.number().int(), hour: z.number().int(), reason: z.string() })).max(5000),
    wishWeight: z.number(),
    wishActive: z.boolean(),
  }),
  // The app's own: several constraints for one need (shifts.ts).
  z.object({ op: z.literal("keepApart"), teachers: z.array(z.string()).max(5000), starts, wholeDay: z.boolean() }),
  z.object({ op: z.literal("oneShift"), teachers: z.array(z.string()).max(5000), starts, wholeDay: z.boolean() }),
  z.object({ op: z.literal("allWishes"), active: z.boolean() }),
  // The app's own: lessons with several possible teachers, and sharing them out (teacherchoice.ts). A preview with `plan` works out
  // who gets what; what is saved is `given`, so that it is what the person saw.
  z.object({ op: z.literal("teacherOptions"), ids: z.array(z.number().int()).min(1).max(100000), options: z.array(z.string()) }),
  z.object({
    op: z.literal("shareTeachers"),
    given: z.array(z.object({ id: z.number().int(), teacher: z.string().nullable() })).max(100000).optional(),
    plan: z.object({ again: z.boolean(), seed: z.number().int().min(0).max(1e9) }).optional(),
  }),
  z.object({ op: z.literal("changeConstraint"), space: z.boolean(), at: z.number().int().min(0), constraint }),
  z.object({ op: z.literal("removeConstraint"), space: z.boolean(), at: z.number().int().min(0) }),
  z.object({ op: z.literal("details"), what: z.enum(["subject", "tag", "teacher", "students", "room", "building"]), name: z.string(), longName: z.string(), code: z.string(), comments: z.string() }),
  z.object({ op: z.literal("tagPrintable"), name: z.string(), printable: z.boolean() }),
  z.object({ op: z.literal("teacherTarget"), name: z.string(), target: z.number().int().min(0) }),
  z.object({ op: z.literal("teacherSubjects"), name: z.string(), subjects: z.array(z.string()) }),
  z.object({ op: z.literal("studentsNumber"), name: z.string(), number: z.number().int().min(0) }),
  z.object({ op: z.literal("addBuilding"), name: z.string() }),
  z.object({ op: z.literal("renameBuilding"), name: z.string(), newName: z.string() }),
  z.object({ op: z.literal("removeBuilding"), name: z.string() }),
  z.object({ op: z.literal("addRoom"), name: z.string(), building: z.string(), capacity: z.number().int().min(1).max(MAX_ROOM_CAPACITY) }),
  z.object({ op: z.literal("changeRoom"), name: z.string(), newName: z.string(), building: z.string(), capacity: z.number().int().min(1).max(MAX_ROOM_CAPACITY) }),
  z.object({ op: z.literal("removeRoom"), name: z.string() }),
  z.object({ op: z.literal("roomVirtual"), name: z.string(), sets: z.array(z.array(z.string())) }),
  z.object({ op: z.literal("roomReal"), name: z.string() }),
  z.object({ op: z.literal("lock"), lesson, time: z.boolean(), space: z.boolean() }),
  z.object({ op: z.literal("unlockAll"), time: z.boolean(), space: z.boolean() }),
  z.object({ op: z.literal("lockMany"), lessons: z.array(lesson).max(100000), which, time: z.boolean(), space: z.boolean() }),
  z.object({ op: z.literal("unlockMany"), which, time: z.boolean(), space: z.boolean(), lessons: z.array(lesson).max(100000).optional() }),
  z.object({
    op: z.literal("spread"),
    consecutive: z.boolean(),
    weight: z.number(),
    two: z.boolean(),
    weight2: z.number(),
    three: z.boolean(),
    weight3: z.number(),
    isolated: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  }),
  z.object({ op: z.literal("removeRedundant") }),
  z.object({ op: z.literal("planning"), plan: planAction }),
  z.object({
    op: z.literal("initialOrder"),
    change: z.discriminatedUnion("action", [
      z.object({ action: z.literal("add"), ids: z.array(z.number().int()) }),
      z.object({ action: z.literal("change"), at: z.number().int(), ids: z.array(z.number().int()) }),
      z.object({ action: z.literal("remove"), at: z.number().int() }),
      z.object({ action: z.literal("move"), at: z.number().int(), up: z.boolean() }),
      z.object({ action: z.literal("active"), at: z.number().int(), active: z.boolean() }),
      z.object({ action: z.literal("comments"), at: z.number().int(), comments: z.string() }),
    ]),
  }),
  z.object({ op: z.literal("divideYear"), year: z.string(), categories: z.array(z.array(z.string()).max(30000)).max(MAX_CATEGORIES), separator: z.string(), permanent: z.boolean() }),
  z.object({
    op: z.literal("importCsv"),
    kind: z.enum(["activityTags", "rooms", "subjects", "teachers", "students", "activities", "teacherNotAvailable"]),
    /** The file's name, for the history. */
    file: z.string().max(255),
    text: z.string().max(MAX_CSV),
    separator: z.string().max(1),
    quote: z.string().max(1),
    head: z.boolean(),
    fields: z.partialRecord(z.enum(FIELDS), z.union([z.object({ column: z.number().int().min(0).max(10000) }), z.object({ value: z.string().max(1000) }), z.literal("skip")])),
  }),
  z.object({ op: z.literal("move"), id: z.number().int(), to: z.object({ day: z.number().int(), hour: z.number().int() }).nullable() }),
  z.object({ op: z.literal("timeNames"), days: z.array(nameP), hours: z.array(nameP), realDays: z.array(nameP).nullable(), realHours: z.array(nameP).nullable() }),
]);
export type Edit = z.infer<typeof Edit>;
type ActivityData = z.infer<typeof activityData>;

/** A refusal, with the original's message where it has one. */
class Refused extends Error {}
const refuse = (why: string | null) => {
  if (why) throw new Refused(why);
};

// ---- names: subjects, activity tags, teachers and students sets

function list(m: FetModel, w: z.infer<typeof what>): { name: string }[] {
  return w === "subject" ? m.subjects : w === "tag" ? m.activityTags : w === "teacher" ? m.teachers : m.studentsSets;
}

const exists = (m: FetModel, w: z.infer<typeof what>, name: string) => list(m, w).some((x) => x.name === name);
const entity = (name: string) => ({ name, longName: "", code: "", comments: "" });

/** Rules::addTeacher (rules.cpp 7720) and the others: refused if the name is used; added at the end. A students set added here is a
 * year. AddTeacherForm::addTeacher (addteacherform.cpp 150): in the mornings-afternoons mode a behaviour must be chosen; in the other
 * modes the dialog sets none. */
function add(m: FetModel, w: z.infer<typeof what>, name: string, behavior?: string) {
  if (w === "students") return refuse(addYear(m, name));
  if (!name) refuse(INCORRECT_NAME);
  if (w === "teacher" && m.mode === "Mornings_Afternoons" && !behavior) refuse("Please select an option for the mornings-afternoons behavior.");
  if (exists(m, w, name)) refuse("Could not insert item. Must be a duplicate");
  if (w === "subject") m.subjects.push(entity(name));
  else if (w === "tag") m.activityTags.push({ ...entity(name), printable: true });
  else m.teachers.push({ ...entity(name), behavior: m.mode === "Mornings_Afternoons" ? behavior! : "", target: 0, qualified: [] });
}

/** The kinds of constraint field that hold names of each list. */
const HOLDS: Record<string, string[]> = { subject: ["Subject"], tag: ["ActivityTag", "ActivityTags"], teacher: ["Teacher"], students: ["Students"] };

/** Rules::modifyTeacher (rules.cpp 7791), modifySubject (8541), modifyActivityTag (8789) and modifyStudentsSet (9853): the name in its
 * list, in the activities, in the fields of the constraints and, for a subject, in the teachers' qualified subjects. */
function rename(m: FetModel, w: z.infer<typeof what>, old: string, name: string) {
  if (!name) refuse(INCORRECT_NAME);
  if (!exists(m, w, old)) refuse("Invalid selected item");
  if (old === name) return;
  if (exists(m, w, name)) refuse("Could not modify item. New name must be a duplicate");
  const swap = (xs: string[]) => xs.map((x) => (x === old ? name : x));
  if (w === "subject") {
    for (const s of m.subjects) if (s.name === old) s.name = name;
    for (const t of m.teachers) t.qualified = swap(t.qualified);
    for (const a of m.activities) if (a.subject === old) a.subject = name;
  } else if (w === "tag") {
    for (const t of m.activityTags) if (t.name === old) t.name = name;
    for (const a of m.activities) a.tags = swap(a.tags);
  } else if (w === "teacher") {
    for (const t of m.teachers) if (t.name === old) t.name = name;
    for (const a of m.activities) a.teachers = swap(a.teachers);
    changeInOptions(m, old, name);
  } else {
    renameSet(m, old, name);
    for (const a of m.activities) a.students = swap(a.students);
  }
  for (const c of [...m.timeConstraints, ...m.spaceConstraints]) {
    for (const f of TYPES[c.type]?.fields ?? []) {
      if (!HOLDS[w].includes(f.kind)) continue;
      const v = c.values[f.name];
      if (v === old) c.values[f.name] = name;
      else if (Array.isArray(v)) c.values[f.name] = swap(v as string[]);
    }
  }
}

// ---- activities that aren't split

/** The largest id and one more, or 1 (AddActivityForm::addActivity, addactivityform.cpp 700). */
export function nextId(m: FetModel) {
  let largest = 0;
  for (const a of m.activities) if (a.id > largest) largest = a.id;
  return largest + 1;
}

function fill(a: Activity, d: ActivityData) {
  Object.assign(a, { teachers: [...d.teachers], subject: d.subject, tags: [...d.tags], students: [...d.students], duration: d.duration, totalDuration: d.duration, active: d.active, comments: d.comments });
  if (d.options) Object.assign(a, { comments: withOptions(d.comments, d.options), ...(d.options.length ? { teachers: keepIf(d.teachers, d.options) } : {}) });
}

/** ModifyActivityForm's help: "'Split' means 'Is split into ... activities per week'. This value cannot be changed." */
const SPLIT_FIXED = "The number of parts of an activity cannot be changed. Remove the activity and add it again, split as you need";

/** AddActivityForm::addActivity (addactivityform.cpp 605), split part: Rules::addSplitActivityFast (rules.cpp 11624) adds the parts
 * with ids from the largest id plus one, all with that first id as their group id, and then, if the min days are more than 0, a
 * constraint min days between activities, or min half days when "half" is ticked (mornings-afternoons mode only). Then, if the
 * min days are above 1 and the weight under 100%, FET asks whether to add a second constraint of min days minus one
 * (SecondMinDaysDialog): `second` is its weight when the answer is Yes. */
function addSplit(m: FetModel, d: ActivityData, s: z.infer<typeof split>) {
  const ma = m.mode === "Mornings_Afternoons";
  if (s.half && !ma) refuse("Min half days are only for the mornings and afternoons mode");
  // The spin box's limits (addactivityform.cpp 168, halfCheckBoxToggled): at most one day fewer than the week, in real days in
  // mornings-afternoons unless half days are chosen.
  const most = ma && !s.half ? Math.trunc(m.days.length / 2) - 1 : m.days.length - 1;
  if (s.second !== undefined && !(s.minDays > 1 && s.weight < 100)) refuse("FET offers a second constraint only for min days above 1 with a weight under 100%");
  if (s.minDays > Math.max(0, most)) refuse(`The min days between the parts can be at most ${Math.max(0, most)}`);
  const first = nextId(m);
  const total = s.parts.reduce((t, p) => t + p.duration, 0);
  const ids: number[] = [];
  s.parts.forEach((p, i) => {
    const a: Activity = { id: first + i, groupId: first, teachers: [], subject: "", tags: [], students: [], duration: 1, totalDuration: 1, number: null, active: true, comments: "" };
    fill(a, d);
    Object.assign(a, { duration: p.duration, totalDuration: total, active: p.active });
    m.activities.push(a);
    ids.push(a.id);
  });
  const type = s.half ? "MinHalfDaysBetweenActivities" : "MinDaysBetweenActivities";
  if (s.minDays > 0) {
    m.timeConstraints.push({ type, weight: s.weight, active: true, comments: "", values: { ConsecutiveIfSameDay: s.consecutive, ActivityIds: [...ids], MinDays: s.minDays } });
  }
  if (s.second !== undefined) {
    m.timeConstraints.push({ type, weight: s.second, active: true, comments: "", values: { ConsecutiveIfSameDay: s.consecutive, ActivityIds: [...ids], MinDays: s.minDays - 1 } });
  }
}

/** ModifyActivityForm::ok (modifyactivityform.cpp) with Rules::modifyActivity (rules.cpp 11888): the teachers, subject, tags and
 * students go to every part of the group, and each part, in the order of the list, gets its own duration and active; the total
 * duration is their sum. The number of parts can't change. Comments are the app's, of the activity chosen only. */
function changeSplit(m: FetModel, a: Activity, d: ActivityData, ps: z.infer<typeof parts> | undefined) {
  const group = m.activities.filter((x) => x.groupId === a.groupId);
  const given = ps ?? group.map((x) => ({ duration: x.duration, active: x.active }));
  if (given.length !== group.length) refuse(SPLIT_FIXED);
  const total = given.reduce((t, p) => t + p.duration, 0);
  group.forEach((x, i) => {
    const comments = x.comments;
    fill(x, d);
    Object.assign(x, { duration: given[i].duration, totalDuration: total, active: given[i].active, comments: x === a ? x.comments : d.options ? withOptions(comments, d.options) : comments });
  });
}

// ---- virtual rooms

const preferredRooms = (m: FetModel) => m.spaceConstraints.filter((c) => c.type === "ActivityPreferredRoom");

/** RoomsForm::makeEditVirtual (roomsform.cpp 537) and RoomMakeEditVirtualForm::ok (roommakeeditvirtualform.cpp 245): a room in some
 * virtual room's sets, or among the real rooms of an activity preferred room, can't be made virtual; a virtual room needs at least two
 * sets, none empty, of real rooms other than itself (the form offers only those, and each once in a set). */
function roomVirtual(m: FetModel, name: string, sets: string[][]) {
  const r = m.rooms.find((x) => x.name === name);
  if (!r) refuse("Invalid selected room");
  if (!r!.virtual) {
    const n = m.rooms.filter((v) => v !== r && v.virtual && v.sets.some((set) => set.includes(name))).length;
    if (n) refuse(`This real room is contained in ${n} other virtual rooms, so it cannot be made virtual (because a virtual room can only contain real rooms).`);
    if (preferredRooms(m).some((c) => ((c.values.RealRooms as string[] | undefined) ?? []).includes(name))) {
      refuse("This real room is used in at least a constraint of type activity preferred room, in the list of preferred real rooms. It cannot thus be made virtual directly. Firstly you need to edit/remove that/those constraints.");
    }
  }
  if (sets.length < 2) refuse("You must input at least two sets of real rooms, otherwise you wouldn't need this virtual room.");
  sets.forEach((set, i) => {
    if (!set.length) refuse(`The set of real rooms number ${i + 1} has no real rooms - incorrect, because each set must be nonvoid.`);
    for (const x of set) if (x === name || !m.rooms.some((y) => y.name === x && !y.virtual)) refuse("Invalid selected real room.");
    if (new Set(set).size !== set.length) refuse("Invalid selected real room.");
  });
  r!.virtual = true;
  r!.sets = sets.map((set) => [...set]);
}

/** RoomsForm::makeReal (roomsform.cpp 472): not while an activity preferred room names it with real rooms; its sets are erased. */
function roomReal(m: FetModel, name: string) {
  const r = m.rooms.find((x) => x.name === name);
  if (!r) refuse("Invalid selected room");
  if (!r!.virtual) refuse("The selected room is already real.");
  if (preferredRooms(m).some((c) => c.values.Room === name && ((c.values.RealRooms as string[] | undefined) ?? []).length > 0)) {
    refuse("This virtual room is used in at least a constraint of type activity preferred room, having specified a nonempty list of preferred real rooms. It cannot thus be made real directly. Firstly you need to edit/remove that/those constraints (converting this virtual room to a real one will be possible if you clear the preferred real rooms list for each such constraint).");
  }
  r!.virtual = false;
  r!.sets = [];
}

// ---- constraints

/** How Rules::addTimeConstraint (rules.cpp 12722) and addSpaceConstraint (13199) find that a constraint is there already: the fields
 * that operator== of its type compares (the set's names in any order), whether the weight and `active` count; `any`: a second one of
 * the type is refused whatever it holds. */
const DUPLICATES: Record<string, { any?: boolean; fields?: number[]; set?: number; weight?: boolean; active?: boolean }> = {
  ActivityPreferredStartingTime: { fields: [0, 1, 2], weight: true, active: true },
  ActivityPreferredDay: { fields: [0, 1], weight: true, active: true },
  MinDaysBetweenActivities: { fields: [0, 1, 2], weight: true },
  MinHalfDaysBetweenActivities: { fields: [0, 1, 2], weight: true },
  StudentsSetNotAvailableTimes: { fields: [0] },
  TeacherNotAvailableTimes: { fields: [0] },
  BreakTimes: { any: true },
  BasicCompulsoryTime: { any: true },
  ActivityPreferredRoom: { fields: [0, 1], set: 2, weight: true, active: true },
  BasicCompulsorySpace: { any: true },
};

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function isDuplicate(type: string, old: Constraint, c: Constraint): boolean {
  const rule = DUPLICATES[type];
  if (rule.any) return true;
  if ((rule.weight && old.weight !== c.weight) || (rule.active && old.active !== c.active)) return false;
  const fields = TYPES[type].fields;
  for (const f of rule.fields ?? []) if (!sameJson(old.values[fields[f].name], c.values[fields[f].name])) return false;
  if (rule.set !== undefined) {
    const a = new Set(old.values[fields[rule.set].name] as string[]);
    const b = new Set(c.values[fields[rule.set].name] as string[]);
    return a.size === b.size && [...a].every((x) => b.has(x));
  }
  return true;
}

const isInt = (v: unknown) => Number.isInteger(v);
const isSlot = (v: unknown) => typeof v === "object" && v !== null && isInt((v as any).day) && isInt((v as any).hour) && Object.keys(v).length === 2;
const SHAPES: Record<string, (v: unknown) => boolean> = {
  Int: isInt, ActivityId: isInt, Duration: isInt, Day: isInt, Hour: isInt, IntervalStart: isInt, IntervalEnd: isInt, RealIntervalStart: isInt, RealIntervalEnd: isInt,
  Bool: (v) => typeof v === "boolean",
  Teacher: (v) => typeof v === "string", Students: (v) => typeof v === "string", Subject: (v) => typeof v === "string",
  ActivityTag: (v) => typeof v === "string", Room: (v) => typeof v === "string", Building: (v) => typeof v === "string",
  ActivityTags: (v) => Array.isArray(v) && v.every((x) => typeof x === "string"),
  Rooms: (v) => Array.isArray(v) && v.every((x) => typeof x === "string"),
  RealRooms: (v) => Array.isArray(v) && v.every((x) => typeof x === "string"),
  ActivityIds: (v) => Array.isArray(v) && v.every(isInt),
  ActivityIdSet: (v) => Array.isArray(v) && v.every(isInt),
  Slot: isSlot,
  Slots: (v) => Array.isArray(v) && v.every(isSlot),
  SlotSets: (v) => Array.isArray(v) && v.every((s) => Array.isArray(s) && s.every(isSlot)),
};

/** The constraint as the model keeps it, with exactly its type's fields, each of the shape its kind has. */
/** AddOrModifyTimeConstraint and AddOrModifySpaceConstraint (addormodifytimeconstraint.cpp 18823, getSpinBoxTimesTable 28001): the
 * sets of times are numbers in one table, so a time is in one set at most, a set lists its times by day and then hour, and there must
 * be two sets or more, none empty. */
function slotSets(sets: Slot[][]) {
  if (sets.length <= 1) refuse("Please select at least two sets of time slots.");
  const seen = new Set<string>();
  sets.forEach((set, i) => {
    if (!set.length) refuse(`Set number ${i + 1} of selected time slots is empty - please correct this (the selected numbers must start from 1, and they must be continuous, without any gap between them).`);
    for (let k = 0; k < set.length; k++) {
      const key = `${set[k].day}:${set[k].hour}`;
      if (seen.has(key)) refuse("A time slot can be in one set only");
      seen.add(key);
      if (k && (set[k - 1].day > set[k].day || (set[k - 1].day === set[k].day && set[k - 1].hour >= set[k].hour))) refuse("The time slots of a set must be in order, by day and then hour");
    }
  });
}

/** FET's add a constraint (addormodifytimeconstraint.cpp / addormodifyspaceconstraint.cpp): refused if it is a duplicate. */
function addConstraint(m: FetModel, space: boolean, c: Constraint) {
  const list = space ? m.spaceConstraints : m.timeConstraints;
  if (DUPLICATES[c.type]) {
    for (const old of list) {
      if (old.type === c.type && isDuplicate(c.type, old, c)) {
        refuse(DUPLICATES[c.type].any ? "Constraint NOT added - there must be another constraint of this type. Please edit that one" : "Constraint NOT added - duplicate");
      }
    }
  }
  list.push(c);
}

function checked(space: boolean, c: z.infer<typeof constraint>): Constraint {
  const type = TYPES[c.type];
  if (!type || type.space !== space) refuse("Invalid type of constraint");
  const values: Record<string, FieldValue> = {};
  for (const f of type.fields) {
    const v = c.values[f.name];
    if (!SHAPES[f.kind]?.(v)) refuse(`Invalid value for ${f.name}`);
    if (f.kind === "SlotSets") slotSets(v as Slot[][]);
    values[f.name] = v as FieldValue;
  }
  if (Object.keys(c.values).some((k) => !type.fields.some((f) => f.name === k))) refuse("Invalid field of constraint");
  return { type: c.type, weight: c.weight, active: c.active, comments: c.comments, values };
}

// ---- rooms and buildings

/** Rules::modifyRoom (rules.cpp 12077): a real room's new name also in the virtual rooms' sets; every constraint field naming a room
 * (the original's list of cases covers every type with one). */
function changeRoom(m: FetModel, old: string, name: string, building: string, capacity: number) {
  const r = m.rooms.find((x) => x.name === old);
  if (!r) refuse("Invalid selected room");
  // ModifyRoomForm::ok (modifyroomform.cpp 77).
  if (!name) refuse(INCORRECT_NAME);
  if (old !== name && m.rooms.some((x) => x.name === name)) refuse("Name existing - please choose another");
  if (old !== name) {
    if (!r!.virtual) for (const v of m.rooms) if (v.virtual) v.sets = v.sets.map((set) => set.map((x) => (x === old ? name : x)));
    for (const c of m.spaceConstraints) {
      for (const f of TYPES[c.type]?.fields ?? []) {
        const v = c.values[f.name];
        if (f.kind === "Room" && v === old) c.values[f.name] = name;
        else if ((f.kind === "Rooms" || f.kind === "RealRooms") && Array.isArray(v)) c.values[f.name] = (v as string[]).map((x) => (x === old ? name : x));
      }
    }
  }
  Object.assign(r!, { name, building, capacity });
}

/** Rules::removeRoom (rules.cpp 12021): a real room goes from the virtual rooms' sets and from the real rooms of preferred-room
 * constraints; then the room, and the constraints that named it. */
function removeRoom(m: FetModel, name: string) {
  const r = m.rooms.find((x) => x.name === name);
  if (!r) refuse("Invalid selected room");
  if (!r!.virtual) for (const v of m.rooms) if (v.virtual) v.sets = v.sets.map((set) => set.filter((x) => x !== name));
  for (const c of m.spaceConstraints) if (c.type === "ActivityPreferredRoom") c.values.RealRooms = (c.values.RealRooms as string[]).filter((x) => x !== name);
  m.rooms = m.rooms.filter((x) => x !== r);
  updateConstraints(m);
}

/** Rules::modifyBuilding (rules.cpp 12398): in the rooms and in the one type of constraint that names a building. */
function renameBuilding(m: FetModel, old: string, name: string) {
  const b = m.buildings.find((x) => x.name === old);
  if (!b) refuse("Invalid selected building");
  // ModifyBuildingForm::ok (modifybuildingform.cpp 52).
  if (!name) refuse(INCORRECT_NAME);
  if (old !== name && m.buildings.some((x) => x.name === name)) refuse("Name existing - please choose another");
  for (const r of m.rooms) if (r.building === old) r.building = name;
  for (const c of m.spaceConstraints) if (c.type === "BuildingMinActivitiesInEachAvailableTimeSlot" && c.values.Building === old) c.values.Building = name;
  b!.name = name;
}

/** DaysForm::ok (daysform.cpp 327) and then HoursForm::ok (hoursform.cpp 309): names must be given and differ, days from days and
 * hours from hours (and the real ones, in the mornings-afternoons mode). A new number of days or hours repairs or removes the
 * constraints that no longer fit, as the original does (dayhour-run.ts); in the mornings-afternoons mode, its real days and hours too. */
function timeNames(m: FetModel, e: Extract<Edit, { op: "timeNames" }>): Resized {
  // In the mornings-afternoons mode the real days are half the days and the real hours twice the hours (DaysForm::numberOfRealDaysChanged,
  // HoursForm::numberOfRealHoursChanged), and they are named apart; in the other modes there are none.
  if (m.mode === "Mornings_Afternoons") {
    if (e.realDays?.length !== Math.trunc(e.days.length / 2) || e.realHours?.length !== 2 * e.hours.length) refuse("There must be half as many real days as days, and twice as many real hours as hours");
  } else if (e.realDays || e.realHours) refuse("Only the mornings-afternoons mode has real days and real hours");
  // DaysForm::removeDay and HoursForm::removeHour keep at least one; the spin boxes stop at MAX_DAYS_PER_WEEK and MAX_HOURS_PER_DAY.
  if (e.days.length < 1) refuse("The number of days must be at least 1");
  if (e.hours.length < 1) refuse("The number of hours must be at least 1");
  if (e.days.length > 1000) refuse("Maximum number of days reached");
  if (e.hours.length > 1440) refuse("Maximum number of hours reached");
  const check = (list: { name: string }[], what: string) => {
    const seen = new Map<string, number>();
    list.forEach((x, i) => {
      if (!x.name) refuse(`Empty names not allowed (the ${what} number ${i + 1} has an empty name).`);
      if (seen.has(x.name)) refuse(`Duplicate names not allowed (the ${what} number ${i + 1} has the same name as the ${what} number ${seen.get(x.name)! + 1}).`);
      seen.set(x.name, i);
    });
  };
  const out = { modified: 0, removedTime: 0, removedSpace: 0 };
  const add = (x: Resized) => {
    out.modified += x.modified;
    out.removedTime += x.removedTime;
    out.removedSpace += x.removedSpace;
  };
  check(e.days, "day");
  if (e.realDays) check(e.realDays, "real day");
  if (e.days.length !== m.days.length) add(resize(m, "days", e.days.length));
  Object.assign(m, { days: e.days, realDays: e.realDays });
  check(e.hours, "hour");
  if (e.realHours) check(e.realHours, "real hour");
  if (e.hours.length !== m.hours.length) add(resize(m, "hours", e.hours.length));
  Object.assign(m, { hours: e.hours, realHours: e.realHours });
  return out;
}

// ---- applying an edit

function change(m: FetModel, e: Edit) {
  switch (e.op) {
    case "general":
      m.institution = e.institution;
      m.comments = e.comments;
      return;
    case "add":
      return add(m, e.what, e.name, e.behavior);
    case "addGroup":
      return refuse(addGroup(m, e.year, e.name));
    case "addSubgroup":
      return refuse(addSubgroup(m, e.year, e.group, e.name));
    case "rename":
      return rename(m, e.what, e.name, e.newName);
    case "remove":
      if (!exists(m, e.what, e.name)) refuse("Invalid selected item");
      if (e.what === "subject") removeSubject(m, e.name);
      else if (e.what === "tag") removeTag(m, e.name);
      else removeTeacher(m, e.name);
      return;
    case "removeStudents":
      if (!e.group) return refuse(removeYear(m, e.year));
      if (!e.subgroup) return refuse(removeGroup(m, e.year, e.group));
      return refuse(removeSubgroup(m, e.year, e.group, e.subgroup));
    case "addActivity":
      refuse(optionsProblem(m, e.activity.options ?? []));
      if (e.split && e.split.parts.length > 1) return addSplit(m, e.activity, e.split);
      {
        // Rules::addSimpleActivityFast (rules.cpp 11575): a new id and group id 0, at the end. Whether its names exist is left to the
        // reader's check, whose message is the original's.
        const a: Activity = { id: nextId(m), groupId: 0, teachers: [], subject: "", tags: [], students: [], duration: 1, totalDuration: 1, number: null, active: true, comments: "" };
        fill(a, e.activity);
        if (e.split) Object.assign(a, { duration: e.split.parts[0].duration, totalDuration: e.split.parts[0].duration, active: e.split.parts[0].active });
        m.activities.push(a);
      }
      return;
    case "changeActivity": {
      const a = m.activities.find((x) => x.id === e.id);
      if (!a) refuse("Invalid selected activity");
      refuse(optionsProblem(m, e.activity.options ?? []));
      if (a!.groupId === 0) {
        if (e.parts && e.parts.length !== 1) refuse(SPLIT_FIXED);
        fill(a!, e.activity);
        if (e.parts) Object.assign(a!, { duration: e.parts[0].duration, totalDuration: e.parts[0].duration, active: e.parts[0].active });
        return;
      }
      return changeSplit(m, a!, e.activity, e.parts);
    }
    case "removeActivity":
      if (!m.activities.some((a) => a.id === e.id)) refuse("Invalid selected activity");
      return removeActivity(m, e.id);
    case "addConstraint":
      return addConstraint(m, e.space, checked(e.space, e.constraint));
    case "teacherTimes": {
      const t = { must: e.must, wish: e.wish, wishWeight: e.wishWeight, wishActive: e.wishActive };
      const problem = teacherTimesProblem(m, e.teacher, t);
      if (problem) refuse(problem);
      return setTeacherTimes(m, e.teacher, t);
    }
    case "keepApart": {
      const problem = keepApartProblem(m, e.teachers, e);
      if (problem) refuse(problem);
      return keepApart(m, e.teachers, e);
    }
    case "oneShift": {
      const problem = oneShiftProblem(m, e.teachers, e);
      if (problem) refuse(problem);
      return oneShift(m, e.teachers, e);
    }
    case "allWishes":
      if (!setAllWishes(m, e.active)) refuse(e.active ? "Every wish is already on" : "There are no wishes on to turn off");
      return;
    case "teacherOptions":
      return refuse(setOptions(m, e.ids, e.options));
    case "shareTeachers": {
      if (!e.given?.length) refuse("There is nothing to share out");
      refuse(givenProblem(m, e.given!));
      m.activities = give(m, e.given!).activities;
      return;
    }
    case "addConstraintForEach": {
      // As if each were added in turn in FET's dialog, in the order given: all are added, or none if one is refused.
      const type = TYPES[e.constraint.type];
      const f = type?.fields.find((x) => x.name === e.field);
      if (!f || (f.kind !== "Teacher" && f.kind !== "Students")) refuse("Invalid field for several teachers or students sets");
      const known = new Set(f!.kind === "Teacher" ? m.teachers.map((t) => t.name) : m.studentsSets.map((x) => x.name));
      if (new Set(e.names).size !== e.names.length) refuse("A name is given twice");
      for (const name of e.names) {
        if (!known.has(name)) refuse(f!.kind === "Teacher" ? `Invalid teacher ${name}` : `Invalid students set ${name}`);
        try {
          addConstraint(m, e.space, checked(e.space, { ...e.constraint, values: { ...e.constraint.values, [e.field]: name } }));
        } catch (err) {
          if (err instanceof Refused) refuse(`${name}: ${err.message}`);
          throw err;
        }
      }
      return;
    }
    case "changeConstraint": {
      const list = e.space ? m.spaceConstraints : m.timeConstraints;
      if (e.at >= list.length || list[e.at].type !== e.constraint.type) refuse("Invalid selected constraint");
      list[e.at] = checked(e.space, e.constraint);
      return;
    }
    case "details": {
      const lists: Record<string, { name: string; longName: string; code: string; comments: string }[]> = {
        subject: m.subjects, tag: m.activityTags, teacher: m.teachers, students: m.studentsSets, room: m.rooms, building: m.buildings,
      };
      const x = lists[e.what].find((y) => y.name === e.name);
      if (!x) refuse("Invalid selected item");
      Object.assign(x!, { longName: e.longName, code: e.code, comments: e.comments });
      return;
    }
    case "tagPrintable": {
      const t = m.activityTags.find((x) => x.name === e.name);
      if (!t) refuse("Invalid selected activity tag");
      t!.printable = e.printable;
      return;
    }
    case "teacherTarget": {
      // TeachersForm::targetNumberOfHours (teachersform.cpp 336): from 0 to the number of days times hours.
      const t = m.teachers.find((x) => x.name === e.name);
      if (!t) refuse("Invalid selected teacher");
      if (e.target > m.days.length * m.hours.length) refuse("Invalid target number of hours");
      t!.target = e.target;
      return;
    }
    case "teacherSubjects": {
      // TeacherSubjectsQualificationsForm::ok (teachersubjectsqualificationsform.cpp 89): the chosen subjects, in their order.
      const t = m.teachers.find((x) => x.name === e.name);
      if (!t) refuse("Invalid selected teacher");
      if (new Set(e.subjects).size !== e.subjects.length || e.subjects.some((s) => !m.subjects.some((x) => x.name === s))) refuse("Invalid subjects");
      t!.qualified = [...e.subjects];
      return;
    }
    case "studentsNumber": {
      const x = m.studentsSets.find((y) => y.name === e.name);
      if (!x) refuse("Invalid selected students set");
      x!.number = e.number;
      return;
    }
    case "addBuilding":
      // AddBuildingForm::addBuilding (addbuildingform.cpp 41), Rules::addBuilding.
      if (!e.name) refuse(INCORRECT_NAME);
      if (m.buildings.some((x) => x.name === e.name)) refuse("Could not insert item. Must be a duplicate");
      m.buildings.push(entity(e.name));
      return;
    case "renameBuilding":
      return renameBuilding(m, e.name, e.newName);
    case "removeBuilding":
      // Rules::removeBuilding (rules.cpp 12370): its rooms keep no building; then the constraints that named it.
      if (!m.buildings.some((x) => x.name === e.name)) refuse("Invalid selected building");
      for (const r of m.rooms) if (r.building === e.name) r.building = "";
      m.buildings = m.buildings.filter((x) => x.name !== e.name);
      updateConstraints(m);
      return;
    case "addRoom":
      // AddRoomForm::addRoom (addroomform.cpp 56), Rules::addRoom: a real room.
      if (!e.name) refuse(INCORRECT_NAME);
      if (e.building && !m.buildings.some((x) => x.name === e.building)) refuse("Incorrect building");
      if (m.rooms.some((x) => x.name === e.name)) refuse("Could not insert item. Must be a duplicate");
      m.rooms.push({ ...entity(e.name), building: e.building, capacity: e.capacity, virtual: false, sets: [] });
      return;
    case "changeRoom":
      if (e.building && !m.buildings.some((x) => x.name === e.building)) refuse("Incorrect building");
      return changeRoom(m, e.name, e.newName, e.building, e.capacity);
    case "roomVirtual":
      return roomVirtual(m, e.name, e.sets);
    case "roomReal":
      return roomReal(m, e.name);
    case "removeRoom":
      return removeRoom(m, e.name);
    case "timeNames":
      return timeNames(m, e);
    case "lock":
      if (!m.activities.some((a) => a.id === e.lesson.id)) refuse("Invalid selected activity");
      if (!e.lesson.room) e.lesson.realRooms = [];
      return refuse(lock(m, e.lesson, e.time, e.space));
    case "move":
      return refuse(move(m, e.id, e.to));
    case "unlockAll":
      return refuse(unlockAll(m, e.time, e.space));
    case "divideYear":
      return refuse(divideYear(m, e));
    case "spread":
      return refuse(spread(m, e));
    case "removeRedundant":
      return refuse(removeRedundant(m));
    case "initialOrder":
      return refuse(changeOrder(m, e.change));
    case "lockMany":
      if (e.which.kind === "filter") refuse(filterProblem(e.which.filter));
      if (e.which.kind === "tag" && !m.activityTags.some((t) => e.which.kind === "tag" && t.name === e.which.tag)) refuse("Invalid activity tag");
      return refuse(lockMany(m, e.lessons.map((l) => (l.room ? l : { ...l, realRooms: [] })), e.which, e.time, e.space));
    case "unlockMany":
      if (e.which.kind === "filter") refuse(filterProblem(e.which.filter));
      if (e.which.kind === "tag" && !m.activityTags.some((t) => e.which.kind === "tag" && t.name === e.which.tag)) refuse("Invalid activity tag");
      return refuse(unlockMany(m, e.which, e.time, e.space, e.lessons ?? []));
    case "planning": {
      const r = planChange(m, e.plan);
      if (typeof r === "string") return refuse(r);
      return;
    }
    case "importCsv": {
      const r = importCsv(m, e);
      if (typeof r === "string") return refuse(r);
      // FET keeps no undo point when nothing was added.
      if (Object.values(r.added).every((n) => n === 0)) refuse(["Nothing was imported.", ...r.notes].join("\n"));
      return;
    }
    case "removeConstraint": {
      const list = e.space ? m.spaceConstraints : m.timeConstraints;
      if (e.at >= list.length) refuse("Invalid selected constraint");
      list.splice(e.at, 1);
      return;
    }
  }
}

export type Applied = { ok: true; model: FetModel } | { ok: false; refusal: string };

/** The edit, if the data it gives can be written and opened again; otherwise why not. The model given is not changed. The model kept
 * is the one read back, so that what is stored is what FET would open. */
export function applyEdit(model: FetModel, edit: Edit): Applied {
  const copy = structuredClone(model);
  try {
    change(copy, edit);
  } catch (e) {
    if (e instanceof Refused) return { ok: false, refusal: e.message };
    throw e;
  }
  const back = readFet(writeFet(copy));
  if (!back.ok) return { ok: false, refusal: [...back.messages.map((m) => m.text), back.error].filter(Boolean).join("\n") };
  return { ok: true, model: back.model };
}

/** What a removal would take with it besides what it names, so the app can ask first as the original does. Null for an edit that
 * isn't a removal or can't be made. */
export function preview(model: FetModel, edit: Edit): { activities: number; timeConstraints: number; spaceConstraints: number; modified?: number; divide?: object; spread?: object; redundant?: number[]; imported?: ImportResult | { refused: string }; picked?: object; planning?: PlanAsk; shared?: Shared | { refused: string } } | null {
  if ((edit.op === "lockMany" || edit.op === "unlockMany") && edit.which.kind === "filter") {
    // The list FET's dialog shows, with its numbers: "No: active / all" and "Dur: active / all".
    const problem = filterProblem(edit.which.filter);
    if (problem) return { activities: 0, timeConstraints: 0, spaceConstraints: 0, picked: { refused: problem } };
    const at = new Set(edit.op === "lockMany" ? edit.lessons.filter((l) => l.day < model.days.length && l.hour < model.hours.length).map((l) => l.id) : []);
    const among = edit.op === "lockMany" ? model.activities.filter((a) => a.active && at.has(a.id)) : model.activities;
    const ids = new Set(filtered(model, edit.which.filter, among));
    const acts = among.filter((a) => ids.has(a.id));
    const active = acts.filter((a) => a.active);
    const sum = (l: typeof acts) => l.reduce((n, a) => n + a.duration, 0);
    const copy = structuredClone(model);
    try {
      change(copy, edit);
    } catch {
      /* nothing to lock or unlock: the counts say so */
    }
    return {
      activities: 0,
      timeConstraints: Math.abs(copy.timeConstraints.length - model.timeConstraints.length),
      spaceConstraints: Math.abs(copy.spaceConstraints.length - model.spaceConstraints.length),
      picked: { number: [active.length, acts.length], duration: [sum(active), sum(acts)], list: acts.slice(0, 500).map((a) => ({ id: a.id, text: describeActivity(a), active: a.active })) },
    };
  }
  if (edit.op === "shareTeachers") {
    const why = edit.given ? givenProblem(model, edit.given) : null;
    const shared = why ? { refused: why } : edit.given ? evaluate(model, edit.given) : shareOut(model, { again: edit.plan?.again ?? false, seed: edit.plan?.seed ?? 0, maxMs: 1000 });
    return { activities: 0, timeConstraints: 0, spaceConstraints: 0, shared };
  }
  if (edit.op === "planning") {
    // What FET would ask, and, with the answers given, how many activities and constraints go.
    const copy = structuredClone(model);
    planChange(copy, edit.plan);
    const gone = (x: unknown[], y: unknown[]) => x.length - y.length;
    return {
      activities: gone(model.activities, copy.activities),
      timeConstraints: gone(model.timeConstraints, copy.timeConstraints),
      spaceConstraints: gone(model.spaceConstraints, copy.spaceConstraints),
      planning: planAsk(model, edit.plan),
    };
  }
  if (edit.op === "importCsv") {
    // What FET shows before adding (its warnings) and after (its notes), from a run on a copy.
    const r = importCsv(structuredClone(model), edit);
    return { activities: 0, timeConstraints: 0, spaceConstraints: 0, imported: typeof r === "string" ? { refused: r } : r };
  }
  if (edit.op === "spread") {
    const p = planSpread(model, edit);
    return { activities: 0, timeConstraints: 0, spaceConstraints: 0, spread: p.ok ? { ...p, removed: p.removed } : p };
  }
  if (edit.op === "removeRedundant") return { activities: 0, timeConstraints: 0, spaceConstraints: 0, redundant: planRedundant(model) };
  if (edit.op === "divideYear") {
    const p = plan(model, edit);
    const copy = structuredClone(model);
    if (p.ok) divideYear(copy, edit);
    const counts = { activities: model.activities.length - copy.activities.length, timeConstraints: model.timeConstraints.length - copy.timeConstraints.length, spaceConstraints: model.spaceConstraints.length - copy.spaceConstraints.length };
    return { ...counts, divide: p.ok ? { ...p, subgroupCount: p.subgroups.length, subgroups: p.subgroups.slice(0, 200) } : p };
  }
  if (edit.op === "timeNames") {
    // The question of DaysForm::ok: "%1 constraints will be removed. %2 constraints will be modified."
    try {
      const x = timeNames(structuredClone(model), edit);
      return x.modified || x.removedTime || x.removedSpace ? { activities: 0, timeConstraints: x.removedTime, spaceConstraints: x.removedSpace, modified: x.modified } : null;
    } catch {
      return null;
    }
  }
  if (!["remove", "removeStudents", "removeActivity", "removeRoom", "removeBuilding", "unlockAll", "unlockMany"].includes(edit.op)) return null;
  const copy = structuredClone(model);
  try {
    change(copy, edit);
  } catch {
    return null;
  }
  const activities = model.activities.length - copy.activities.length - (edit.op === "removeActivity" ? 1 : 0);
  return { activities: Math.max(0, activities), timeConstraints: model.timeConstraints.length - copy.timeConstraints.length, spaceConstraints: model.spaceConstraints.length - copy.spaceConstraints.length };
}

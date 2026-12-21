// Edits of a timetable's data. Each is made on a copy, which is kept only if the file it gives can be written and read again as FET
// reads it, so what is kept can always be exported and opened by FET; a refused edit says why and changes nothing.
// A port of the port's rattle/web_edit and rattle/web_remove, whose behaviour comes from Rules::addTeacher, Rules::modifyTeacher and
// the like in rules.cpp, and from the dialogs of src/interface.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { z } from "zod";
import type { Activity, Constraint, FetModel, FieldValue } from "../translator/model.js";
import { readFet } from "../translator/read.js";
import { TYPES } from "../translator/schema.js";
import { writeFet } from "../translator/write.js";
import { removeActivity, removeSubject, removeTag, removeTeacher, removeGroup, removeSubgroup, removeYear } from "./remove.js";
import { addGroup, addSubgroup, addYear, INCORRECT_NAME, renameSet } from "./students.js";

/** The names that the file gives the mornings-afternoons behaviours (Teacher::getXmlDescription, teacher.cpp 77). */
export const BEHAVIOURS = ["Unrestricted", "Exclusive", "One day exception", "Two days exception", "Three days exception", "Four days exception", "Five days exception"] as const;

const what = z.enum(["subject", "tag", "teacher", "students"]);
const activityData = z.object({
  teachers: z.array(z.string()),
  subject: z.string(),
  tags: z.array(z.string()),
  students: z.array(z.string()),
  duration: z.number().int().min(1).max(1000),
  active: z.boolean(),
  comments: z.string(),
});
const constraint = z.object({
  type: z.string(),
  weight: z.number().min(0).max(100),
  active: z.boolean(),
  comments: z.string(),
  values: z.record(z.string(), z.unknown()),
});

export const Edit = z.discriminatedUnion("op", [
  z.object({ op: z.literal("general"), institution: z.string(), comments: z.string() }),
  z.object({ op: z.literal("add"), what, name: z.string(), behavior: z.enum(BEHAVIOURS).optional() }),
  z.object({ op: z.literal("addGroup"), year: z.string(), name: z.string() }),
  z.object({ op: z.literal("addSubgroup"), year: z.string(), group: z.string(), name: z.string() }),
  z.object({ op: z.literal("rename"), what, name: z.string(), newName: z.string() }),
  z.object({ op: z.literal("remove"), what: z.enum(["subject", "tag", "teacher"]), name: z.string() }),
  z.object({ op: z.literal("removeStudents"), year: z.string(), group: z.string(), subgroup: z.string() }),
  z.object({ op: z.literal("addActivity"), activity: activityData }),
  z.object({ op: z.literal("changeActivity"), id: z.number().int(), activity: activityData }),
  z.object({ op: z.literal("removeActivity"), id: z.number().int() }),
  z.object({ op: z.literal("addConstraint"), space: z.boolean(), constraint }),
  z.object({ op: z.literal("changeConstraint"), space: z.boolean(), at: z.number().int().min(0), constraint }),
  z.object({ op: z.literal("removeConstraint"), space: z.boolean(), at: z.number().int().min(0) }),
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
}

// ---- constraints

/** How Rules::addTimeConstraint (rules.cpp 12722) and addSpaceConstraint (13199) find that a constraint is there already: the fields
 * that operator== of its type compares (the set's names in any order), whether the weight and `active` count; `any`: a second one of
 * the type is refused whatever it holds. */
const DUPLICATES: Record<string, { any?: boolean; fields?: number[]; set?: number; weight?: boolean; active?: boolean }> = {
  ActivityPreferredStartingTime: { fields: [0, 1, 2], weight: true, active: true },
  ActivityPreferredDay: { fields: [0, 1], weight: true, active: true },
  MinDaysBetweenActivities: { fields: [1, 2], weight: true },
  MinHalfDaysBetweenActivities: { fields: [1, 2], weight: true },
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
function checked(space: boolean, c: z.infer<typeof constraint>): Constraint {
  const type = TYPES[c.type];
  if (!type || type.space !== space) refuse("Invalid type of constraint");
  const values: Record<string, FieldValue> = {};
  for (const f of type.fields) {
    const v = c.values[f.name];
    if (!SHAPES[f.kind]?.(v)) refuse(`Invalid value for ${f.name}`);
    values[f.name] = v as FieldValue;
  }
  if (Object.keys(c.values).some((k) => !type.fields.some((f) => f.name === k))) refuse("Invalid field of constraint");
  return { type: c.type, weight: c.weight, active: c.active, comments: c.comments, values };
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
    case "addActivity": {
      // Rules::addSimpleActivityFast (rules.cpp 11575): a new id and group id 0, at the end. Whether its names exist is left to the
      // reader's check, whose message is the original's.
      const a: Activity = { id: nextId(m), groupId: 0, teachers: [], subject: "", tags: [], students: [], duration: 1, totalDuration: 1, number: null, active: true, comments: "" };
      fill(a, e.activity);
      m.activities.push(a);
      return;
    }
    case "changeActivity": {
      const a = m.activities.find((x) => x.id === e.id);
      if (!a) refuse("Invalid selected activity");
      if (a!.groupId !== 0) refuse("Changing a split activity is not supported yet");
      fill(a!, e.activity);
      return;
    }
    case "removeActivity":
      if (!m.activities.some((a) => a.id === e.id)) refuse("Invalid selected activity");
      return removeActivity(m, e.id);
    case "addConstraint": {
      const c = checked(e.space, e.constraint);
      const list = e.space ? m.spaceConstraints : m.timeConstraints;
      if (DUPLICATES[c.type]) {
        for (const old of list) {
          if (old.type === c.type && isDuplicate(c.type, old, c)) {
            refuse(DUPLICATES[c.type].any ? "Constraint NOT added - there must be another constraint of this type. Please edit that one" : "Constraint NOT added - duplicate");
          }
        }
      }
      list.push(c);
      return;
    }
    case "changeConstraint": {
      const list = e.space ? m.spaceConstraints : m.timeConstraints;
      if (e.at >= list.length || list[e.at].type !== e.constraint.type) refuse("Invalid selected constraint");
      list[e.at] = checked(e.space, e.constraint);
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
export function preview(model: FetModel, edit: Edit): { activities: number; timeConstraints: number; spaceConstraints: number } | null {
  if (edit.op !== "remove" && edit.op !== "removeStudents" && edit.op !== "removeActivity") return null;
  const copy = structuredClone(model);
  try {
    change(copy, edit);
  } catch {
    return null;
  }
  const activities = model.activities.length - copy.activities.length - (edit.op === "removeActivity" ? 1 : 0);
  return { activities: Math.max(0, activities), timeConstraints: model.timeConstraints.length - copy.timeConstraints.length, spaceConstraints: model.spaceConstraints.length - copy.spaceConstraints.length };
}

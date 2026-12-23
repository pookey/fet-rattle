// Two needs that take several of FET's constraints each, written in one go. Both are from FET's forum: "Help setting constraints
// for married teachers" (topic 6853) and "Part time teaching couple" (6858).
//  - keepApart: of some teachers, only one may teach in each shift. FET's constraint for it is "activities max activity tags from
//    a set in selected time slots", which Liviu Lalescu added for the first of those threads: each teacher's activities get an
//    activity tag of their own, and in each shift of each day at most one of the tags may be used. Someone who does this by hand
//    adds the tags and ten or more constraints; in the second thread one of them had the wrong number, and it took FET's
//    author to find it.
//  - oneShift: a teacher works in at most one shift a day: "teacher pair of mutually exclusive sets of time slots", one for each
//    pair of shifts of each day.
// A day's shifts are given by the hours at which a new one starts. In the mornings-afternoons mode a FET day is half a real day,
// so there each half day is a shift by itself, or both halves together when the whole day is meant.
// The app's constraints are told apart by the first line of their comments, so doing it again for the same teachers replaces what
// was written before. That is how lessons added later get their tag.
// Left out: students sets, and undoing it (the constraints can be removed like others; the tags do nothing by themselves).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Constraint, FetModel, Slot } from "../translator/model.js";

export const APART_MARK = "Only one of these teachers in this shift:";
export const ONE_SHIFT_MARK = "One shift a day (from the app):";
export const MAX_APART = 20;

export interface Shifts {
  /** The hours at which a new shift starts, after the first; none: the whole day is one shift. */
  starts: number[];
  /** Mornings-afternoons mode: the two halves of a real day are one shift. */
  wholeDay: boolean;
}

const halves = (m: FetModel) => m.mode === "Mornings_Afternoons";
/** An activity tag's name can't be empty or taken; this one says whose it is. */
export const apartTag = (teacher: string) => `Only one at a time: ${teacher}`;

/** Each day's shifts, as sets of times: one list for each real day. */
export function shiftsOf(m: FetModel, s: Shifts): Slot[][][] {
  const hours = m.hours.length;
  if (halves(m)) {
    const half = (day: number): Slot[] => (day < m.days.length ? m.hours.map((_, hour) => ({ day, hour })) : []);
    return Array.from({ length: Math.ceil(m.days.length / 2) }, (_, d) => (s.wholeDay ? [[...half(2 * d), ...half(2 * d + 1)]] : [half(2 * d), half(2 * d + 1)]).filter((x) => x.length));
  }
  const cuts = [0, ...s.starts, hours];
  return m.days.map((_, day) => cuts.slice(1).map((to, i) => Array.from({ length: to - cuts[i] }, (_, h) => ({ day, hour: cuts[i] + h }))));
}

/** Why these shifts can't be used, or null. */
export function shiftsProblem(m: FetModel, s: Shifts): string | null {
  if (halves(m)) return s.starts.length ? "In the mornings-afternoons mode each half day is a shift" : null;
  if (s.wholeDay) return "Only the mornings-afternoons mode has half days to join";
  for (let i = 0; i < s.starts.length; i++) if (s.starts[i] <= (s.starts[i - 1] ?? 0) || s.starts[i] >= m.hours.length) return "A shift must start later than the one before it, and before the end of the day";
  return null;
}

function namesProblem(m: FetModel, names: string[]): string | null {
  if (new Set(names).size !== names.length) return "A name is given twice";
  const unknown = names.find((x) => !m.teachers.some((t) => t.name === x));
  return unknown === undefined ? null : `Invalid teacher ${unknown}`;
}

export function keepApartProblem(m: FetModel, teachers: string[], s: Shifts): string | null {
  if (teachers.length < 2) return "Choose at least two teachers";
  if (teachers.length > MAX_APART) return `Choose at most ${MAX_APART} teachers`;
  const names = namesProblem(m, teachers) ?? shiftsProblem(m, s);
  if (names) return names;
  const chosen = new Set(teachers);
  for (const a of m.activities) {
    const both = a.teachers.filter((t) => chosen.has(t));
    if (both.length > 1) return `${both.join(" and ")} teach activity ${a.id} (${a.subject}) together, so they can't be kept apart`;
  }
  const idle = teachers.find((t) => !m.activities.some((a) => a.teachers.includes(t)));
  if (idle !== undefined) return `${idle} has no activities yet. Add their lessons first`;
  // FET counts a change of tag between two activities only if they share no tag (generate.cpp, "teachers max activity tag
  // changes per day"), so a tag on all of a teacher's activities would switch such a constraint off.
  if (m.timeConstraints.some((c) => c.active && c.type.includes("ActivityTagChanges"))) return "This timetable has a constraint on activity tag changes, which the tags needed here would switch off. Remove or turn off that one first";
  return null;
}

const markOf = (teachers: string[]) => `${APART_MARK} ${[...teachers].sort().join(", ")}`;
const firstLine = (c: Constraint) => c.comments.split("\n")[0];

/** Gives the teachers' activities their tags and adds the constraints, one for each shift; replaces those from before. */
export function keepApart(m: FetModel, teachers: string[], s: Shifts) {
  const chosen = new Set(teachers);
  const mark = markOf(teachers);
  const ids: number[] = [];
  for (const t of teachers) {
    const name = apartTag(t);
    // Not printed on timetables: it means nothing to those who read them.
    if (!m.activityTags.some((x) => x.name === name)) m.activityTags.push({ name, longName: "", code: "", comments: "", printable: false });
  }
  for (const a of m.activities) {
    const t = a.teachers.find((x) => chosen.has(x));
    if (t === undefined) continue;
    ids.push(a.id);
    if (!a.tags.includes(apartTag(t))) a.tags = [...a.tags, apartTag(t)];
  }
  m.timeConstraints = m.timeConstraints.filter((c) => !(c.type === "ActivitiesMaxActivityTagsFromSetInSelectedTimeSlots" && firstLine(c) === mark));
  for (const slots of shiftsOf(m, s).flat()) {
    m.timeConstraints.push({
      type: "ActivitiesMaxActivityTagsFromSetInSelectedTimeSlots",
      weight: 100,
      active: true,
      comments: mark,
      values: { ActivityIds: [...ids], ActivityTags: teachers.map(apartTag), MaxTags: 1, Slots: slots },
    });
  }
}

export function oneShiftProblem(m: FetModel, teachers: string[], s: Shifts): string | null {
  if (!teachers.length) return "Choose at least one teacher";
  const names = namesProblem(m, teachers) ?? shiftsProblem(m, s);
  if (names) return names;
  if (!shiftsOf(m, s).some((day) => day.length > 1)) return "Choose the hour at which the second shift starts";
  return null;
}

/** For each teacher and day, a constraint for each two shifts, which must not both be used. */
export function oneShift(m: FetModel, teachers: string[], s: Shifts) {
  const chosen = new Set(teachers);
  m.timeConstraints = m.timeConstraints.filter((c) => !(c.type === "TeacherPairOfMutuallyExclusiveSetsOfTimeSlots" && firstLine(c) === ONE_SHIFT_MARK && chosen.has(c.values.Teacher as string)));
  for (const teacher of teachers)
    for (const day of shiftsOf(m, s))
      for (let i = 0; i < day.length; i++)
        for (let j = i + 1; j < day.length; j++)
          m.timeConstraints.push({
            type: "TeacherPairOfMutuallyExclusiveSetsOfTimeSlots",
            weight: 100,
            active: true,
            comments: ONE_SHIFT_MARK,
            values: { Teacher: teacher, FirstSlots: day[i].map((x) => ({ ...x })), SecondSlots: day[j].map((x) => ({ ...x })) },
          });
}

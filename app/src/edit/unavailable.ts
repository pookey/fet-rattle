// A teacher's unavailable times, each with a reason and marked "must" (can't teach then) or "would like" (would rather not).
// Asked for on FET's forum ("Reason or note", December 2026): with the reasons kept, a timetable that won't fit can be made to
// fit by relaxing only the wishes. FET has no such marks, so they are written as two of FET's own constraints:
//  - "must": the teacher's not available times (ConstraintTeacherNotAvailableTimes), always 100%, as FET requires;
//  - "would like": activities preferred time slots for the teacher's activities (ConstraintActivitiesPreferredTimeSlots, the
//    teacher only, no other filter), every slot but the wishes, at a weight under 100%, so FET tries to keep them free.
// The slots are in the order of FET's dialogs (utilities.cpp, getTimesTable): by day, then by hour. Each reason is a line of
// the constraint's comments, "Day Hour: reason", which FET shows and keeps; other lines of the comments are kept as they are.
// The wishes' constraint is told apart from other preferred time slots by the first line of its comments (WISH_MARK).
// Left out: students sets and rooms, whose wishes have no simple FET equivalent (a students set's preferred slots would also
// apply to every set below it).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Constraint, FetModel, Slot } from "../translator/model.js";

export const WISH_MARK = "Times this teacher would rather not teach (from the app's unavailable times):";
export const MAX_REASON = 200;

export interface MarkedSlot extends Slot {
  reason: string;
}

export interface TeacherTimes {
  must: MarkedSlot[];
  wish: MarkedSlot[];
  /** The weight of the wishes' constraint, in percent: above 0 and under 100. */
  wishWeight: number;
  /** Whether the wishes are in force (the constraint's Active). */
  wishActive: boolean;
}

export const DEFAULT_WISH_WEIGHT = 95;

const key = (s: Slot) => `${s.day},${s.hour}`;
const byTime = (a: Slot, b: Slot) => a.day - b.day || a.hour - b.hour;

/** "Mon 1: reason" for each slot with a reason, by the names of the timetable's days and hours. */
function reasonLines(m: FetModel, slots: MarkedSlot[]): string[] {
  return slots.filter((s) => s.reason.trim()).map((s) => `${m.days[s.day].name} ${m.hours[s.hour].name}: ${s.reason.trim()}`);
}

/** The reasons in a constraint's comments, by slot, and the lines that aren't reasons. */
function readReasons(m: FetModel, comments: string): { reasons: Map<string, string>; other: string[] } {
  const names = new Map<string, Slot>();
  for (let d = 0; d < m.days.length; d++) for (let h = 0; h < m.hours.length; h++) names.set(`${m.days[d].name} ${m.hours[h].name}`, { day: d, hour: h });
  const reasons = new Map<string, string>();
  const other: string[] = [];
  for (const line of comments.split("\n")) {
    const at = line.indexOf(": ");
    const slot = at > 0 ? names.get(line.slice(0, at)) : undefined;
    if (slot && !reasons.has(key(slot))) reasons.set(key(slot), line.slice(at + 2));
    else if (line !== WISH_MARK) other.push(line);
  }
  while (other.length && other[other.length - 1] === "") other.pop();
  return { reasons, other };
}

function notAvailableAt(m: FetModel, teacher: string): number {
  return m.timeConstraints.findIndex((c) => c.type === "TeacherNotAvailableTimes" && c.values.Teacher === teacher);
}

function isWish(c: Constraint, teacher: string): boolean {
  const v = c.values;
  return (
    c.type === "ActivitiesPreferredTimeSlots" &&
    v.Teacher === teacher &&
    !v.Students &&
    !v.Subject &&
    !v.ActivityTag &&
    !((v.Duration as number) >= 1) &&
    c.comments.split("\n")[0] === WISH_MARK
  );
}

function wishAt(m: FetModel, teacher: string): number {
  return m.timeConstraints.findIndex((c) => isWish(c, teacher));
}

/** A teacher's times as the dialog shows them: from their not available times and the app's wishes constraint, if any. */
export function readTeacherTimes(m: FetModel, teacher: string): TeacherTimes {
  const na = m.timeConstraints[notAvailableAt(m, teacher)];
  const wc = m.timeConstraints[wishAt(m, teacher)];
  const naReasons = na ? readReasons(m, na.comments).reasons : new Map<string, string>();
  const must = ((na?.values.Slots as Slot[] | undefined) ?? []).map((s) => ({ ...s, reason: naReasons.get(key(s)) ?? "" }));
  const wish: MarkedSlot[] = [];
  if (wc) {
    const allowed = new Set((wc.values.Slots as Slot[]).map(key));
    const reasons = readReasons(m, wc.comments).reasons;
    for (let d = 0; d < m.days.length; d++)
      for (let h = 0; h < m.hours.length; h++) if (!allowed.has(key({ day: d, hour: h }))) wish.push({ day: d, hour: h, reason: reasons.get(key({ day: d, hour: h })) ?? "" });
  }
  return { must, wish, wishWeight: wc ? Number(wc.weight) : DEFAULT_WISH_WEIGHT, wishActive: wc ? wc.active : true };
}

/** Why these times can't be saved, or null. */
export function teacherTimesProblem(m: FetModel, teacher: string, t: TeacherTimes): string | null {
  if (!m.teachers.some((x) => x.name === teacher)) return "Invalid teacher";
  const seen = new Set<string>();
  for (const s of [...t.must, ...t.wish]) {
    if (!Number.isInteger(s.day) || !Number.isInteger(s.hour) || s.day < 0 || s.hour < 0 || s.day >= m.days.length || s.hour >= m.hours.length) return "A time is outside the week";
    if (seen.has(key(s))) return `${m.days[s.day].name} ${m.hours[s.hour].name} is marked twice`;
    seen.add(key(s));
    if (s.reason.includes("\n")) return "A reason must be one line";
    if (s.reason.length > MAX_REASON) return `A reason can be at most ${MAX_REASON} characters`;
  }
  if (t.wish.length && !(t.wishWeight > 0 && t.wishWeight < 100)) return "The weight of the wishes must be above 0% and under 100% (100% would make them musts)";
  if (t.wish.length === m.days.length * m.hours.length) return "A teacher can't wish to be free at every time: FET's preferred time slots need at least one";
  return null;
}

/** Writes the teacher's times into FET's two constraints, adding, changing or removing each as needed. The not available times
 * keep their place in the list, and so do the wishes; a new one goes at the end, as FET adds it. */
export function setTeacherTimes(m: FetModel, teacher: string, t: TeacherTimes) {
  const must = [...t.must].sort(byTime);
  const wish = [...t.wish].sort(byTime);
  const naIndex = notAvailableAt(m, teacher);
  if (must.length) {
    const old = m.timeConstraints[naIndex];
    const other = old ? readReasons(m, old.comments).other : [];
    const comments = [...other, ...reasonLines(m, must)].join("\n");
    const slots = must.map(({ day, hour }) => ({ day, hour }));
    if (old) m.timeConstraints[naIndex] = { ...old, comments, values: { ...old.values, Slots: slots } };
    else m.timeConstraints.push({ type: "TeacherNotAvailableTimes", weight: 100, active: true, comments, values: { Teacher: teacher, Slots: slots } });
  } else if (naIndex >= 0) m.timeConstraints.splice(naIndex, 1);

  const wIndex = wishAt(m, teacher);
  if (wish.length) {
    const old = m.timeConstraints[wIndex];
    const other = old ? readReasons(m, old.comments).other : [];
    const comments = [WISH_MARK, ...other, ...reasonLines(m, wish)].join("\n");
    const no = new Set(wish.map(key));
    const allowed: Slot[] = [];
    for (let d = 0; d < m.days.length; d++) for (let h = 0; h < m.hours.length; h++) if (!no.has(key({ day: d, hour: h }))) allowed.push({ day: d, hour: h });
    const c: Constraint = {
      type: "ActivitiesPreferredTimeSlots",
      weight: t.wishWeight,
      active: t.wishActive,
      comments,
      values: { Teacher: teacher, Students: "", Subject: "", ActivityTag: "", Duration: -1, Slots: allowed },
    };
    if (old) m.timeConstraints[wIndex] = { ...c, values: { ...old.values, Slots: allowed } };
    else m.timeConstraints.push(c);
  } else if (wIndex >= 0) m.timeConstraints.splice(wIndex, 1);
}

/** Every teacher's wishes on or off at once: for a timetable that won't fit with them. Returns how many changed. */
export function setAllWishes(m: FetModel, active: boolean): number {
  let n = 0;
  for (const c of m.timeConstraints)
    if (c.type === "ActivitiesPreferredTimeSlots" && c.comments.split("\n")[0] === WISH_MARK && c.active !== active) {
      c.active = active;
      n++;
    }
  return n;
}

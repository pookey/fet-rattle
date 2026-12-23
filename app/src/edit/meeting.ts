// When a chosen group of teachers can meet: the times of a generated timetable at which none of them teaches or is marked not
// available. Asked for on FET's forum ("A list of possible free hours for a group of teachers"). FET writes the free teachers of
// every period on one page ("Teachers' Free Periods", timetableexport.cpp, singleTeachersFreePeriodsTimetableDaysHorizontalHtml),
// to be searched by eye; this answers for the group, for a meeting of any length.
// A break counts as free, and is marked. So does a time a teacher would rather not teach (unavailable.ts), with a note.
// Left out: rooms to meet in, and what FET's data doesn't hold, such as duties.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Activity, FetModel, Slot } from "../translator/model.js";
import type { Placement } from "../translator/results.js";
import { relatedSets } from "./movedlessons.js";
import { readTeacherTimes } from "./unavailable.js";

/** Where a free time falls in a teacher's day. "day off" is a day without any lesson of theirs. */
export type Around = "between lessons" | "before their first lesson" | "after their last lesson" | "day off";

export interface Person {
  teacher: string;
  /** Why they can't come, or null when they are free for the whole meeting. */
  busy: { why: "teaching"; activity: Activity } | { why: "not available" } | null;
  around: Around;
  /** They are free, but marked part of it as a time they would rather not teach. */
  ratherNot: boolean;
}

export interface MeetingTime extends Slot {
  people: Person[];
  free: number;
  /** Part of it is a break. */
  inBreak: boolean;
}

const key = (day: number, hour: number) => `${day},${hour}`;

/** Every time a meeting of `length` periods could start, by day and then hour, with who is free. A meeting stays within its day.
 * `rules` is the data the teachers' unavailable times and the breaks are read from: the latest, which may be newer than the
 * timetable's own (see rulesFor). */
export function meetingTimes(m: FetModel, placements: Placement[], teachers: string[], length: number, rules: FetModel = m): MeetingTime[] {
  const acts = new Map(m.activities.map((a) => [a.id, a]));
  const breaks = new Set<string>();
  for (const c of rules.timeConstraints) if (c.type === "BreakTimes" && c.active) for (const s of c.values.Slots as Slot[]) breaks.add(key(s.day, s.hour));
  // In the mornings-afternoons mode FET's days are half days: a morning, then its afternoon.
  const ma = m.mode === "Mornings_Afternoons";
  const realDay = (day: number) => (ma ? Math.floor(day / 2) : day);
  const inDay = (day: number, hour: number) => (ma && day % 2 ? m.hours.length : 0) + hour;

  const weeks = teachers.map((teacher) => {
    const teaching = new Map<string, Activity>();
    const lessons = new Map<number, { first: number; last: number }>();
    for (const p of placements) {
      const a = acts.get(p.activityId);
      if (!a || p.day === null || p.hour === null || !a.teachers.includes(teacher)) continue;
      for (let h = p.hour; h < p.hour + a.duration; h++) teaching.set(key(p.day, h), a);
      const was = lessons.get(realDay(p.day));
      const [first, last] = [inDay(p.day, p.hour), inDay(p.day, p.hour + a.duration - 1)];
      lessons.set(realDay(p.day), { first: Math.min(first, was?.first ?? first), last: Math.max(last, was?.last ?? last) });
    }
    const na = rules.timeConstraints.filter((c) => c.type === "TeacherNotAvailableTimes" && c.active && c.values.Teacher === teacher);
    const times = readTeacherTimes(rules, teacher);
    return {
      teacher,
      teaching,
      lessons,
      away: new Set(na.flatMap((c) => (c.values.Slots as Slot[]).map((s) => key(s.day, s.hour)))),
      ratherNot: new Set(times.wishActive ? times.wish.map((s) => key(s.day, s.hour)) : []),
    };
  });

  const out: MeetingTime[] = [];
  for (let day = 0; day < m.days.length; day++)
    for (let hour = 0; hour + length <= m.hours.length; hour++) {
      const slots = Array.from({ length }, (_, i) => key(day, hour + i));
      const people = weeks.map((w): Person => {
        const lesson = slots.map((s) => w.teaching.get(s)).find((a) => a);
        const busy: Person["busy"] = lesson ? { why: "teaching", activity: lesson } : slots.some((s) => w.away.has(s)) ? { why: "not available" } : null;
        const span = w.lessons.get(realDay(day));
        const around: Around = !span ? "day off" : inDay(day, hour + length - 1) < span.first ? "before their first lesson" : inDay(day, hour) > span.last ? "after their last lesson" : "between lessons";
        return { teacher: w.teacher, busy, around, ratherNot: !busy && slots.some((s) => w.ratherNot.has(s)) };
      });
      out.push({ day, hour, people, free: people.filter((p) => !p.busy).length, inBreak: slots.some((s) => breaks.has(s)) });
    }
  return out;
}

const daysOff = (t: MeetingTime) => t.people.filter((p) => !p.busy && p.around === "day off").length;
const wishes = (t: MeetingTime) => t.people.filter((p) => p.ratherNot).length;

/** The times to suggest: everyone free, or when there is none, those that the fewest would miss. First those that bring the
 * fewest people in on a day without lessons, then those the fewest would rather keep free, then the earliest in the week. */
export function bestTimes(times: MeetingTime[]): MeetingTime[] {
  const most = times.reduce((n, t) => Math.max(n, t.free), 0);
  if (!most) return [];
  return times.filter((t) => t.free === most).sort((a, b) => daysOff(a) - daysOff(b) || wishes(a) - wishes(b) || a.day - b.day || a.hour - b.hour);
}

/** The data to read unavailable times and breaks from: the latest, while its days and hours are still the timetable's own. */
export function rulesFor(timetable: FetModel, latest: FetModel): FetModel {
  const same = (a: { name: string }[], b: { name: string }[]) => a.length === b.length && a.every((x, i) => x.name === b[i].name);
  return timetable.mode === latest.mode && same(timetable.days, latest.days) && same(timetable.hours, latest.hours) ? latest : timetable;
}

/** The lessons of these teachers that the timetable has no time for: they may still fill a time shown as free. */
export function withoutTime(m: FetModel, placements: Placement[], teachers: string[]): Activity[] {
  const placed = new Set(placements.filter((p) => p.day !== null && p.hour !== null).map((p) => p.activityId));
  return m.activities.filter((a) => a.active && !placed.has(a.id) && a.teachers.some((t) => teachers.includes(t)));
}

/** The teachers of a subject, or of a students set with the sets above and below it, in the timetable's order. */
export function teachersOf(m: FetModel, of: { subject: string } | { students: string }): string[] {
  const sets = "students" in of ? relatedSets(m, of.students) : null;
  const names = new Set(m.activities.filter((a) => a.active && ("subject" in of ? a.subject === of.subject : a.students.some((s) => sets!.has(s)))).flatMap((a) => a.teachers));
  return m.teachers.map((t) => t.name).filter((n) => names.has(n));
}

/** "Mon 3", or "Mon 3, 4" for a meeting of two periods: each period by name, since a name such as "8:00" is a start, not an end. */
export function timeName(m: FetModel, t: Slot, length: number): string {
  return `${m.days[t.day].name} ${m.hours.slice(t.hour, t.hour + length).map((h) => h.name).join(", ")}`;
}

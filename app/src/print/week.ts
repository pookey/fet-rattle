// One teacher's, students set's or room's week, worked out from a timetable's placements: which lessons are theirs, how lessons at
// overlapping times share the page, and the notes on who teaches what. Used by the week grid and the printed pages.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Placement } from "../translator/results.js";

export type WeekView = "teachers" | "students" | "rooms";

/** A name with what else FET knows of it. A published link sends the rest only when its printed pages show it. */
export interface Named {
  name: string;
  longName?: string;
  comments?: string;
}

/** As much of a timetable's data as a week needs: what a published link sends (publicModel in src/server/app.ts). */
export interface WeekModel {
  days: { name: string; longName: string }[];
  hours: { name: string; longName: string }[];
  studentsSets: (Named & { below: string[] })[];
  activities: { id: number; subject: string; teachers: string[]; students: string[]; duration: number; tags?: string[] }[];
}
export type PrintModel = WeekModel & { teachers: Named[]; rooms: Named[]; subjects?: Named[] };
type WeekActivity = WeekModel["activities"][number];

/** Students sets related to one: itself, the sets it is part of, and the sets that are part of it (as FET's views show). */
export function related(model: Pick<WeekModel, "studentsSets">, name: string): Set<string> {
  const byName = new Map(model.studentsSets.map((s) => [s.name, s]));
  const out = new Set<string>([name]);
  const down = (n: string) => {
    for (const b of byName.get(n)?.below ?? []) if (!out.has(b)) (out.add(b), down(b));
  };
  down(name);
  // Ancestors only of the chosen set itself, not of its parts.
  const anc = new Set<string>();
  const findUp = (n: string) => {
    for (const s of model.studentsSets) if (s.below.includes(n) && !anc.has(s.name)) (anc.add(s.name), findUp(s.name));
  };
  findUp(name);
  for (const a of anc) out.add(a);
  return out;
}

export interface Lesson {
  activity: WeekActivity;
  /** Null when the generation left it out. */
  day: number | null;
  hour: number | null;
  room: string;
}

/** The lessons of one name, in the order of the placements. */
export function lessonsOf(model: WeekModel, placements: Placement[], view: WeekView, of: string, byId = new Map(model.activities.map((a) => [a.id, a]))): Lesson[] {
  const sets = view === "students" ? related(model, of) : null;
  const out: Lesson[] = [];
  for (const p of placements) {
    const activity = byId.get(p.activityId);
    if (!activity) continue;
    const mine = view === "teachers" ? activity.teachers.includes(of) : view === "rooms" ? p.room === of || p.realRooms.includes(of) : activity.students.some((s) => sets!.has(s));
    if (mine) out.push(p.day === null || p.hour === null ? { activity, day: null, hour: null, room: p.room } : { activity, day: p.day, hour: p.hour, room: p.room });
  }
  return out;
}

/** Lessons at the same hours, one under another. */
export interface Stack<T> {
  hour: number;
  span: number;
  items: T[];
}
/** A stretch of hours in which lessons touch each other, with lessons at different hours side by side in lanes. */
export interface Block<T> {
  hour: number;
  span: number;
  lanes: Stack<T>[][];
}

/** One day's lessons as blocks: every lesson is in exactly one, at its own hours, cut off at the end of the day. */
export function blocksOf<T extends { hour: number; duration: number }>(lessons: T[], hours: number): Block<T>[] {
  const stacks = new Map<string, Stack<T>>();
  for (const l of lessons) {
    const span = Math.max(1, Math.min(l.duration, hours - l.hour));
    const key = `${l.hour}:${span}`;
    const s = stacks.get(key);
    if (s) s.items.push(l);
    else stacks.set(key, { hour: l.hour, span, items: [l] });
  }
  const out: Block<T>[] = [];
  for (const s of [...stacks.values()].sort((a, b) => a.hour - b.hour || b.span - a.span)) {
    const last = out.at(-1);
    if (!last || s.hour >= last.hour + last.span) {
      out.push({ hour: s.hour, span: s.span, lanes: [[s]] });
      continue;
    }
    last.span = Math.max(last.span, s.hour + s.span - last.hour);
    const free = last.lanes.find((lane) => lane.at(-1)!.hour + lane.at(-1)!.span <= s.hour);
    if (free) free.push(s);
    else last.lanes.push([s]);
  }
  return out;
}

/** The first and last hour in which anyone has a lesson; the whole day if nothing is placed. */
export function usedHours(model: WeekModel, placements: Placement[]): { first: number; last: number } {
  const byId = new Map(model.activities.map((a) => [a.id, a.duration]));
  let first = model.hours.length;
  let last = -1;
  for (const p of placements) {
    const d = byId.get(p.activityId);
    if (d === undefined || p.day === null || p.hour === null) continue;
    first = Math.min(first, p.hour);
    last = Math.max(last, Math.min(p.hour + d, model.hours.length) - 1);
  }
  return last < 0 ? { first: 0, last: model.hours.length - 1 } : { first, last };
}

export interface Note {
  subject: string;
  teachers: string[];
  /** Each students set taught, with its periods; no students where they would only repeat whose page it is. */
  classes: { students: string[]; periods: number }[];
}

/** Who teaches what: the week's lessons by subject and teachers, with the students sets and their periods, sorted by name. */
export function notesOf(view: WeekView, of: string, lessons: Lesson[]): Note[] {
  const out = new Map<string, Note>();
  for (const { activity: a } of lessons) {
    const teachers = view === "teachers" ? a.teachers.filter((t) => t !== of) : a.teachers;
    const students = view === "students" && a.students.length === 1 && a.students[0] === of ? [] : a.students;
    const key = JSON.stringify([a.subject, teachers]);
    const n = out.get(key) ?? { subject: a.subject, teachers, classes: [] };
    out.set(key, n);
    const c = n.classes.find((x) => x.students.join("\n") === students.join("\n"));
    if (c) c.periods += a.duration;
    else n.classes.push({ students, periods: a.duration });
  }
  for (const n of out.values()) n.classes.sort((a, b) => a.students.join().localeCompare(b.students.join()));
  return [...out.values()].sort((a, b) => a.subject.localeCompare(b.subject) || a.teachers.join().localeCompare(b.teachers.join()));
}

// Comparing two generated timetables: which lessons moved, changed room, or gained or lost their place. Schools generate again
// as the year goes on, and need to tell the teachers and classes whose lessons are no longer where they were. FET itself has no
// such comparison (asked for on its forum, "Comparison" and "Modifying timetables"); this one works on the placements the app
// reads from FET's activities XML (src/translator/results.ts). Activities are matched by FET's id, so two timetables of
// different revisions compare too: a lesson only in one of them is listed as added or removed.
// Left out: what each teacher's day looks like as a whole (the grid shows that), and the soft conflicts (each card lists them).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Activity, FetModel } from "../translator/model.js";
import type { Placement } from "../translator/results.js";

export interface Place {
  day: string;
  hour: string;
  room: string;
}

export type Change = "moved" | "room" | "teacher" | "placed" | "unplaced" | "added" | "removed";

export interface MovedLesson {
  activityId: number;
  /** The activity as the later timetable has it (or the earlier one, for a removed lesson). */
  activity: Activity;
  change: Change;
  before: Place | null;
  after: Place | null;
}

export interface Side {
  model: FetModel;
  placements: Placement[];
}

/** Where a placement puts the lesson, by the names of its day and hour in that timetable's data; null if it has no place.
 * Lessons are compared by the position of their day and hour, as FET places them, so a day renamed between two revisions
 * doesn't move every lesson on it. */
function placeOf(m: FetModel, p: Placement | undefined): Place | null {
  if (!p || p.day === null || p.hour === null) return null;
  return { day: m.days[p.day]?.name ?? String(p.day), hour: m.hours[p.hour]?.name ?? String(p.hour), room: p.room };
}

/** Every lesson whose place differs between two timetables, in the order of the later one's activities, then the removed ones
 * in the earlier one's order. Only active activities count, as FET places only those. */
export function movedLessons(a: Side, b: Side): MovedLesson[] {
  const actsA = new Map(a.model.activities.filter((x) => x.active).map((x) => [x.id, x]));
  const placedA = new Map(a.placements.map((p) => [p.activityId, p]));
  const placedB = new Map(b.placements.map((p) => [p.activityId, p]));
  const out: MovedLesson[] = [];
  for (const act of b.model.activities) {
    if (!act.active) continue;
    const after = placeOf(b.model, placedB.get(act.id));
    if (!actsA.has(act.id)) {
      out.push({ activityId: act.id, activity: act, change: "added", before: null, after });
      continue;
    }
    const before = placeOf(a.model, placedA.get(act.id));
    let change: Change | null = null;
    if (!before && after) change = "placed";
    else if (before && !after) change = "unplaced";
    else if (before && after && (placedA.get(act.id)!.day !== placedB.get(act.id)!.day || placedA.get(act.id)!.hour !== placedB.get(act.id)!.hour)) change = "moved";
    else if (before && after && before.room !== after.room) change = "room";
    // The app may have chosen other teachers for each (teacherchoice.ts).
    else if (before && after && actsA.get(act.id)!.teachers.join("\n") !== act.teachers.join("\n")) change = "teacher";
    if (change) out.push({ activityId: act.id, activity: act, change, before, after });
  }
  const inB = new Set(b.model.activities.filter((x) => x.active).map((x) => x.id));
  for (const act of actsA.values())
    if (!inB.has(act.id)) out.push({ activityId: act.id, activity: act, change: "removed", before: placeOf(a.model, placedA.get(act.id)), after: null });
  return out;
}

/** The students sets that a set's lessons concern: itself, the sets it is in, and the sets in it. A year's lesson is every
 * group's and subgroup's in it; a subgroup's is its group's and year's. */
export function relatedSets(m: FetModel, set: string): Set<string> {
  const byName = new Map(m.studentsSets.map((s) => [s.name, s]));
  const out = new Set([set]);
  const down = (name: string) => {
    for (const c of byName.get(name)?.below ?? [])
      if (!out.has(c)) {
        out.add(c);
        down(c);
      }
  };
  down(set);
  for (const s of m.studentsSets) if (isAbove(byName, s.name, set)) out.add(s.name);
  return out;
}

/** Whether `name` is `set` or a set above it. */
function isAbove(byName: Map<string, { below: string[] }>, name: string, set: string): boolean {
  if (name === set) return true;
  for (const c of byName.get(name)?.below ?? []) if (isAbove(byName, c, set)) return true;
  return false;
}

/** The lessons that concern a teacher or a students set, or all of them. */
export function lessonsOf(lessons: MovedLesson[], m: FetModel, who: { teacher: string } | { students: string } | null): MovedLesson[] {
  if (!who) return lessons;
  if ("teacher" in who) return lessons.filter((l) => l.activity.teachers.includes(who.teacher));
  const sets = relatedSets(m, who.students);
  return lessons.filter((l) => l.activity.students.some((s) => sets.has(s)));
}

/** How many lessons changed, for each teacher and each students set named on a changed lesson, most first, then by name. */
export function changedBy(lessons: MovedLesson[], key: "teachers" | "students"): { name: string; count: number }[] {
  const n = new Map<string, number>();
  for (const l of lessons) for (const x of new Set(l.activity[key])) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
}

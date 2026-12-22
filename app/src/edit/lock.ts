// Locking lessons where a generated timetable put them, and moving one to another time. Locking is FET's: the "Lock" buttons of
// the timetable views. Moving is the app's own (FET's views can't move a lesson): the lesson is locked at the new time, and the next
// generation fits the rest around it.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Activity, Constraint, FetModel } from "../translator/model.js";
import { type ActivityFilter, filtered } from "./activityfilter.js";

/** Where a generated timetable put one activity. */
export interface Lesson {
  id: number;
  day: number;
  hour: number;
  /** "" when it has no room. */
  room: string;
  realRooms: string[];
}

export const PERMANENT_TIME = (d: string) =>
  `Constraint ${d} will not be removed, because it is permanently locked. If you want to unlock it you must go to the constraints menu.`;

const sameSet = (a: string[], b: string[]) => new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));

/** A starting-time lock that FET's views count: weight 100%, active, with a day and an hour. */
const timeLock = (c: Constraint, id: number) =>
  c.type === "ActivityPreferredStartingTime" && c.values.ActivityId === id && c.weight === 100 && c.active && (c.values.Day as number) >= 0 && (c.values.Hour as number) >= 0;

function timeLockOf(id: number, day: number, hour: number): Constraint {
  return { type: "ActivityPreferredStartingTime", weight: 100, active: true, comments: "", values: { ActivityId: id, Day: day, Hour: hour, PermanentlyLocked: false } };
}

/** Takes out the activity's starting-time locks that aren't permanent. Returns how many were taken out and how many are permanent. */
function unlockTime(m: FetModel, id: number): { removed: number; permanent: number } {
  let removed = 0;
  let permanent = 0;
  const keep: Constraint[] = [];
  for (const c of m.timeConstraints) {
    if (timeLock(c, id) && c.values.PermanentlyLocked) permanent++;
    if (timeLock(c, id) && !c.values.PermanentlyLocked) removed++;
    else keep.push(c);
  }
  m.timeConstraints = keep;
  return { removed, permanent };
}

/**
 * TimetableViewTeachersDaysHorizontalForm::lock (timetableviewteachersdayshorizontalform.cpp 997), for one lesson, as the
 * students' and rooms' views do too. Each part is a toggle: if the same lock is already there (Rules::addTimeConstraint and
 * addSpaceConstraint refuse it, comparing as the operator== of ConstraintActivityPreferredStartingTime and
 * ConstraintActivityPreferredRoom), the activity's locks of that kind are taken out instead, except permanent ones.
 * A new lock goes at the end of its list. The views' "Small problem detected" warnings, which come from the dialog's own record of
 * what it locked, have no counterpart here. Returns the message when nothing could be changed.
 */
export function lock(m: FetModel, l: Lesson, time: boolean, space: boolean): string | null {
  let changed = false;
  const kept: string[] = [];
  if (time) {
    const add = timeLockOf(l.id, l.day, l.hour);
    const same = m.timeConstraints.some(
      (c) => c.type === add.type && c.values.ActivityId === l.id && c.values.Day === l.day && c.values.Hour === l.hour && c.weight === 100 && c.active,
    );
    if (!same) {
      m.timeConstraints.push(add);
      changed = true;
    } else {
      const r = unlockTime(m, l.id);
      if (r.removed) changed = true;
      if (r.permanent) kept.push(PERMANENT_TIME(`(the starting time of activity ${l.id})`));
    }
  }
  // Only a lesson with a room: FET skips UNALLOCATED_SPACE and UNSPECIFIED_ROOM.
  const room = m.rooms.find((r) => r.name === l.room);
  if (space && room) {
    const real = room.virtual ? l.realRooms : [];
    const isLock = (c: Constraint) => c.type === "ActivityPreferredRoom" && c.values.ActivityId === l.id && c.weight === 100 && c.active;
    const same = m.spaceConstraints.some((c) => isLock(c) && c.values.Room === l.room && sameSet((c.values.RealRooms as string[]) ?? [], real));
    if (!same) {
      m.spaceConstraints.push({ type: "ActivityPreferredRoom", weight: 100, active: true, comments: "", values: { ActivityId: l.id, Room: l.room, RealRooms: real, PermanentlyLocked: false } });
      changed = true;
    } else {
      // Of a virtual room, only the locks that name real rooms are taken out.
      const counts = (c: Constraint) => isLock(c) && (!room.virtual || ((c.values.RealRooms as string[]) ?? []).length > 0);
      const keep: Constraint[] = [];
      let permanent = 0;
      for (const c of m.spaceConstraints) {
        if (counts(c) && c.values.PermanentlyLocked) permanent++;
        if (counts(c) && !c.values.PermanentlyLocked) changed = true;
        else keep.push(c);
      }
      m.spaceConstraints = keep;
      if (permanent) kept.push(PERMANENT_TIME(`(the room of activity ${l.id})`));
    }
  }
  return changed ? null : kept.join("\n") || "Nothing to lock: this lesson has no room";
}

/** Whether a lesson of this duration can start here: inside the week, and ending by the last hour. */
export function fits(m: FetModel, duration: number, day: number, hour: number) {
  return day >= 0 && day < m.days.length && hour >= 0 && hour + duration <= m.hours.length;
}

/**
 * The app's own: locks the activity at another starting time, in place of its starting-time locks that aren't permanent; with no
 * time, only takes those out. Refused if a permanent lock would be left with it, or if the lesson wouldn't fit.
 */
export function move(m: FetModel, id: number, to: { day: number; hour: number } | null): string | null {
  const a = m.activities.find((x) => x.id === id);
  if (!a) return "Invalid selected activity";
  if (to && !fits(m, a.duration, to.day, to.hour)) return `This lesson lasts ${a.duration} hours, so it can't start there`;
  if (m.timeConstraints.some((c) => timeLock(c, id) && c.values.PermanentlyLocked)) {
    return PERMANENT_TIME(`(the starting time of activity ${id})`);
  }
  const r = unlockTime(m, id);
  if (!to) return r.removed ? null : "This lesson isn't locked";
  m.timeConstraints.push(timeLockOf(id, to.day, to.hour));
  return null;
}

/**
 * AdvancedLockUnlockForm::unlockAllWithoutTimetable (advancedlockunlockform.cpp 1783), "Unlock all activities without a generated
 * timetable": takes out every 100% starting time with a day and an hour, and every 100% preferred room (of a virtual room, only
 * those naming real rooms), active or not, except the permanently locked ones. Unlike the views' lock, it doesn't look at "active".
 */
export function unlockAll(m: FetModel, time: boolean, space: boolean): string | null {
  const virtual = new Set(m.rooms.filter((r) => r.virtual).map((r) => r.name));
  const goes = (c: Constraint) =>
    !c.values.PermanentlyLocked &&
    c.weight === 100 &&
    ((time && c.type === "ActivityPreferredStartingTime" && (c.values.Day as number) >= 0 && (c.values.Hour as number) >= 0) ||
      (space && c.type === "ActivityPreferredRoom" && (!virtual.has(c.values.Room as string) || ((c.values.RealRooms as string[]) ?? []).length > 0)));
  const before = m.timeConstraints.length + m.spaceConstraints.length;
  m.timeConstraints = m.timeConstraints.filter((c) => !goes(c));
  m.spaceConstraints = m.spaceConstraints.filter((c) => !goes(c));
  return m.timeConstraints.length + m.spaceConstraints.length < before ? null : "No lessons are locked";
}

/**
 * Which lessons an advanced lock or unlock takes: those on some days, those with an activity tag, or those that end a students' day
 * ("endOfDay", which needs the timetable to unlock too). "all" only locks.
 */
export type Which = { kind: "all" } | { kind: "days"; days: number[] } | { kind: "tag"; tag: string } | { kind: "endOfDay" } | { kind: "filter"; filter: ActivityFilter };

/**
 * The students' smallest sets, as Rules::computeInternalStructure (rules.cpp) makes them: each subgroup once, an "automatic
 * subgroup" for a group without subgroups and an automatic group and subgroup for a year without groups. Returns, for a students
 * set's name, the keys of its smallest sets: a subgroup's own name, or the name of the empty group or year it stands for, marked.
 */
function smallestSets(m: FetModel): (name: string) => string[] {
  const byName = new Map(m.studentsSets.map((s) => [s.name, s]));
  const memo = new Map<string, string[]>();
  const of = (name: string): string[] => {
    const known = memo.get(name);
    if (known) return known;
    const s = byName.get(name);
    let out: string[] = [];
    if (!s) out = [];
    else if (s.level === 2 || s.below.length === 0) out = [s.level === 2 ? name : `${name}\u0000automatic`];
    else {
      const seen = new Set<string>();
      for (const b of s.below) for (const k of of(b)) seen.add(k);
      out = [...seen];
    }
    memo.set(name, out);
    return out;
  };
  return of;
}

/**
 * The activities that end some students' day: AdvancedLockUnlockForm::lockEndStudentsDay and unlockEndStudentsDay
 * (advancedlockunlockform.cpp 694, 1003) take, for each of the students' smallest sets and each day, the activity in its last
 * busy hour (students_timetable_weekly, which each placed active activity fills for each hour it lasts), each activity once, sorted
 * by id (Solution::getSubgroupsTimetable, solution.cpp, fills the table). A lesson whose activity is gone or inactive is passed
 * over, as in lockMany. Two lessons in a set's last hour are a clash, which FET asserts can't happen; here the one later in the
 * activities list counts.
 */
export function endOfDay(m: FetModel, lessons: Lesson[]): number[] {
  const at = new Map<number, Lesson>();
  for (const l of lessons) if (!at.has(l.id)) at.set(l.id, l);
  const setsOf = smallestSets(m);
  const last = new Map<string, { hour: number; id: number }>();
  for (const a of m.activities) {
    const l = at.get(a.id);
    if (!a.active || !l || l.day < 0 || l.hour < 0 || l.day >= m.days.length || l.hour >= m.hours.length) continue;
    const end = Math.min(l.hour + a.duration, m.hours.length) - 1;
    const keys = new Set<string>();
    for (const s of a.students) for (const k of setsOf(s)) keys.add(k);
    for (const k of keys) {
      const key = `${k}\u0000${l.day}`;
      const was = last.get(key);
      if (!was || end >= was.hour) last.set(key, { hour: end, id: a.id });
    }
  }
  const ids = new Set<number>();
  for (const v of last.values()) ids.add(v.id);
  return [...ids].sort((x, y) => x - y);
}

const sameRoomLock = (c: Constraint, id: number, room: string, real: string[]) =>
  c.type === "ActivityPreferredRoom" && c.values.ActivityId === id && c.values.Room === room && sameSet((c.values.RealRooms as string[]) ?? [], real) && c.weight === 100 && c.active;

/**
 * AdvancedLockUnlockForm::lockAll, lockDays and lockActivityTag (advancedlockunlockform.cpp 1264, 125, 2343): for each active
 * activity in the order of the activities list (FET's internal activities) that the timetable placed and that is picked, a 100%
 * starting time where it is and a 100% room where it is (not for a lesson without a room; real rooms only of a virtual room).
 * Each is added unless the same lock is there already (operator== of the two constraints: day, hour or room and real rooms as a
 * set, activity, weight and active; not "permanently locked"). New locks go at the end of their lists, times first in FET's order of
 * adding. A lesson whose activity is gone or inactive since the timetable was generated is passed over, as FET's timetable always
 * matches its data. For "endOfDay" (lockEndStudentsDay, advancedlockunlockform.cpp 694) the activities are those of endOfDay, in
 * the order of their ids. Returns FET's closing message when nothing was added, as FET then adds no undo point.
 */
export function lockMany(m: FetModel, lessons: Lesson[], which: Which, time: boolean, space: boolean): string | null {
  const at = new Map<number, Lesson>();
  for (const l of lessons) if (!at.has(l.id)) at.set(l.id, l);
  const days = which.kind === "days" ? new Set(which.days) : null;
  let addedTime = 0;
  let addedSpace = 0;
  let notTime = 0;
  let notSpace = 0;
  const newTimes: Constraint[] = [];
  const newRooms: Constraint[] = [];
  let order = m.activities;
  if (which.kind === "endOfDay") {
    const byId = new Map(m.activities.map((a) => [a.id, a]));
    order = endOfDay(m, lessons).map((id) => byId.get(id)!);
  }
  const placed = (a: Activity) => {
    const l = at.get(a.id);
    return !!l && l.day >= 0 && l.hour >= 0 && l.day < m.days.length && l.hour < m.hours.length;
  };
  // LockAdvancedDialog: the filter goes through FET's internal activities (the active ones) that the timetable placed.
  const picked = which.kind === "filter" ? new Set(filtered(m, which.filter, m.activities.filter((a) => a.active && placed(a)))) : null;
  for (const a of order) {
    if (!a.active) continue;
    const l = at.get(a.id);
    if (!l || !placed(a)) continue;
    if (days && !days.has(l.day)) continue;
    if (picked && !picked.has(a.id)) continue;
    if (which.kind === "tag" && !a.tags.includes(which.tag)) continue;
    if (time) {
      const there = m.timeConstraints.some(
        (c) => c.type === "ActivityPreferredStartingTime" && c.values.ActivityId === a.id && c.values.Day === l.day && c.values.Hour === l.hour && c.weight === 100 && c.active,
      );
      if (there) notTime++;
      else {
        newTimes.push(timeLockOf(a.id, l.day, l.hour));
        addedTime++;
      }
    }
    const room = m.rooms.find((r) => r.name === l.room);
    if (space && room) {
      const real = room.virtual ? l.realRooms : [];
      if (m.spaceConstraints.some((c) => sameRoomLock(c, a.id, l.room, real))) notSpace++;
      else {
        newRooms.push({ type: "ActivityPreferredRoom", weight: 100, active: true, comments: "", values: { ActivityId: a.id, Room: l.room, RealRooms: real, PermanentlyLocked: false } });
        addedSpace++;
      }
    }
  }
  m.timeConstraints.push(...newTimes);
  m.spaceConstraints.push(...newRooms);
  if (addedTime > 0 || addedSpace > 0) return null;
  return `There were added ${addedTime} locking time constraints and ${addedSpace} locking space constraints. There were not added ${notTime} locking time constraints and ${notSpace} locking space constraints, because these activities were already locked`;
}

/**
 * AdvancedLockUnlockForm::unlockDaysWithoutTimetable and unlockActivityTagWithoutTimetable (advancedlockunlockform.cpp 2043, 2910):
 * the picked activities are those with a 100% starting time that has a day and an hour (on one of the days, or of an activity with
 * the tag), active or not, permanent or not. Their such starting times go, and their 100% rooms (of a virtual room, only those
 * naming real rooms), except the permanently locked ones. So the room of an activity whose time is locked permanently can go.
 */
export function unlockMany(m: FetModel, which: Which, time: boolean, space: boolean, lessons: Lesson[] = []): string | null {
  if (which.kind === "all") return unlockAll(m, time, space);
  if (which.kind === "endOfDay") return unlockEndOfDay(m, endOfDay(m, lessons), time, space);
  const days = which.kind === "days" ? new Set(which.days) : null;
  const virtual = new Set(m.rooms.filter((r) => r.virtual).map((r) => r.name));
  // UnlockAdvancedDialog: the filter goes through every activity, active or not.
  const tagged = new Set(which.kind === "filter" ? filtered(m, which.filter) : m.activities.filter((a) => which.kind === "tag" && a.tags.includes(which.tag)).map((a) => a.id));
  const picks = (c: Constraint) =>
    c.type === "ActivityPreferredStartingTime" && c.weight === 100 && (c.values.Day as number) >= 0 && (c.values.Hour as number) >= 0 &&
    (days ? days.has(c.values.Day as number) : tagged.has(c.values.ActivityId as number));
  const acts = new Set<number>();
  if (time || space) for (const c of m.timeConstraints) if (picks(c)) acts.add(c.values.ActivityId as number);
  const before = m.timeConstraints.length + m.spaceConstraints.length;
  if (which.kind === "filter") return unlockFiltered(m, picks, acts, virtual, time, space);
  if (time) m.timeConstraints = m.timeConstraints.filter((c) => !(picks(c) && !c.values.PermanentlyLocked));
  if (space)
    m.spaceConstraints = m.spaceConstraints.filter(
      (c) =>
        !(c.type === "ActivityPreferredRoom" && c.weight === 100 && acts.has(c.values.ActivityId as number) && !c.values.PermanentlyLocked &&
          (!virtual.has(c.values.Room as string) || ((c.values.RealRooms as string[]) ?? []).length > 0)),
    );
  return m.timeConstraints.length + m.spaceConstraints.length < before ? null : which.kind === "days" ? "No lessons on these days are locked" : "No lessons with this activity tag are locked";
}

/**
 * AdvancedLockUnlockForm::unlockAdvancedFilterWithoutTimetable (advancedlockunlockform.cpp 4150): as for an activity tag, with
 * FET's closing message when nothing was taken out.
 */
function unlockFiltered(m: FetModel, picks: (c: Constraint) => boolean, acts: Set<number>, virtual: Set<string>, time: boolean, space: boolean): string | null {
  const room = (c: Constraint) =>
    c.type === "ActivityPreferredRoom" && c.weight === 100 && acts.has(c.values.ActivityId as number) && (!virtual.has(c.values.Room as string) || ((c.values.RealRooms as string[]) ?? []).length > 0);
  const count = (list: Constraint[], f: (c: Constraint) => boolean, permanent: boolean) => list.filter((c) => f(c) && !!c.values.PermanentlyLocked === permanent).length;
  const removedTime = time ? count(m.timeConstraints, picks, false) : 0;
  const notTime = time ? count(m.timeConstraints, picks, true) : 0;
  const removedSpace = space ? count(m.spaceConstraints, room, false) : 0;
  const notSpace = space ? count(m.spaceConstraints, room, true) : 0;
  if (time) m.timeConstraints = m.timeConstraints.filter((c) => !(picks(c) && !c.values.PermanentlyLocked));
  if (space) m.spaceConstraints = m.spaceConstraints.filter((c) => !(room(c) && !c.values.PermanentlyLocked));
  if (removedTime > 0 || removedSpace > 0) return null;
  return `There were removed ${removedTime} locking time constraints and ${removedSpace} locking space constraints. There were not removed ${notTime} locking time constraints and ${notSpace} locking space constraints, because these activities were permanently locked`;
}

/**
 * AdvancedLockUnlockForm::unlockEndStudentsDay (advancedlockunlockform.cpp 1003): of the activities that end a students' day, every
 * 100% starting time with a day and an hour and every 100% room (of a virtual room, only those naming real rooms), active or not,
 * goes, except the permanently locked ones. Returns FET's closing message when nothing was taken out, as FET then adds no undo point.
 */
function unlockEndOfDay(m: FetModel, ids: number[], time: boolean, space: boolean): string | null {
  const picked = new Set(ids);
  const virtual = new Set(m.rooms.filter((r) => r.virtual).map((r) => r.name));
  const timeLockAny = (c: Constraint) =>
    time && c.type === "ActivityPreferredStartingTime" && picked.has(c.values.ActivityId as number) && c.weight === 100 && (c.values.Day as number) >= 0 && (c.values.Hour as number) >= 0;
  const roomLockAny = (c: Constraint) =>
    space && c.type === "ActivityPreferredRoom" && picked.has(c.values.ActivityId as number) && c.weight === 100 && (!virtual.has(c.values.Room as string) || ((c.values.RealRooms as string[]) ?? []).length > 0);
  let removedTime = 0;
  let removedSpace = 0;
  let notTime = 0;
  let notSpace = 0;
  const keepTime: Constraint[] = [];
  for (const c of m.timeConstraints) {
    if (timeLockAny(c) && c.values.PermanentlyLocked) notTime++;
    if (timeLockAny(c) && !c.values.PermanentlyLocked) removedTime++;
    else keepTime.push(c);
  }
  const keepSpace: Constraint[] = [];
  for (const c of m.spaceConstraints) {
    if (roomLockAny(c) && c.values.PermanentlyLocked) notSpace++;
    if (roomLockAny(c) && !c.values.PermanentlyLocked) removedSpace++;
    else keepSpace.push(c);
  }
  m.timeConstraints = keepTime;
  m.spaceConstraints = keepSpace;
  if (removedTime > 0 || removedSpace > 0) return null;
  return `There were removed ${removedTime} locking time constraints and ${removedSpace} locking space constraints. There were not removed ${notTime} locking time constraints and ${notSpace} locking space constraints, because these activities were permanently locked`;
}

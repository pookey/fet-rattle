// Locking lessons where a generated timetable put them, and moving one to another time. Locking is FET's: the "Lock" buttons of
// the timetable views. Moving is the app's own (FET's views can't move a lesson): the lesson is locked at the new time, and the next
// generation fits the rest around it.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Constraint, FetModel } from "../translator/model.js";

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

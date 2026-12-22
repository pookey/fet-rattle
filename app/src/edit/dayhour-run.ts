// Changing how many days or hours a timetable has, as FET 7.14.1 does it. Derived from FET by Liviu Lalescu, Volker Dirr and
// contributors (AGPL-3.0).
//
// DaysForm::ok (interface/daysform.cpp 327) and HoursForm::ok (hoursform.cpp 309) set the new number, then go through the time
// constraints and then the space constraints, in order: one that has a wrong day or hour (hasWrongDayOrHour) is repaired
// (repairWrongDayOrHour) if it can be (canRepairWrongDayOrHour), and removed otherwise. Constraints name days and hours by their
// position, so taking away a day in the middle moves the later ones up, as in the original. The three functions of each type
// are translated from the C++ in dayhour.ts, by tools/schema/dayhour.py.
import type { Constraint, FetModel, Slot } from "../translator/model.js";
import { DAY_HOUR } from "./dayhour.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type S = Record<string, any>;
export interface R {
  nDaysPerWeek: number;
  nHoursPerDay: number;
  nDaysPerTerm: number;
  mode: string;
}
export interface DayHour {
  /** [the C++ member, the schema field, its kind, which part of the field (0 the days, 1 the hours)] */
  members: [string, string, string, number][];
  wrong(s: S, r: R, t: DayHour): boolean;
  canRepair(s: S, r: R, t: DayHour): boolean;
  repair(s: S, r: R, t: DayHour): boolean;
}

/** The original's assert: it stops FET. Here it stops the edit, as a bug of ours or of the original, never silently. */
export function assert(x: unknown) {
  if (!x) throw new Error("A check of the original failed while changing the number of days or hours");
}

function part(v: Slot, i: number) {
  return i === 0 ? v.day : v.hour;
}

function unpack(c: Constraint, t: DayHour): S {
  const s: S = {};
  for (const [member, field, kind, i] of t.members) {
    const v = c.values[field];
    if (v === undefined) continue;
    if (kind === "Slots") s[member] = (v as Slot[]).map((x) => part(x, i));
    else if (kind === "Count") s[member] = (v as unknown[]).length;
    else if (kind === "SlotSets") s[member] = (v as Slot[][]).map((l) => l.map((x) => part(x, i)));
    else if (kind === "Slot") s[member] = part(v as Slot, i);
    else s[member] = v;
  }
  return s;
}

/** The repaired members back into the constraint's values. The days and hours of a list were filtered together. */
function pack(c: Constraint, t: DayHour, s: S) {
  const byField = new Map<string, [string, string, number][]>();
  for (const [member, field, kind, i] of t.members) {
    if (kind === "Count" || !(member in s)) continue;
    byField.set(field, [...(byField.get(field) ?? []), [member, kind, i]]);
  }
  for (const [field, ms] of byField) {
    const kind = ms[0][1];
    const of = (i: number) => s[ms.find((x) => x[2] === i)![0]];
    if (kind === "Slots") {
      const d = of(0) as number[], h = of(1) as number[];
      assert(d.length === h.length);
      c.values[field] = d.map((day, k) => ({ day, hour: h[k] }));
    } else if (kind === "SlotSets") {
      const d = of(0) as number[][], h = of(1) as number[][];
      assert(d.length === h.length);
      c.values[field] = d.map((l, k) => l.map((day, j) => ({ day, hour: h[k][j] })));
    } else if (kind === "Slot") c.values[field] = { day: of(0), hour: of(1) };
    else c.values[field] = s[ms[0][0]];
  }
}

export interface Resized {
  modified: number;
  removedTime: number;
  removedSpace: number;
}

/** One form's ok: the number of days (or of hours) is now n. Changes the model's constraints, not its names. */
export function resize(m: FetModel, what: "days" | "hours", n: number): Resized {
  const r: R = { nDaysPerWeek: m.days.length, nHoursPerDay: m.hours.length, nDaysPerTerm: m.daysPerTerm, mode: m.mode };
  if (what === "days") r.nDaysPerWeek = n;
  else r.nHoursPerDay = n;
  const out = { modified: 0, removedTime: 0, removedSpace: 0 };
  for (const space of [false, true]) {
    const list = space ? m.spaceConstraints : m.timeConstraints;
    const keep: Constraint[] = [];
    for (const c of list) {
      const t = DAY_HOUR[c.type];
      assert(t);
      const s = unpack(c, t);
      if (!t.wrong(s, r, t)) keep.push(c);
      else if (t.canRepair(s, r, t)) {
        assert(t.repair(s, r, t));
        pack(c, t, s);
        keep.push(c);
        out.modified++;
      } else if (space) out.removedSpace++;
      else out.removedTime++;
    }
    list.splice(0, list.length, ...keep);
  }
  return out;
}

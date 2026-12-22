// FET's two tools for the minimum days between the parts of split activities (Data > Time constraints):
// "Spread the activities evenly over the week" (SpreadMinDaysConstraintsFiveDaysForm::wasAccepted,
// spreadmindaysconstraintsfivedaysform.cpp 74) and "Remove redundant constraints" (RemoveRedundantForm::wasAccepted,
// removeredundantform.cpp 72). FET's confirmations become the dialog's preview.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Constraint, FetModel } from "../translator/model.js";

export interface SpreadOptions {
  /** "If 2 components are on the same day, make them consecutive"; checked in FET's dialog. */
  consecutive: boolean;
  /** Every split activity's parts at least 1 day apart, with this weight (FET's default 95). */
  weight: number;
  /** Split into 2: at least 2 days apart, with weight2. */
  two: boolean;
  weight2: number;
  /** Split into 3: not on 3 consecutive days, the isolated part (1, 2 or 3) at least 2 days from each other one. */
  three: boolean;
  weight3: number;
  isolated: 1 | 2 | 3;
}

export type SpreadPlan =
  | { ok: false; refusal: string }
  | {
      ok: true;
      /** Indices in the time constraints of the min days constraints that go. */
      removed: number[];
      added: Constraint[];
      /** Added ones that FET finds there already (it says "probable bug" and goes on). */
      skipped: Constraint[];
      /** Split activities with more parts than days, by their ids: FET warns before going on. */
      tooMany: number[][];
    };

const minDays = (ids: number[], minDays: number, weight: number, consecutive: boolean): Constraint => ({
  type: "MinDaysBetweenActivities",
  weight,
  active: true,
  comments: "",
  values: { ConsecutiveIfSameDay: consecutive, ActivityIds: ids, MinDays: minDays },
});

/** ConstraintMinDaysBetweenActivities::operator== (timeconstraint.cpp 11560): ids in order, min days, weight, consecutive. */
function same(a: Constraint, b: Constraint) {
  const x = a.values.ActivityIds as number[];
  const y = b.values.ActivityIds as number[];
  return x.length === y.length && x.every((id, i) => id === y[i]) && a.values.MinDays === b.values.MinDays && a.weight === b.weight && a.values.ConsecutiveIfSameDay === b.values.ConsecutiveIfSameDay;
}

export function planSpread(m: FetModel, o: SpreadOptions): SpreadPlan {
  const bad = (w: number) => !(w >= 0 && w <= 100);
  if (bad(o.weight)) return { ok: false, refusal: "Invalid weight (percentage) for all split activities - must be real number >=0.0 and <=100.0" };
  if (o.two && bad(o.weight2)) return { ok: false, refusal: "Invalid weight (percentage) for activities split into 2 components - must be real number >=0.0 and <=100.0" };
  if (o.three && bad(o.weight3)) return { ok: false, refusal: "Invalid weight (percentage) for activities split into 3 components - must be real number >=0.0 and <=100.0" };

  // The activities of each split activity, keyed as FET keys them: an unsplit one by its id, a split one by its group id.
  const index = new Map<number, number>();
  const parts: number[][] = [];
  for (const a of m.activities) {
    const key = a.groupId === 0 ? a.id : a.groupId;
    const k = a.groupId === 0 ? undefined : index.get(key);
    if (k === undefined) {
      index.set(key, parts.length);
      parts.push([a.id]);
    } else parts[k].push(a.id);
  }
  for (const p of parts) p.sort((x, y) => x - y);
  const group = new Map(m.activities.map((a) => [a.id, a.groupId]));
  const days = m.mode === "Mornings_Afternoons" ? Math.floor(m.days.length / 2) : m.days.length;
  const tooMany = parts.filter((p) => p.length > days);

  // The min days constraints whose activities are all parts of one split activity go, whatever their weight or "active".
  const removed: number[] = [];
  for (let i = 0; i < m.timeConstraints.length; i++) {
    const c = m.timeConstraints[i];
    if (c.type !== "MinDaysBetweenActivities") continue;
    let g = -1;
    let goes = true;
    for (const id of c.values.ActivityIds as number[]) {
      if (!group.has(id)) return { ok: false, refusal: `You found a probable bug in FET - constraint contains invalid activity id ${id}` };
      if (g === -1) g = group.get(id)!;
      else if (g !== group.get(id)) {
        goes = false;
        break;
      }
    }
    if (g === 0) goes = false;
    if (goes) removed.push(i);
  }

  const added: Constraint[] = [];
  for (const p of parts) {
    if (p.length >= 2) added.push(minDays([...p], 1, o.weight, o.consecutive));
    if (p.length === 3 && o.three) {
      const alone = o.isolated - 1;
      const others = [0, 1, 2].filter((k) => k !== alone);
      added.push(minDays([p[alone], p[others[0]]], 2, o.weight3, o.consecutive));
      added.push(minDays([p[alone], p[others[1]]], 2, o.weight3, o.consecutive));
    }
    if (p.length === 2 && o.two) added.push(minDays([p[0], p[1]], 2, o.weight2, o.consecutive));
  }
  // Rules::addTimeConstraint refuses one that is there already, among those left and those added before it.
  const gone = new Set(removed);
  const kept = m.timeConstraints.filter((c, i) => !gone.has(i) && c.type === "MinDaysBetweenActivities");
  const adding: Constraint[] = [];
  const skipped: Constraint[] = [];
  for (const c of added) {
    if ([...kept, ...adding].some((k) => same(k, c))) skipped.push(c);
    else adding.push(c);
  }
  return { ok: true, removed, added: adding, skipped, tooMany };
}

/** Removes and adds as planned. Refused when nothing changes, as FET then adds no undo point. */
export function spread(m: FetModel, o: SpreadOptions): string | null {
  const p = planSpread(m, o);
  if (!p.ok) return p.refusal;
  if (!p.removed.length && !p.added.length) return "There are no split activities to spread";
  const gone = new Set(p.removed);
  m.timeConstraints = [...m.timeConstraints.filter((_, i) => !gone.has(i)), ...p.added];
  return null;
}

type Kind = "MinDaysBetweenActivities" | "MinHalfDaysBetweenActivities";

/** Each activity's representative: the first activity, in the activities list, of the ones linked to it (a breadth-first search). */
function components(m: FetModel, links: [number, number][]) {
  const adj = new Map<number, number[]>();
  for (const [a, b] of links) {
    adj.set(a, [...(adj.get(a) ?? []), b]);
    adj.set(b, [...(adj.get(b) ?? []), a]);
  }
  const repr = new Map<number, number>();
  for (const act of m.activities) {
    if (repr.has(act.id)) continue;
    repr.set(act.id, act.id);
    const queue = [act.id];
    while (queue.length) {
      const head = queue.shift()!;
      for (const n of adj.get(head) ?? []) {
        if (!repr.has(n)) {
          repr.set(n, act.id);
          queue.push(n);
        }
      }
    }
  }
  return repr;
}

const lexLess = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i];
  return a.length < b.length;
};
const sameList = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The redundant ones of a kind: same activities (up to the linked ones), same min days, not stricter about "consecutive", and
 * not of weight 100% while a later equal one is: the older one goes (FET sorts a reversed list stably). */
function redundantOf(m: FetModel, kind: Kind, repr: Map<number, number>): Set<Constraint> {
  const list = m.timeConstraints.filter((c) => c.active && c.type === kind).reverse();
  const key = (c: Constraint) => (c.values.ActivityIds as number[]).map((id) => repr.get(id) ?? -1).sort((x, y) => x - y);
  const keys = new Map(list.map((c) => [c, key(c)]));
  list.sort((a, b) => {
    const ka = keys.get(a)!;
    const kb = keys.get(b)!;
    const eq = sameList(ka, kb);
    const da = a.values.MinDays as number;
    const db = b.values.MinDays as number;
    const less =
      lexLess(ka, kb) ||
      (eq && da < db) ||
      (eq && da === db && (a.weight as number) < (b.weight as number)) ||
      (eq && da === db && a.weight === b.weight && !a.values.ConsecutiveIfSameDay && !!b.values.ConsecutiveIfSameDay);
    if (less) return -1;
    const greater =
      lexLess(kb, ka) ||
      (eq && db < da) ||
      (eq && da === db && (b.weight as number) < (a.weight as number)) ||
      (eq && da === db && a.weight === b.weight && !b.values.ConsecutiveIfSameDay && !!a.values.ConsecutiveIfSameDay);
    return greater ? 1 : 0;
  });
  const out = new Set<Constraint>();
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i];
    const ka = keys.get(a)!;
    let contained = false;
    let with100 = false;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      const kb = keys.get(b)!;
      const eq = sameList(ka, kb) && a.values.MinDays === b.values.MinDays;
      if (eq && !(a.values.ConsecutiveIfSameDay && !b.values.ConsecutiveIfSameDay)) {
        contained = true;
        if (b.weight === 100) with100 = true;
      } else if (eq) {
        if (b.weight === 100) with100 = true;
      } else break;
    }
    if (contained && !with100) out.add(a);
  }
  return out;
}

/** Indices in the time constraints of those FET makes 0%: active, of weight above 0, and redundant. Two activities count as the
 * same for min days when 100% active constraints of same starting time, same starting day or max 0 (half) days link them; for min
 * half days, max 0 days doesn't link them (as FET has it). */
export function planRedundant(m: FetModel): number[] {
  const links1: [number, number][] = [];
  const links2: [number, number][] = [];
  for (const c of m.timeConstraints) {
    if (!c.active || c.weight !== 100) continue;
    const ids = (c.values.ActivityIds as number[] | undefined) ?? [];
    const all = c.type === "ActivitiesSameStartingTime" || c.type === "ActivitiesSameStartingDay" || (c.type === "MaxHalfDaysBetweenActivities" && c.values.MaxDays === 0);
    const first = all || (c.type === "MaxDaysBetweenActivities" && c.values.MaxDays === 0);
    for (let i = 1; i < ids.length; i++) {
      if (first) links1.push([ids[0], ids[i]]);
      if (all) links2.push([ids[0], ids[i]]);
    }
  }
  const days = redundantOf(m, "MinDaysBetweenActivities", components(m, links1));
  const half = redundantOf(m, "MinHalfDaysBetweenActivities", components(m, links2));
  const out: number[] = [];
  m.timeConstraints.forEach((c, i) => {
    if (c.active && (c.weight as number) > 0 && (days.has(c) || half.has(c))) out.push(i);
  });
  return out;
}

export function removeRedundant(m: FetModel): string | null {
  const at = planRedundant(m);
  if (!at.length) return "There are no redundant constraints of type min days or min half days between activities";
  for (const i of at) m.timeConstraints[i].weight = 0;
  return null;
}

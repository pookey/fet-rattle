// Lessons with several possible teachers, one of whom the app chooses. Asked for on FET's forum ("dynamic teachers", "automatic
// planning"): art for 12 classes, shared between two teachers, and it doesn't matter who takes which. FET can't choose: each
// activity goes to it with its teachers. So the app shares the lessons out first, and FET then places them as usual.
//
// The possible teachers are a line of the activity's comments (CHOICE_MARK and a JSON list), so that a .fet file keeps them and
// FET shows them; the teacher chosen is the activity's teacher, as FET knows it. Every lesson of a split activity has the same.
// An activity whose teachers were changed in some other way, to someone not on its list, was settled by hand: it is left alone.
//
// Sharing out is a heuristic search, whose result is checked by `problems`. It looks at each teacher alone, by constraints that
// are active and of weight 100%: whether their lessons fit in the hours that the teacher and the students both have, no two at
// once; the most hours a day and days a week; lessons that must start at the same time. Beyond those it keeps to the target
// hours, and evens out how full everyone is. A class's lessons are looked at in the same way.
// Left out: teachers and classes together, rooms, gaps and every other constraint. FET judges those, so a sharing out can still turn out not to fit, and another one be needed.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Activity, FetModel, Slot } from "../translator/model.js";
import { relatedTo } from "./activityfilter.js";

export const CHOICE_MARK = "Possible teachers, one to be chosen: ";
export const MAX_OPTIONS = 200;

// ---- the list in the comments

export function readOptions(comments: string): string[] | null {
  for (const line of comments.split("\n")) {
    if (!line.startsWith(CHOICE_MARK)) continue;
    try {
      const v: unknown = JSON.parse(line.slice(CHOICE_MARK.length));
      if (Array.isArray(v) && v.length && v.every((x) => typeof x === "string")) return [...new Set(v as string[])];
    } catch {
      // changed by hand in FET into something else: an ordinary comment
    }
  }
  return null;
}

/** The comments without the list. */
export const plainComments = (comments: string) => (readOptions(comments) ? comments.split("\n").filter((l) => !l.startsWith(CHOICE_MARK)).join("\n") : comments);

/** The comments with this list instead of the one they have; none, or an empty one, takes it away. */
export function withOptions(comments: string, options: string[] | null): string {
  const rest = plainComments(comments);
  if (!options?.length) return rest;
  return (rest ? rest + "\n" : "") + CHOICE_MARK + JSON.stringify(options);
}

/** An activity, or all the lessons of a split one, that has a list of possible teachers. */
export interface Choice {
  /** The id of the activity, or of the first lesson of a split one. */
  id: number;
  lessons: Activity[];
  options: string[];
  /** The teacher chosen, if any. */
  teacher: string | null;
  /** Given other teachers than those on its list, in FET or by another edit: not shared out. */
  byHand: boolean;
  /** The hours of its active lessons. */
  hours: number;
}

export function choices(m: FetModel): Choice[] {
  const known = new Set(m.teachers.map((t) => t.name));
  const groups = new Map<string, Activity[]>();
  for (const a of m.activities) {
    const k = a.groupId ? `g${a.groupId}` : `a${a.id}`;
    const g = groups.get(k);
    if (g) g.push(a);
    else groups.set(k, [a]);
  }
  const out: Choice[] = [];
  for (const lessons of groups.values()) {
    const options = lessons.map((a) => readOptions(a.comments)).find((x) => x)?.filter((t) => known.has(t));
    if (!options?.length) continue;
    const now = new Set(lessons.flatMap((a) => a.teachers));
    const [only] = now;
    const chosen = now.size === 1 && options.includes(only) && lessons.every((a) => a.teachers.length === 1);
    out.push({ id: lessons[0].id, lessons, options, teacher: chosen ? only : null, byHand: now.size > 0 && !chosen, hours: hoursOf(lessons) });
  }
  return out;
}

const hoursOf = (l: Activity[]) => l.reduce((n, a) => n + (a.active ? a.duration : 0), 0);

// ---- what a teacher can take

interface Rules {
  slots: number;
  /** The slots that a lesson could cover if these teachers took it, by day * hours + hour. */
  units(a: Activity, teachers?: string[]): number[];
  maxDaily(teacher: string): number;
  maxDays(teacher: string): number;
  /** Activities that must start together, as lists of ids. */
  together: number[][];
  /** For each split activity's first id, on how many days its lessons must, or should (weight under 100%), be. */
  days: Map<number, number>;
}

function rulesOf(m: FetModel): Rules {
  const nh = m.hours.length;
  const nd = m.days.length;
  const related = relatedTo(m);
  const hard = m.timeConstraints.filter((c) => c.active && c.weight === 100);
  const at = (s: Slot) => s.day * nh + s.hour;
  const breaks = new Set(hard.filter((c) => c.type === "BreakTimes").flatMap((c) => (c.values.Slots as Slot[]).map(at)));
  const slotRules = hard
    .filter((c) => /NotAvailableTimes$|Preferred(TimeSlots|StartingTimes|StartingTime|Day)$/.test(c.type) && !/^Room/.test(c.type))
    .map((c) => ({ c, set: new Set(((c.values.Slots as Slot[] | undefined) ?? []).map(at)) }));
  const memo = new Map<string, number[]>();
  const units = (a: Activity, teachers = a.teachers) => {
    const k = `${a.id} ${teachers.join("\n")}`;
    const known = memo.get(k);
    if (known) return known;
    const as = { ...a, teachers };
    const mine = slotRules.filter((r) => related(r.c, as));
    const ok = new Set<number>();
    for (let d = 0; d < nd; d++)
      for (let h = 0; h + a.duration <= nh; h++) {
        const start = d * nh + h;
        const covered = Array.from({ length: a.duration }, (_, i) => start + i);
        if (covered.some((x) => breaks.has(x))) continue;
        const fits = mine.every(({ c, set }) => {
          if (c.type.endsWith("NotAvailableTimes")) return !covered.some((x) => set.has(x));
          if (c.type.endsWith("PreferredTimeSlots")) return covered.every((x) => set.has(x));
          if (c.type.endsWith("PreferredStartingTimes")) return set.has(start);
          const day = c.values.Day as number;
          const hour = c.type === "ActivityPreferredStartingTime" ? (c.values.Hour as number) : -1;
          return (day < 0 || day === d) && (hour < 0 || hour === h);
        });
        if (fits) for (const x of covered) ok.add(x);
      }
    const list = [...ok];
    memo.set(k, list);
    return list;
  };
  // In the mornings-afternoons mode these two count half days in some cases and real days in others, so they are left to FET.
  const limit = (one: string, all: string, field: string) => {
    const least = new Map<string, number>();
    let every = Infinity;
    if (m.mode !== "Mornings_Afternoons")
      for (const c of hard) {
        const n = c.values[field] as number;
        if (c.type === all) every = Math.min(every, n);
        else if (c.type === one) least.set(c.values.Teacher as string, Math.min(n, least.get(c.values.Teacher as string) ?? Infinity));
      }
    return (t: string) => Math.min(every, least.get(t) ?? Infinity);
  };
  const days = new Map<number, number>();
  const byId = new Map(m.activities.map((a) => [a.id, a]));
  for (const c of m.timeConstraints)
    if (c.active && c.type === "MinDaysBetweenActivities" && (c.values.MinDays as number) > 0 && Number(c.weight) >= 50) {
      const ids = (c.values.ActivityIds as number[]).filter((id) => byId.get(id)?.active);
      const first = byId.get(ids[0])?.groupId;
      if (first && ids.every((id) => byId.get(id)!.groupId === first)) days.set(first, Math.max(days.get(first) ?? 0, ids.length));
    }
  return {
    slots: nd * nh,
    units,
    maxDaily: limit("TeacherMaxHoursDaily", "TeachersMaxHoursDaily", "MaxHoursDaily"),
    maxDays: limit("TeacherMaxDaysPerWeek", "TeachersMaxDaysPerWeek", "MaxDaysPerWeek"),
    together: hard.filter((c) => c.type === "ActivitiesSameStartingTime").map((c) => c.values.ActivityIds as number[]),
    days,
  };
}

/** Lessons with the slots each could cover. */
type Need = { hours: number; units: number[] };

/** How many hours of these lessons, no two of which can be at once, have no place, at the least: each hour needs a slot of its own
 * among those its lesson can cover (a largest matching, by augmenting paths), and a teacher's days have limits. More than 0
 * proves that they don't fit. */
function short(r: Rules, nh: number, lessons: Need[], daily = Infinity, most = Infinity): number {
  const by = new Int32Array(r.slots).fill(-1);
  const hours: number[][] = [];
  for (const a of lessons) for (let i = 0; i < a.hours; i++) hours.push(a.units);
  const seen = new Int32Array(r.slots).fill(-1);
  const place = (u: number, round: number): boolean => {
    for (const s of hours[u]) {
      if (seen[s] === round) continue;
      seen[s] = round;
      if (by[s] < 0 || place(by[s], round)) {
        by[s] = u;
        return true;
      }
    }
    return false;
  };
  let left = 0;
  for (let u = 0; u < hours.length; u++) if (!place(u, u)) left++;
  if (daily < Infinity || most < Infinity) {
    const open = new Set(hours.flat());
    const perDay = new Map<number, number>();
    for (const s of open) perDay.set(Math.floor(s / nh), (perDay.get(Math.floor(s / nh)) ?? 0) + 1);
    const room = [...perDay.values()].map((n) => Math.min(n, daily)).sort((a, b) => b - a).slice(0, most === Infinity ? undefined : most);
    left = Math.max(left, hours.length - room.reduce((x, y) => x + y, 0));
  }
  return left;
}

/** The lessons of each subgroup, or set with nothing below it, among those with a lesson being shared out; each list once. */
function classesOf(m: FetModel, shared: Map<number, number>): Activity[][] {
  const below = new Map(m.studentsSets.map((s) => [s.name, s.below]));
  const memo = new Map<string, string[]>();
  const leaves = (name: string): string[] => {
    let l = memo.get(name);
    if (!l) memo.set(name, (l = below.get(name)?.length ? [...new Set(below.get(name)!.flatMap(leaves))] : [name]));
    return l;
  };
  const by = new Map<string, Activity[]>();
  for (const a of m.activities) {
    if (!a.active) continue;
    for (const s of new Set(a.students.flatMap(leaves))) {
      const l = by.get(s);
      if (l) l.push(a);
      else by.set(s, [a]);
    }
  }
  const out = new Map<string, Activity[]>();
  for (const l of by.values()) if (l.some((a) => shared.has(a.id))) out.set(l.map((a) => a.id).join(), l);
  return [...out.values()];
}

// ---- sharing out

export interface ShareRequest {
  /** Share out every lesson with a list again, not only those without a teacher. */
  again: boolean;
  /** Another number gives another sharing out, where there is more than one as good. */
  seed: number;
  /** Lessons and teachers to keep apart if possible: those FET couldn't place the last time. */
  avoid?: { id: number; teacher: string }[];
  /** Stop improving after this many milliseconds, where someone waits for the answer. Without it, the same request always gives
   * the same sharing out. */
  maxMs?: number;
}

export interface Load {
  teacher: string;
  target: number;
  before: number;
  after: number;
}

export interface Shared {
  /** Every choice that was shared out, or tried: its teacher, or null when none of its teachers has room. */
  given: { id: number; teacher: string | null; was: string | null }[];
  loads: Load[];
  problems: string[];
}

/** xorshift32: the same seed gives the same sharing out. */
function randomOf(seed: number) {
  let x = (Math.imul(seed + 1, 2654435761) ^ 0x9e3779b9) | 0 || 1;
  return (n: number) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) % n;
  };
}

const UNFIT = 1e9;
const SAME_TIME = 1e8;
const CLASS = 1e7;
const AVOID = 1e6;
const DAYS = 1e5;
const OVER = 1e4;

export function shareOut(m: FetModel, req: ShareRequest): Shared {
  const all = choices(m).filter((c) => !c.byHand && c.hours > 0);
  const mine = all.filter((c) => req.again || c.teacher === null);
  const free = new Set(mine.flatMap((c) => c.lessons.map((a) => a.id)));
  const rnd = randomOf(req.seed);
  const r = rulesOf(m);
  const nh = m.hours.length;
  const names = [...new Set(mine.flatMap((c) => c.options))];
  const at = new Map(names.map((n, i) => [n, i]));
  const target = names.map((n) => m.teachers.find((t) => t.name === n)!.target);
  const fixed = names.map((n) => m.activities.filter((a) => a.active && !free.has(a.id) && a.teachers.includes(n)));
  const active = mine.map((c) => c.lessons.filter((a) => a.active));
  const size = names.map((n, i) => target[i] || Math.max(1, new Set(mine.flatMap((c, k) => (c.options.includes(n) ? active[k].flatMap((a) => r.units(a, [n])) : []))).size));

  // Lessons that must start together can't have the same teacher.
  const groupOf = new Map<number, number>();
  active.forEach((l, k) => l.forEach((a) => groupOf.set(a.id, k)));
  const clash: Set<number>[] = mine.map(() => new Set());
  const barred: Set<string>[] = mine.map(() => new Set());
  const byId = new Map(m.activities.map((a) => [a.id, a]));
  for (const ids of r.together)
    for (const x of ids) {
      const k = groupOf.get(x);
      if (k === undefined) continue;
      for (const y of ids) {
        if (y === x || !byId.get(y)?.active) continue;
        const j = groupOf.get(y);
        if (j === undefined) for (const t of byId.get(y)!.teachers) barred[k].add(t);
        else if (j !== k) clash[k].add(j);
      }
    }
  const avoid = new Set((req.avoid ?? []).map((x) => `${x.id} ${x.teacher}`));
  // What a lesson costs with a teacher, whatever else the teacher has.
  const alone = mine.map((c, k) =>
    c.options.map((t) => {
      let cost = barred[k].has(t) ? SAME_TIME : 0;
      if (c.lessons.some((a) => avoid.has(`${a.id} ${t}`))) cost += AVOID;
      const need = r.days.get(c.lessons[0].groupId) ?? 0;
      if (need > 1) {
        const days = new Set(active[k].flatMap((a) => r.units(a, [t]).map((s) => Math.floor(s / nh)))).size;
        cost += DAYS * Math.max(0, need - Math.min(days, r.maxDays(t)));
      }
      return cost;
    }),
  );

  const has: Set<number>[] = names.map(() => new Set());
  const load = fixed.map(hoursOf);
  const teacherOf = mine.map(() => -1); // the index of an option
  const loadCost = (t: number, l: number) => (target[t] ? OVER * Math.max(0, l - target[t]) : 0) + (100 * l * l) / size[t];
  const need = (a: Activity, teachers?: string[]): Need => ({ hours: a.duration, units: r.units(a, teachers) });
  const fixedNeed = fixed.map((l) => l.map((a) => need(a)));
  const fitCost = (t: number, set: Iterable<number>) => UNFIT * short(r, nh, [...fixedNeed[t], ...[...set].flatMap((k) => active[k].map((a) => need(a, [names[t]])))], r.maxDaily(names[t]), r.maxDays(names[t]));
  const fits = names.map((_, t) => fitCost(t, []));
  const clashCost = (k: number, set: Set<number>) => {
    let n = 0;
    for (const j of clash[k]) if (set.has(j)) n++;
    return n * SAME_TIME;
  };
  const put = (k: number, o: number) => {
    const t = at.get(mine[k].options[o])!;
    has[t].add(k);
    load[t] += mine[k].hours;
    teacherOf[k] = o;
    fits[t] = fitCost(t, has[t]);
  };
  const take = (k: number) => {
    const t = at.get(mine[k].options[teacherOf[k]])!;
    has[t].delete(k);
    load[t] -= mine[k].hours;
    fits[t] = fitCost(t, has[t]);
    teacherOf[k] = -1;
  };

  // First the lessons with the fewest teachers to choose from, the longest first, each to whoever it costs least.
  const order = mine.map((_, k) => ({ k, n: mine[k].options.length, h: mine[k].hours, x: rnd(1 << 30) })).sort((a, b) => a.n - b.n || b.h - a.h || a.x - b.x);
  for (const { k } of order) {
    let first = 0;
    let least = Infinity;
    mine[k].options.forEach((name, o) => {
      const t = at.get(name)!;
      const cost = alone[k][o] + clashCost(k, has[t]) + loadCost(t, load[t] + mine[k].hours) - loadCost(t, load[t]) + fitCost(t, [...has[t], k]) - fits[t];
      if (cost < least) (first = o), (least = cost);
    });
    put(k, first);
  }

  // The classes: a class's lessons can't be at once either, so its hours too must have a place, given who teaches each lesson.
  const classes = classesOf(m, groupOf);
  const touches: number[][] = mine.map(() => []);
  classes.forEach((c, i) => new Set(c.flatMap((a) => groupOf.get(a.id) ?? [])).forEach((k) => touches[k].push(i)));
  const classCost = (i: number, now: (k: number) => number) =>
    CLASS * short(r, nh, classes[i].map((a) => {
      const k = groupOf.get(a.id);
      return k === undefined ? need(a) : need(a, [mine[k].options[now(k)]]);
    }));
  const classFits = classes.map((_, i) => classCost(i, (k) => teacherOf[k]));

  // Then give one lesson to someone else, or swap two teachers' lessons: whenever that costs no more, and at first sometimes when
  // it costs a little more, less and less (simulated annealing), to get out of dead ends. The best found is kept.
  const can = mine.map((_, k) => k).filter((k) => mine[k].options.length > 1);
  const tries = can.length ? Math.min(40000, 400 * can.length) : 0;
  const inTrouble = (k: number) => {
    const t = at.get(mine[k].options[teacherOf[k]])!;
    return fits[t] > 0 || (target[t] > 0 && load[t] > target[t]) || alone[k][teacherOf[k]] > 0 || touches[k].some((i) => classFits[i] > 0);
  };
  let total = 0; // compared with the start
  let best = 0;
  let kept = [...teacherOf];
  const started = Date.now();
  for (let i = 0; i < tries; i++) {
    const past = req.maxMs ? (Date.now() - started) / req.maxMs : 0;
    if (past >= 1) break;
    let k = can[rnd(can.length)];
    if (rnd(2)) for (let n = 0; n < 8 && !inTrouble(k); n++) k = can[rnd(can.length)];
    const heat = 3000 * (1 - Math.max(past, i / tries)) ** 3;
    const most = -heat * Math.log((rnd(1 << 20) + 1) / (1 << 20)) + 1e-9;
    const o = rnd(mine[k].options.length);
    const from = teacherOf[k];
    if (o === from) continue;
    const s = at.get(mine[k].options[from])!;
    const t = at.get(mine[k].options[o])!;
    let j = -1;
    let back = -1;
    if (rnd(2) && has[t].size) {
      j = [...has[t]][rnd(has[t].size)];
      back = mine[j].options.indexOf(names[s]);
      if (back < 0) continue;
    }
    const dh = mine[k].hours - (j < 0 ? 0 : mine[j].hours);
    const a = new Set(has[s]);
    const b = new Set(has[t]);
    a.delete(k);
    if (j >= 0) (b.delete(j), a.add(j));
    let d = alone[k][o] - alone[k][from] + clashCost(k, b) - clashCost(k, has[s]) + loadCost(s, load[s] - dh) - loadCost(s, load[s]) + loadCost(t, load[t] + dh) - loadCost(t, load[t]);
    if (j >= 0) d += alone[j][back] - alone[j][teacherOf[j]] + clashCost(j, a) - clashCost(j, has[t]);
    const touched = [...new Set(j < 0 ? touches[k] : [...touches[k], ...touches[j]])];
    const classesNow = touched.reduce((n, x) => n + classFits[x], 0);
    if (d - fits[s] - fits[t] - classesNow > most) continue; // no better even if everything fits
    b.add(k);
    const fs = fitCost(s, a);
    const ft = fitCost(t, b);
    d += fs + ft - fits[s] - fits[t];
    if (d - classesNow > most) continue;
    const then = touched.map((x) => classCost(x, (q) => (q === k ? o : q === j ? back : teacherOf[q])));
    d += then.reduce((n, x) => n + x, 0) - classesNow;
    if (d > most) continue;
    touched.forEach((x, n) => (classFits[x] = then[n]));
    has[s] = a;
    has[t] = b;
    load[s] -= dh;
    load[t] += dh;
    fits[s] = fs;
    fits[t] = ft;
    teacherOf[k] = o;
    if (j >= 0) teacherOf[j] = back;
    total += d;
    if (total < best - 1e-6) (best = total), (kept = [...teacherOf]);
  }
  has.forEach((x) => x.clear());
  fixed.forEach((l, t) => (load[t] = hoursOf(l)));
  kept.forEach((o, k) => put(k, o));

  // What nobody has room for stays without a teacher, rather than make a timetable impossible.
  names.forEach((_, t) => {
    for (const k of [...has[t]].sort((x, y) => mine[y].hours - mine[x].hours)) {
      if (alone[k][teacherOf[k]] >= SAME_TIME || clashCost(k, has[t]) || (fits[t] && fitCost(t, [...has[t]].filter((x) => x !== k)) < fits[t])) take(k);
    }
  });

  const given = mine.map((c, k) => ({ id: c.id, teacher: teacherOf[k] < 0 ? null : c.options[teacherOf[k]], was: c.teacher }));
  const copy = give(m, given);
  return { given, loads: loads(m, copy, new Set(all.flatMap((c) => c.options))), problems: problems(copy) };
}

function loads(m: FetModel, after: FetModel, of: Set<string>): Load[] {
  const sum = (x: FetModel, t: string) => hoursOf(x.activities.filter((a) => a.teachers.includes(t)));
  return m.teachers.filter((t) => of.has(t.name)).map((t) => ({ teacher: t.name, target: t.target, before: sum(m, t.name), after: sum(after, t.name) }));
}

/** The model with these lessons given to these teachers. The model given is not changed. */
export function give(m: FetModel, given: { id: number; teacher: string | null }[]): FetModel {
  const to = new Map(given.map((g) => [g.id, g.teacher]));
  const ids = new Map<number, string | null>();
  for (const c of choices(m)) if (to.has(c.id)) for (const a of c.lessons) ids.set(a.id, to.get(c.id)!);
  return { ...m, activities: m.activities.map((a) => (ids.has(a.id) ? { ...a, teachers: ids.get(a.id) === null ? [] : [ids.get(a.id)!] } : a)) };
}

/** What is wrong with the teachers as they are, among the lessons with a list: checked apart from the search that shares out. */
export function problems(m: FetModel): string[] {
  const out: string[] = [];
  const list = choices(m).filter((c) => !c.byHand && c.hours > 0);
  const none = list.filter((c) => c.teacher === null);
  if (none.length) out.push(none.length === 1 ? "1 lesson has no teacher yet" : `${none.length} lessons have no teacher yet`);
  const r = rulesOf(m);
  const acts = m.activities.filter((a) => a.active);
  const byId = new Map(acts.map((a) => [a.id, a]));
  for (const name of new Set(list.flatMap((c) => (c.teacher === null ? [] : [c.teacher])))) {
    const t = m.teachers.find((x) => x.name === name)!;
    const its = acts.filter((a) => a.teachers.includes(name));
    const over = short(r, m.hours.length, its.map((a) => ({ hours: a.duration, units: r.units(a) })), r.maxDaily(name), r.maxDays(name));
    if (over) out.push(`${name} can't fit ${over === 1 ? "1 hour" : `${over} hours`} of their lessons into the times they are free`);
    const hours = hoursOf(its);
    if (t.target && hours > t.target) out.push(`${name} has ${hours} hours, over their target of ${t.target}`);
    if (r.together.some((ids) => ids.filter((id) => byId.get(id)?.teachers.includes(name)).length > 1)) out.push(`${name} has lessons that must start at the same time`);
  }
  return out;
}

// ---- edits

/** Gives these lessons, with the other lessons of the split activities they are part of, this list of possible teachers; an empty
 * one takes the list away and leaves the teacher. A lesson whose teacher isn't on the new list is left without one, to be shared
 * out. Returns why not, or null. */
export function setOptions(m: FetModel, ids: number[], options: string[]): string | null {
  const problem = optionsProblem(m, options);
  if (problem) return problem;
  const byId = new Map(m.activities.map((a) => [a.id, a]));
  const groups = new Set<number>();
  const alone = new Set<number>();
  for (const id of ids) {
    const a = byId.get(id);
    if (!a) return "Invalid selected activity";
    if (a.groupId) groups.add(a.groupId);
    else alone.add(id);
  }
  for (const a of m.activities)
    if (alone.has(a.id) || groups.has(a.groupId)) {
      a.comments = withOptions(a.comments, options);
      if (options.length) a.teachers = keepIf(a.teachers, options);
    }
  return null;
}

/** The teachers of a lesson that now has this list: the one it had if that is on the list, otherwise none yet. */
export const keepIf = (teachers: string[], options: string[]) => (teachers.length === 1 && options.includes(teachers[0]) ? teachers : []);

export function optionsProblem(m: FetModel, options: string[]): string | null {
  if (!options.length) return null;
  if (new Set(options).size !== options.length) return "A teacher is on the list twice";
  if (options.length < 2) return "Choose at least two possible teachers";
  if (options.length > MAX_OPTIONS) return `At most ${MAX_OPTIONS} possible teachers`;
  const known = new Set(m.teachers.map((t) => t.name));
  const bad = options.find((t) => !known.has(t));
  return bad === undefined ? null : `Invalid teacher ${bad}`;
}

/** Why these lessons can't be given to these teachers, or null. */
export function givenProblem(m: FetModel, given: { id: number; teacher: string | null }[]): string | null {
  const by = new Map(choices(m).map((c) => [c.id, c]));
  const seen = new Set<number>();
  for (const g of given) {
    const c = by.get(g.id);
    if (!c || c.byHand) return `Activity ${g.id} has no list of possible teachers any more`;
    if (seen.has(g.id)) return `Activity ${g.id} is given twice`;
    seen.add(g.id);
    if (g.teacher !== null && !c.options.includes(g.teacher)) return `${g.teacher} isn't one of the possible teachers of activity ${g.id}`;
  }
  return null;
}

/** What giving these lessons to these teachers would do, for a sharing out changed by hand. */
export function evaluate(m: FetModel, given: { id: number; teacher: string | null }[]): Shared {
  const list = choices(m);
  const was = new Map(list.map((c) => [c.id, c.teacher]));
  const after = give(m, given);
  return { given: given.map((g) => ({ ...g, was: was.get(g.id) ?? null })), loads: loads(m, after, new Set(list.filter((c) => !c.byHand).flatMap((c) => c.options))), problems: problems(after) };
}

/** A teacher's new name, or null for a teacher who is removed, in every list. */
export function changeInOptions(m: FetModel, old: string, name: string | null) {
  for (const a of m.activities) {
    const list = readOptions(a.comments);
    if (list?.includes(old)) a.comments = withOptions(a.comments, name === null ? list.filter((t) => t !== old) : list.map((t) => (t === old ? name : t)));
  }
}

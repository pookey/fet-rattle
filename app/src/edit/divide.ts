// Dividing a year into groups and subgroups by categories: FET's "Divide year" dialog, SplitYearForm::ok (splityearform.cpp 386)
// and Rules::removeYearPointerAfterSplit (rules.cpp 9795). Each category is a list of divisions; a group per division is named
// year+separator+division, and a subgroup per combination of one division of each category (two or more categories) is in the group
// of each of its divisions. With "first category is permanent" and three or more categories, there are also groups of a division
// of the first category with one of another, such as "year a x", holding their subgroups.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel, StudentsSet } from "../translator/model.js";
import { renumber, updateActivitiesWhenRemoving, updateConstraints } from "./remove.js";

/** timetable_defs.h MAX_TOTAL_SUBGROUPS; splityearform.h MAX_SUBGROUPS_PER_YEAR is the same, MAX_CATEGORIES 14. */
export const MAX_TOTAL_SUBGROUPS = 30000;
export const MAX_CATEGORIES = 14;

export interface Division {
  year: string;
  categories: string[][];
  separator: string;
  permanent: boolean;
}

/** What dividing would make, or FET's message for why it can't, and what FET asks before it divides. */
export type Plan =
  | { ok: false; refusal: string }
  | {
      ok: true;
      groups: string[];
      /** Each subgroup with the groups it goes in, in FET's order of adding. */
      subgroups: { name: string; groups: string[] }[];
      /** Groups and subgroups of the year that won't exist any more, in the year's order. */
      gone: { groups: string[]; subgroups: string[] };
      /** FET's questions before dividing: many categories, too many subgroups in all. */
      warnings: string[];
    };

/** Every tuple of one division of each category, the last category changing fastest (Knuth TAOCP 4A 7.2.1.1, as FET has it). */
function tuples(cats: string[][]): number[][] {
  const out: number[][] = [];
  const n = cats.length;
  const b = new Array<number>(n).fill(0);
  for (;;) {
    out.push([...b]);
    let i = n - 1;
    while (i >= 0 && b[i] >= cats[i].length - 1) i--;
    if (i < 0) break;
    b[i]++;
    for (let k = i + 1; k < n; k++) b[k] = 0;
  }
  return out;
}

export function plan(m: FetModel, d: Division): Plan {
  const sets = new Map(m.studentsSets.map((s) => [s.name, s]));
  const y = sets.get(d.year);
  if (!y || y.level !== 0 || !m.years.includes(d.year)) return { ok: false, refusal: "Invalid selected year" };
  const cats = d.categories;
  const n = cats.length;
  if (n > MAX_CATEGORIES) return { ok: false, refusal: `The number of categories is at most ${MAX_CATEGORIES}` };
  const warnings: string[] = [];
  if (n > 4)
    warnings.push(`You want to divide the year into ${n} categories. The recommended number of categories is 2, 3 or at most 4 (to ensure that solving the timetable will be quick and feasible). Are you sure?`);
  let product = 1;
  for (let i = 0; i < n; i++) {
    product *= cats[i].length;
    if (product > MAX_TOTAL_SUBGROUPS)
      return { ok: false, refusal: `The current number of subgroups for this year is too large (the maximum allowed value is ${MAX_TOTAL_SUBGROUPS}, but computing up to category ${i + 1} gives ${product} subgroups)` };
  }
  if (product === 0) return { ok: false, refusal: "Each category must contain at least one division" };

  // The other years' subgroups, or their groups or the years themselves where they have none ("suggested by Volker Dirr").
  const leaves = new Set<string>();
  for (const yn of m.years) {
    if (yn === d.year) continue;
    const gs = sets.get(yn)!.below;
    if (!gs.length) leaves.add(yn);
    for (const g of gs) {
      const ss = sets.get(g)?.below ?? [];
      if (!ss.length) leaves.add(g);
      for (const s of ss) leaves.add(s);
    }
  }
  const total = leaves.size + product;
  if (total > MAX_TOTAL_SUBGROUPS)
    warnings.push(`Please note that the current configuration will lead you to ${total} total number of subgroups. The file format supports any number of students sets, but for the timetable generation to be possible the maximum allowed total number of subgroups is ${MAX_TOTAL_SUBGROUPS}.\n\nAre you sure you want to continue?`);

  const seen = new Set<string>();
  for (let i = 0; i < n; i++)
    for (let j = 0; j < cats[i].length; j++) {
      const ts = cats[i][j];
      if (seen.has(ts)) return { ok: false, refusal: `Duplicate names not allowed (${ts} appears a second time in category number ${i + 1}, division number ${j + 1}).` };
      if (ts === "") return { ok: false, refusal: `Empty names not allowed (the entry in category number ${i + 1}, division number ${j + 1} has an empty name).` };
      seen.add(ts);
    }

  // The names taken: every year, and the groups and subgroups of the other years.
  const taken = new Set<string>(m.years);
  for (const yn of m.years) {
    if (yn === d.year) continue;
    for (const g of sets.get(yn)!.below) {
      taken.add(g);
      for (const s of sets.get(g)?.below ?? []) taken.add(s);
    }
  }
  const sep = d.separator;
  const name = (...parts: string[]) => [d.year, ...parts].join(sep);
  const crossed = d.permanent && n >= 3;
  // The groups in FET's order: each of the first category's (each followed by its crossed groups), then the other categories'.
  const groups: string[] = [];
  for (const a of n > 0 ? cats[0] : []) {
    groups.push(name(a));
    if (crossed) for (let i = 1; i < n; i++) for (const x of cats[i]) groups.push(name(a, x));
  }
  for (let i = 1; i < n; i++) for (const x of cats[i]) groups.push(name(x));
  const all = n >= 2 ? tuples(cats) : [];
  const subgroups = all.map((t) => ({ name: name(...t.map((b, i) => cats[i][b])), groups: t.map((b, i) => name(cats[i][b])) }));
  if (crossed) for (let k = 0; k < all.length; k++) for (let i = 1; i < n; i++) subgroups[k].groups.push(name(cats[0][all[k][0]], cats[i][all[k][i]]));

  // Taken names, in FET's order of checking: the first category's groups, the crossed ones, the other categories', the subgroups.
  const TAKEN = (what: string, x: string) => ({ ok: false as const, refusal: `Cannot add ${what} ${x}, because a set with the same name exists. Please choose another name or remove the old set` });
  for (const a of n > 0 ? cats[0] : []) if (taken.has(name(a))) return TAKEN("group", name(a));
  if (crossed) for (const a of cats[0]) for (let i = 1; i < n; i++) for (const x of cats[i]) if (taken.has(name(a, x))) return TAKEN("group", name(a, x));
  for (let i = 1; i < n; i++) for (const x of cats[i]) if (taken.has(name(x))) return TAKEN("group", name(x));
  for (const sg of subgroups) if (taken.has(sg.name)) return TAKEN("subgroup", sg.name);
  // Names made twice, in the order of the groups, then the subgroups.
  const fresh = new Set<string>();
  for (const g of groups) {
    if (fresh.has(g)) return { ok: false, refusal: `Cannot add the group ${g}, because it would have the same name as another set in this same year. Please review your divisions' names and consider that each final group and subgroup must have different names.` };
    fresh.add(g);
  }
  for (const s of subgroups) {
    if (fresh.has(s.name)) return { ok: false, refusal: `Cannot add the subgroup ${s.name}, because it would have the same name as another set in this same year. Please review your divisions' names and consider that each final group and subgroup must have different names.` };
    fresh.add(s.name);
  }

  // What the year had that no year will have: not taken by another year, and not made again.
  const gone = { groups: [] as string[], subgroups: [] as string[] };
  const listed = new Set<string>();
  for (const g of y.below) {
    if (!taken.has(g) && !fresh.has(g) && !listed.has(g)) {
      listed.add(g);
      gone.groups.push(g);
    }
    for (const s of sets.get(g)?.below ?? []) {
      if (!taken.has(s) && !fresh.has(s) && !listed.has(s)) {
        listed.add(s);
        gone.subgroups.push(s);
      }
    }
  }
  return { ok: true, groups, subgroups, gone, warnings };
}

/**
 * Divides the year as planned. The new groups and subgroups are new sets (StudentsGroup and StudentsSubgroup's constructors): they
 * keep only the number of students of an old set of the year with the same name, not its long name, code or comments. The year
 * keeps its own details. Then the old sets that no year has go from the activities, the activities left without students go, and so
 * do the constraints that name what is gone.
 */
export function divideYear(m: FetModel, d: Division): string | null {
  const p = plan(m, d);
  if (!p.ok) return p.refusal;
  const sets = new Map(m.studentsSets.map((s) => [s.name, s]));
  const y = sets.get(d.year)!;
  const numbers = new Map<string, number>();
  for (const g of y.below) {
    numbers.set(g, sets.get(g)!.number);
    for (const s of sets.get(g)!.below) numbers.set(s, sets.get(s)!.number);
  }
  // The sets another year reaches stay as they are; the rest of this year's are replaced.
  const kept = new Set<string>();
  for (const yn of m.years) {
    if (yn === d.year) continue;
    kept.add(yn);
    for (const g of sets.get(yn)!.below) {
      kept.add(g);
      for (const s of sets.get(g)?.below ?? []) kept.add(s);
    }
  }
  const made = (name: string, level: 1 | 2): StudentsSet => ({ name, longName: "", code: "", comments: "", level, number: numbers.get(name) ?? 0, below: [], categories: [], permanent: false, separator: " " });
  const fresh = new Map<string, StudentsSet>();
  for (const g of p.groups) fresh.set(g, made(g, 1));
  for (const s of p.subgroups) {
    const sub = made(s.name, 2);
    fresh.set(s.name, sub);
    for (const g of s.groups) fresh.get(g)!.below.push(s.name);
  }
  m.studentsSets = [...m.studentsSets.filter((s) => s.name === d.year || kept.has(s.name)), ...fresh.values()];
  y.below = [...p.groups];
  y.categories = d.categories.map((c) => [...c]);
  y.permanent = d.permanent;
  y.separator = d.categories.length > 0 ? d.separator : " ";
  renumber(m);
  const removed = new Set([...p.gone.groups, ...p.gone.subgroups]);
  updateActivitiesWhenRemoving(m, removed);
  if (removed.size) updateConstraints(m);
  return null;
}

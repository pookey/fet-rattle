// What differs between two revisions of a timetable: entities by name, activities by id, constraints by FET's own description.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { contextOf, shortDescription } from "../translator/describe.js";
import type { FetModel } from "../translator/model.js";

export interface SectionDiff {
  section: string;
  added: string[];
  removed: string[];
  changed: string[];
}

function byKey<T>(section: string, a: T[], b: T[], key: (x: T) => string): SectionDiff {
  const before = new Map(a.map((x) => [key(x), JSON.stringify(x)]));
  const after = new Map(b.map((x) => [key(x), JSON.stringify(x)]));
  const d: SectionDiff = { section, added: [], removed: [], changed: [] };
  for (const [k, v] of after) {
    if (!before.has(k)) d.added.push(k);
    else if (before.get(k) !== v) d.changed.push(k);
  }
  for (const k of before.keys()) if (!after.has(k)) d.removed.push(k);
  return d;
}

/** Constraints have no name: they are matched by their description, counted, so that two alike are two. A changed one shows as one
 * removed and one added. */
function constraints(section: string, a: FetModel, b: FetModel, space: boolean): SectionDiff {
  const describe = (m: FetModel) => {
    const ctx = contextOf(m);
    const counts = new Map<string, number>();
    for (const c of space ? m.spaceConstraints : m.timeConstraints) {
      const t = shortDescription(ctx, c) + (c.active ? "" : " (inactive)");
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return counts;
  };
  const before = describe(a);
  const after = describe(b);
  const d: SectionDiff = { section, added: [], removed: [], changed: [] };
  for (const [t, n] of after) for (let i = before.get(t) ?? 0; i < n; i++) d.added.push(t);
  for (const [t, n] of before) for (let i = after.get(t) ?? 0; i < n; i++) d.removed.push(t);
  return d;
}

export function compareModels(a: FetModel, b: FetModel): SectionDiff[] {
  const general: SectionDiff = { section: "General", added: [], removed: [], changed: [] };
  for (const k of ["mode", "institution", "comments", "terms", "daysPerTerm"] as const) if (a[k] !== b[k]) general.changed.push(k);
  for (const k of ["days", "hours", "realDays", "realHours"] as const) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) general.changed.push(k);
  const out = [
    general,
    byKey("Subjects", a.subjects, b.subjects, (x) => x.name),
    byKey("Activity tags", a.activityTags, b.activityTags, (x) => x.name),
    byKey("Teachers", a.teachers, b.teachers, (x) => x.name),
    byKey("Students", a.studentsSets, b.studentsSets, (x) => x.name),
    byKey("Buildings", a.buildings, b.buildings, (x) => x.name),
    byKey("Rooms", a.rooms, b.rooms, (x) => x.name),
    byKey("Activities", a.activities, b.activities, (x) => `Activity ${x.id}`),
    constraints("Time constraints", a, b, false),
    constraints("Space constraints", a, b, true),
  ];
  if (JSON.stringify(a.years) !== JSON.stringify(b.years) && !out[4].added.length && !out[4].removed.length) out[4].changed.push("the order of the years");
  return out.filter((d) => d.added.length || d.removed.length || d.changed.length);
}

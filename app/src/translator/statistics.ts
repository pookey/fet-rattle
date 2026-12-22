// FET's statistics: how many active activities, and how many hours, each teacher, students set and subject has. A port of
// TeachersStatisticsForm, StudentsStatisticsForm and SubjectsStatisticsForm (src/interface/*statisticsform.cpp), which the
// app shows before generating, to check the data.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Activity, FetModel } from "./model.js";

export interface Count {
  name: string;
  activities: number;
  hours: number;
}

const count = (name: string, acts: Iterable<Activity>): Count => {
  let activities = 0;
  let hours = 0;
  for (const a of acts) {
    activities++;
    hours += a.duration;
  }
  return { name, activities, hours };
};

/** TeachersStatisticsForm's constructor: each teacher's active activities and their durations, with the target number of hours. */
export function teacherStats(m: FetModel): (Count & { target: number })[] {
  const out: (Count & { target: number })[] = [];
  for (const t of m.teachers) out.push({ ...count(t.name, m.activities.filter((a) => a.active && a.teachers.includes(t.name))), target: t.target });
  return out;
}

/** SubjectsStatisticsForm's constructor, in the order of the subjects. */
export function subjectStats(m: FetModel): Count[] {
  const out: Count[] = [];
  for (const s of m.subjects) out.push(count(s.name, m.activities.filter((a) => a.active && a.subject === s.name)));
  return out;
}

/**
 * StudentsStatisticsForm's constructor: an activity counts for the sets it names, and then, in FET's four phases, a year's for
 * its groups (1a), a group's for its subgroups (1b), a subgroup's for its groups (2a) and a group's for its years (2b). A set in
 * two places is one set, as in FET, so a subgroup shared by two groups brings each group's activities to the other.
 * The rows are in FET's order (each year, then each of its groups, then each of their subgroups), each set once: FET's table
 * with "Show duplicates" off.
 */
export function studentsStats(m: FetModel): (Count & { level: 0 | 1 | 2 })[] {
  const byName = new Map(m.studentsSets.map((s) => [s.name, s]));
  const acts = new Map<string, Set<Activity>>();
  const of = (n: string) => acts.get(n) ?? (acts.set(n, new Set()), acts.get(n)!);
  for (const a of m.activities) if (a.active) for (const s of a.students) if (byName.has(s)) of(s).add(a);
  const years = m.years.map((y) => byName.get(y)!).filter(Boolean);
  const groupsOf = (y: { below: string[] }) => y.below;
  const subgroupsOf = (g: string) => byName.get(g)?.below ?? [];
  const unite = (into: string, from: string) => {
    const t = of(into);
    for (const a of of(from)) t.add(a);
  };
  for (const y of years) for (const g of groupsOf(y)) unite(g, y.name); // 1a
  for (const y of years) for (const g of groupsOf(y)) for (const s of subgroupsOf(g)) unite(s, g); // 1b
  for (const y of years) for (const g of groupsOf(y)) for (const s of subgroupsOf(g)) unite(g, s); // 2a
  for (const y of years) for (const g of groupsOf(y)) unite(y.name, g); // 2b
  const out: (Count & { level: 0 | 1 | 2 })[] = [];
  const seen = new Set<string>();
  const row = (n: string, level: 0 | 1 | 2) => {
    if (seen.has(n)) return;
    seen.add(n);
    out.push({ ...count(n, of(n)), level });
  };
  for (const y of years) {
    row(y.name, 0);
    for (const g of groupsOf(y)) {
      row(g, 1);
      for (const s of subgroupsOf(g)) row(s, 2);
    }
  }
  return out;
}

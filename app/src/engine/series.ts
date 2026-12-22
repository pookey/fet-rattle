// FET's "Generate multiple" (src/interface/timetablegeneratemultipleform.cpp): several timetables from the same data, each with
// its own random seeds, listed in the end from the best to the worst. The app runs them one after another, each as an ordinary
// generation that can be opened and kept on its own, and starts the next when one ends (src/worker/main.ts, nextInSeries).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { M1, M2 } from "./mrg.js";

/** The most timetables FET's form allows (timetablesSpinBox, src/interface/timetablegeneratemultipleform_template.ui) and its
 * starting value. */
export const MAX_TIMETABLES = 1000;
export const FET_DEFAULT_TIMETABLES = 10;

/** Which series a generation belongs to: its number in it (from 1), how many there are, and the seeds they were all made from. */
export interface Series {
  id: string;
  number: number;
  count: number;
  seeds: number[];
}

/** The seeds of the timetable numbered `number` (from 1) of `count`, from the series' seeds `g`, by FET's rule for its threads
 * (TimetableGenerateMultipleForm::start): thread t of n starts from (g * n + t) in each component, modulo m1 for the first three
 * and m2 for the others, and from (g * n + n) if the three of a component would all be zero. Here each timetable is a thread of
 * its own, t = number - 1 and n = count, because each one is a new run of fet-cl. (FET runs the timetables of one thread one
 * after another from where the last one left its random numbers, which a new run can't do. So the timetables match FET's only
 * where it would have one thread for each.) The numbers stay below 2^53, so they are exact. */
export function seriesSeeds(g: number[], number: number, count: number): number[] {
  const t = number - 1;
  const part = (from: number, m: number) => {
    let s = [0, 1, 2].map((i) => (g[from + i] * count + t) % m);
    if (s.every((x) => x === 0)) s = [0, 1, 2].map((i) => (g[from + i] * count + count) % m);
    return s;
  };
  return [...part(0, M1), ...part(3, M2)];
}

/** Whether the series goes on after one of its timetables ended in this state. FET goes on after a timetable that is
 * impossible or ran out of time (TimetableGenerateMultipleForm::timetableGenerated), and stops them all when a person stops it.
 * The app also stops when one fails: the same data would fail again. */
export function goesOn(series: Series, state: string): boolean {
  return state === "finished" && series.number < series.count;
}

export interface SeriesEntry {
  id: string;
  number: number;
  state: string;
  outcome: string | null;
  softTotal: string | null;
  placed: number;
}

/** FET's report of the series, sorted (TimetableGenerateMultipleForm, at the end, writeReportSortedForMultiple): in ascending
 * order of total conflicts, a stable sort over the order they ended in. FET's total for a timetable it didn't finish counts
 * the activities it couldn't place, which the app doesn't have; such a timetable comes after the complete ones here, those
 * with more activities placed first. Not finished ones (waiting or generating) come last. */
export function seriesOrder<T extends SeriesEntry>(entries: T[]): T[] {
  const rank = (e: T) => (e.outcome === "solved" ? 0 : e.state === "finished" || e.state === "stopped" ? 1 : 2);
  const list = [...entries].sort((a, b) => a.number - b.number);
  return list.sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (rank(a) === 0) return Number(a.softTotal ?? 0) - Number(b.softTotal ?? 0);
    if (rank(a) === 1) return b.placed - a.placed;
    return 0;
  });
}

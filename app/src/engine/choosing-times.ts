// How the time limit is divided when the app chooses teachers (choosing.ts). Apart, since the interface uses it too.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

/** Under this many seconds there is only one go. */
export const LEAST_FOR_MORE = 20;

/** The most milliseconds spent sharing the lessons out before a go. The worker can do nothing else meanwhile, not even say that it is
 * alive, and a very large school would take a minute. Most take under two seconds, and then the limit changes nothing. */
export const shareMs = (limit: number) => Math.min(10_000, Math.max(1_000, limit * 100));

/** The seconds of each go. */
export function goesOf(limit: number): number[] {
  if (limit < LEAST_FOR_MORE) return [limit];
  const rest = Math.floor(limit / 4);
  return [limit - 2 * rest, rest, rest];
}

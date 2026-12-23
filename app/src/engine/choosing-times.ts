// How the time limit is divided when the app chooses teachers (choosing.ts). Apart, since the interface uses it too.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

/** Under this many seconds there is only one go. */
export const LEAST_FOR_MORE = 20;

/** The seconds of each go. */
export function goesOf(limit: number): number[] {
  if (limit < LEAST_FOR_MORE) return [limit];
  const rest = Math.floor(limit / 4);
  return [limit - 2 * rest, rest, rest];
}

// The engines a user can choose from. The first three are FET 7.14.1's command-line program, and check every rule with FET's own code. In the fourth
// the search is the port in Rattle, and FET's program does everything around it (oracle/engine).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export const ENGINE_IDS = ["faster", "original", "search", "rattle"] as const;
export type EngineId = (typeof ENGINE_IDS)[number];

/** Its results are the original's, so jobs from before there was a choice, which ran it, stay repeatable. */
export const DEFAULT_ENGINE: EngineId = "faster";

export interface Engine {
  id: EngineId;
  name: string;
  /** What choosing it means for the user. */
  about: string;
  /** Added to the default program's name: the three stand side by side (Dockerfile). */
  suffix: string;
  /** Only offered where the installation turns it on and the machine can run it (available.ts). */
  optional?: boolean;
}

export const ENGINES: readonly Engine[] = [
  // patches/fet-7.14.1; measured in oracle/bench/RESULTS.md
  { id: "faster", name: "Faster FET", about: "Finds the same timetables as the original, about 2.4 times as fast.", suffix: "" },
  // FET's source as published, with its own build options
  { id: "original", name: "Original FET", about: "The unmodified program from FET's authors. The slowest, useful for comparing.", suffix: "-original" },
  // patches/fet-7.14.1-search; measured in docs/status/fet-search.md
  {
    id: "search",
    name: "New search",
    about: "Usually several times faster again, and solves more of the hard timetables. It finds different timetables from the original. All mandatory rules hold, but it may miss slightly more of the optional ones.",
    suffix: "-search",
  },
  // rattle/speed_search and oracle/engine; measured in docs/status/6s.md
  {
    id: "rattle",
    name: "Rattle search (experimental)",
    about: "The same search as New search, and the same timetables, rewritten in Rattle, with a proof that it never crashes. Usually a little faster. Rattle is a research preview that its makers don't recommend for real use yet.",
    suffix: "-rattle",
    optional: true,
  },
];

/** The name of the engine that a job recorded, or null for a job from before there was a choice. */
export function engineName(id: string | undefined): string | null {
  return ENGINES.find((e) => e.id === id)?.name ?? null;
}

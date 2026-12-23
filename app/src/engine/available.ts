// Which of the engines (engines.ts) this installation offers.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { existsSync, readFileSync } from "node:fs";
import { engineBinary } from "./fetcl.js";
import { ENGINES, type EngineId } from "./engines.js";

/** Rattle compiles for x86-64 processors with these, which nearly all have since about 2015. */
const NEEDED = ["avx2", "bmi1", "bmi2", "fma"];

export function canRunRattle(arch: string, cpuinfo: string): boolean {
  const flags = new Set(/^flags\s*:(.*)$/m.exec(cpuinfo)?.[1].trim().split(/\s+/) ?? []);
  return arch === "x64" && NEEDED.every((f) => flags.has(f));
}

function cpuinfo(): string {
  try {
    return readFileSync("/proc/cpuinfo", "utf8");
  } catch {
    return ""; // not Linux
  }
}

/** The optional engines need FET_RATTLE_ENGINE=true, a processor that can run them, and their program in place. */
export function offeredEngines(on = process.env.FET_RATTLE_ENGINE === "true"): EngineId[] {
  return ENGINES.filter((e) => !e.optional || (on && canRunRattle(process.arch, cpuinfo()) && existsSync(engineBinary(e.id)))).map((e) => e.id);
}

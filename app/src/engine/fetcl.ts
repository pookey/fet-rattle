// The engine seam (docs/design/webapp.md, "The seam"): generating, with stock FET 7.14.0's command-line program.
// Files in, files out, so that a Rattle part can later stand in for it. What fet-cl does was checked in its source
// (src/cl/fetcl.cpp) and by running it:
//  - prints "Generation successful", "Impossible", "Time exceeded" or "Generation interrupted" (after SIGTERM) on stdout;
//    exit code 0 for all four; 1 when it refuses the input or the options (with the reason on stdout).
//  - writes OUT/timetables/NAME/ on success, and OUT/timetables/NAME-highest/ and NAME-current/ when it stops early.
//  - logs progress to OUT/logs/max_placed_activities.txt ("At time 0 h 0 m 1 s, FET reached 57 activities placed").
//  - refuses a time limit of 0 seconds ("Time limit is 0 seconds"), so it can't be used to only check a file.
//  - SIGINT stops it at once without writing a timetable; SIGTERM makes it write what it has.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type Outcome = "solved" | "impossible" | "timed out" | "interrupted" | "rejected" | "error";

export interface GenerateRequest {
  /** The .fet file's text. */
  fet: string;
  /** The input file's name without .fet: it names the output folder and files. Letters, digits, - and _ only. */
  baseName: string;
  timeLimitSeconds: number;
  seeds: number[];
  /** An empty folder for this run. */
  workDir: string;
  binary?: string;
  /** Called every second with the most activities placed so far. */
  onProgress?: (placed: number) => void;
  shouldStop?: () => boolean;
  /** Extra seconds after the time limit before the run is ended by force. */
  graceSeconds?: number;
}

export interface GenerateResult {
  outcome: Outcome;
  exitCode: number | null;
  stdout: string;
  /** The folder under OUT/timetables that holds the best timetable, if any. */
  timetableFolder: string | null;
  /** Every file fet-cl wrote, relative to OUT. */
  files: string[];
  outDir: string;
}

const M1 = 4294967087;
const M2 = 4294944443;

/** Six seed components that fet-cl accepts (MRG32k3a: the first three below m1, the others below m2, none all zero). */
export function randomSeeds(): number[] {
  return [M1, M1, M1, M2, M2, M2].map((m) => randomInt(1, m));
}

export function classify(stdout: string, exitCode: number | null): Outcome {
  const lines = stdout.split("\n").map((l) => l.trim());
  if (lines.includes("Generation successful")) return "solved";
  if (lines.includes("Impossible")) return "impossible";
  if (lines.includes("Time exceeded")) return "timed out";
  if (lines.includes("Generation interrupted")) return "interrupted";
  if (exitCode !== 0) return "rejected";
  return "error";
}

function filesUnder(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p, base));
    else if (e.isFile()) out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out.sort();
}

export function lastPlaced(log: string): number | null {
  const m = [...log.matchAll(/FET reached (\d+) activities placed/g)];
  return m.length ? Number(m[m.length - 1][1]) : null;
}

export async function generate(req: GenerateRequest): Promise<GenerateResult> {
  if (!/^[A-Za-z0-9_-]+$/.test(req.baseName)) throw new Error("bad base name");
  if (!(req.timeLimitSeconds >= 1)) throw new Error("the time limit must be at least one second");
  const inDir = path.join(req.workDir, "in");
  const outDir = path.join(req.workDir, "out");
  mkdirSync(inDir, { recursive: true });
  const input = path.join(inDir, req.baseName + ".fet");
  writeFileSync(input, req.fet);
  const names = ["s10", "s11", "s12", "s20", "s21", "s22"];
  const args = [`--inputfile=${input}`, `--outputdir=${outDir}`, `--timelimitseconds=${Math.floor(req.timeLimitSeconds)}`, "--exportcsv=true", ...names.map((k, i) => `--randomseed${k}=${req.seeds[i]}`)];
  const child = spawn(req.binary ?? process.env.FET_CL ?? "fet-cl", args, {
    cwd: req.workDir,
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C.UTF-8", HOME: req.workDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  child.stdout.on("data", (b) => (stdout += b.toString("utf8")));
  child.stderr.on("data", (b) => (stdout += b.toString("utf8")));
  const progressFile = path.join(outDir, "logs", "max_placed_activities.txt");
  let terminated = false;
  let lastSeen = -1;
  const tick = setInterval(() => {
    try {
      const n = existsSync(progressFile) ? lastPlaced(readFileSync(progressFile, "utf8")) : null;
      if (n !== null) lastSeen = n;
      req.onProgress?.(Math.max(lastSeen, 0)); // every second, so a stuck job can be told from a slow one
    } catch {
      // it is being written; the next tick reads it
    }
    if (!terminated && req.shouldStop?.()) {
      terminated = true;
      child.kill("SIGTERM");
    }
  }, 1000);
  const deadline = setTimeout(() => {
    terminated = true;
    child.kill("SIGTERM");
    setTimeout(() => child.kill("SIGKILL"), 30_000).unref();
  }, (req.timeLimitSeconds + (req.graceSeconds ?? 60)) * 1000);
  const exitCode: number | null = await new Promise((resolve) => child.on("close", (code) => resolve(code)));
  clearInterval(tick);
  clearTimeout(deadline);
  const outcome = classify(stdout, exitCode);
  const files = filesUnder(outDir);
  const candidates = outcome === "solved" ? [req.baseName] : [req.baseName + "-highest", req.baseName + "-current"];
  const timetableFolder = candidates.map((c) => "timetables/" + c).find((c) => files.some((f) => f.startsWith(c + "/"))) ?? null;
  return { outcome, exitCode, stdout, timetableFolder, files, outDir };
}

// The check beside FET: is this timetable impossible, and why? FET's own search never concludes that there is no timetable, so a
// constraint solver (oracle/cpsat/why.py, a separate program like fet-cl) looks for a proof while FET runs. It only ever adds a
// finding to a run: FET goes on, and if FET finds a timetable the finding is dropped.
//  - The solver treats the rules of 100% as they are. A reason it gives has been tried on FET itself (why.py, "disagreed").
//  - It gives up on time, on memory, and on files with rules it doesn't cover, and says which.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Constraint, FetModel } from "../translator/model.js";
import { contextOf } from "../translator/describe.js";
import type { Finding } from "../translator/results.js";
import { plainly } from "../translator/plainly.js";

export interface CheckRequest {
  fet: string;
  model: FetModel;
  workDir: string;
  timeLimitSeconds: number;
  /** The program and its first arguments; none means no check. */
  command?: string[];
  memoryMb?: number;
  /** Seconds that FET gets alone: easy timetables are done by then. */
  delaySeconds?: number;
}

export interface Check {
  finding(): Finding | null;
  /** There is a proof, and the reason is being worked out. */
  proved(): boolean;
  stop(): void;
  /** Resolves when the check has ended, for whatever reason. */
  done: Promise<void>;
}

/** Seconds to look for a proof: a quarter of the run at most, since on one processor FET waits for it. */
export function proveSeconds(limit: number): number {
  return Math.min(30, Math.max(8, Math.floor(limit / 4)));
}
const EXPLAIN_SECONDS = 60;

/** why.py's last line as a finding. Its rules are looked up in the model, and must be of the type it says. */
export function readFinding(line: string, model: FetModel): Finding {
  const r = JSON.parse(line);
  if (r.outcome === "disagreed") return { outcome: "failed", why: "FET found a way to place what the check called impossible" };
  if (r.outcome !== "impossible") return { outcome: r.outcome, ...(r.why ? { why: String(r.why) } : {}) };
  const ctx = contextOf(model);
  const rules = r.rules.map((x: { part: "time" | "space"; index: number; type: string }) => {
    const c: Constraint | undefined = (x.part === "time" ? model.timeConstraints : model.spaceConstraints)[x.index];
    if (c?.type !== x.type) throw new Error(`rule ${x.index} is a ${c?.type}, not a ${x.type}`);
    return { part: x.part, index: x.index, type: x.type, text: plainly(ctx, c) };
  });
  return { outcome: "impossible", rules, activities: r.activities, smallest: r.smallest };
}

export function startCheck(req: CheckRequest): Check {
  const command = req.command ?? (process.env.FET_CHECK ?? "").split(" ").filter(Boolean);
  const maxMb = req.memoryMb ?? Number(process.env.FET_CHECK_MEMORY_MB ?? 450);
  let finding: Finding | null = null;
  let proved = false;
  let stopped = false;
  let kill = () => {};
  let wake = () => {};
  if (!command.length) return { finding: () => null, proved: () => false, stop: () => {}, done: Promise.resolve() };
  const run = async () => {
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, (req.delaySeconds ?? 3) * 1000);
      wake = () => (clearTimeout(t), resolve());
    });
    if (stopped) return;
    const dir = path.join(req.workDir, "check");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "timetable.fet");
    writeFileSync(file, req.fet);
    const prove = proveSeconds(req.timeLimitSeconds);
    const child = spawn(command[0], [...command.slice(1), file, "--fet", process.env.FET_CL ?? "fet-cl", "--prove", String(prove), "--explain", String(EXPLAIN_SECONDS)], {
      cwd: dir,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C.UTF-8", HOME: dir, TMPDIR: dir, OPENBLAS_NUM_THREADS: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true, // its own group, so that the fet-cl it starts ends with it
    });
    let why = "";
    kill = () => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // it has ended
      }
    };
    let out = "";
    let err = "";
    child.stdout.on("data", (b) => {
      out += b.toString("utf8");
      proved ||= out.includes('"proved"');
    });
    child.stderr.on("data", (b) => (err = (err + b.toString("utf8")).slice(-2000)));
    const watch = setInterval(() => {
      const mb = memoryMb(child.pid!);
      if (mb > maxMb) {
        why = "it needed too much memory for this timetable";
        kill();
      }
    }, 250);
    const deadline = setTimeout(() => {
      why = "it ran out of time";
      kill();
    }, (prove * 2 + EXPLAIN_SECONDS + 30) * 1000);
    const code = await new Promise<number | null>((resolve) => {
      child.on("error", (e) => {
        err += String(e);
        resolve(null);
      });
      child.on("close", resolve);
    });
    clearInterval(watch);
    clearTimeout(deadline);
    if (stopped) return;
    try {
      if (code !== 0) throw new Error(why || err.trim().split("\n").pop() || "it stopped");
      finding = readFinding(out.trim().split("\n").pop()!, req.model);
    } catch (e) {
      finding = { outcome: "failed", why: why || "it stopped with an error" };
      if (!why) console.error("the check for impossible timetables failed:", (e as Error).message);
    }
  };
  const done = run().catch((e) => {
    finding = { outcome: "failed", why: "it could not start" };
    console.error("the check for impossible timetables failed:", (e as Error).message);
  });
  return {
    finding: () => finding,
    proved: () => proved,
    stop: () => {
      stopped = true;
      wake();
      kill();
    },
    done,
  };
}

/** A process's memory in use, in MB. 0 where there is no /proc (a Mac outside Docker). */
function memoryMb(pid: number): number {
  try {
    return Number(/^VmRSS:\s+(\d+) kB/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0) / 1024;
  } catch {
    return 0;
  }
}

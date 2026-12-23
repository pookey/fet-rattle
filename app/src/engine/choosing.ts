// Generating when the app chooses some of the teachers (src/edit/teacherchoice.ts). FET places lessons whose teachers are settled,
// so the app shares out those without a teacher first, and if FET can't place everything it chooses again, keeping apart the
// lessons and teachers FET got stuck on. The time limit covers all the goes: half of it for the first, a quarter for each of two
// more. The timetable with the most lessons placed is kept, with the teachers it was made with.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { choices, give, shareOut } from "../edit/teacherchoice.js";
import type { FetModel } from "../translator/model.js";
import { readDifficult } from "../translator/results.js";
import { goesOf, shareMs } from "./choosing-times.js";
import type { GenerateResult } from "./fetcl.js";

export type Given = { id: number; teacher: string | null }[];

export interface Go {
  /** From 1. */
  number: number;
  of: number;
  seconds: number;
  model: FetModel;
  /** An empty folder for this go. */
  workDir: string;
}

export interface Chosen {
  res: GenerateResult;
  /** The data the timetable kept was made from, with its teachers. */
  model: FetModel;
  /** Every lesson with a list of possible teachers, and the one it was given. */
  teachers: Given;
  /** How many goes there were, and which one was kept. */
  goes: number;
  kept: number;
}

const given = (m: FetModel): Given => choices(m).filter((c) => !c.byHand && c.hours > 0).map((c) => ({ id: c.id, teacher: c.teacher }));

/** Whether the app chooses any teacher of this timetable. */
export const chooses = (m: FetModel) => given(m).length > 0;

function difficult(outDir: string, lang?: string): number[] {
  try {
    const d = readDifficult(readFileSync(path.join(outDir, "logs", "difficult_activities.txt"), "utf8"), lang);
    // The next one FET would have placed, and the last ones of the chain, which are "most likely the difficult ones".
    return [...(d.suspect === null ? [] : [d.suspect]), ...d.chain.slice(-5)];
  } catch {
    return []; // solved, or refused before it began
  }
}

/** Runs FET (`run`) until a go is solved, stopped, or the last. `run` returns the result and the most lessons it had placed;
 * `more` says whether there is room for another go. */
export async function generateChoosing(o: {
  model: FetModel;
  limit: number;
  seed: number;
  workDir: string;
  language?: string;
  run: (go: Go) => Promise<{ res: GenerateResult; placed: number }>;
  more: () => boolean;
}): Promise<Chosen> {
  const seconds = goesOf(o.limit);
  const avoid: { id: number; teacher: string }[] = [];
  let model = give(o.model, shareOut(o.model, { again: false, seed: o.seed, maxMs: shareMs(o.limit) }).given);
  let best: (Chosen & { placed: number; dir: string }) | null = null;
  for (let i = 0; i < seconds.length; i++) {
    const dir = path.join(o.workDir, `go${i + 1}`);
    mkdirSync(dir);
    const { res, placed } = await o.run({ number: i + 1, of: seconds.length, seconds: seconds[i], model, workDir: dir });
    const stuck = difficult(res.outDir, o.language);
    const solved = res.outcome === "solved";
    // A go with a timetable beats one without, and then the most lessons placed. Only one go's files are kept.
    const better = !best || solved || (!!res.timetableFolder && (!best.res.timetableFolder || placed > best.placed));
    if (better) {
      if (best) rmSync(best.dir, { recursive: true, force: true });
      best = { res, model, teachers: given(model), goes: i + 1, kept: i + 1, placed, dir };
    } else {
      rmSync(dir, { recursive: true, force: true });
      best!.goes = i + 1;
      if (res.outcome === "interrupted") best!.res = { ...best!.res, outcome: "interrupted" };
    }
    if (solved || res.outcome === "interrupted" || i + 1 === seconds.length || !o.more()) break;
    for (const c of choices(model)) if (c.teacher && c.lessons.some((a) => stuck.includes(a.id))) avoid.push({ id: c.id, teacher: c.teacher });
    model = give(o.model, shareOut(o.model, { again: true, seed: o.seed + i + 1, avoid, maxMs: shareMs(o.limit) }).given);
  }
  const { placed: _, dir: __, ...chosen } = best!;
  return chosen;
}

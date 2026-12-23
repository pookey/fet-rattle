// The worker: takes generation jobs from the queue in the database, runs the engine on each, and stores what it wrote.
// It needs no network: it reaches the database through the shared volume.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb, type Db } from "../db/client.js";
import { jobFiles, jobs, revisions, timetables } from "../db/schema.js";
import type { EngineId } from "../engine/engines.js";
import { chooses, generateChoosing, type Chosen } from "../engine/choosing.js";
import { fileStem, generate, type Outcome } from "../engine/fetcl.js";
import { startCheck, type Check } from "../engine/possible.js";
import type { OutputSettings } from "../engine/fetoutput.js";
import { goesOn, seriesOrder, seriesSeeds, type Series } from "../engine/series.js";
import type { FetModel } from "../translator/model.js";
import { readActivitiesXml, readDifficult, readFetMessages, readSeeds, readSoftConflicts } from "../translator/results.js";
import { writeFet } from "../translator/write.js";
import { config } from "../server/config.js";
import { enoughDisk, filesCutShort, freeBytes, LOW_DISK, LOW_DISK_FILES, needed, pack, TMP_FULL } from "../server/disk.js";

/** Write transactions take the write lock at the start, so that one which reads first can wait for another process's
 * write (the busy timeout) instead of failing when it comes to write (SQLITE_BUSY in WAL mode). */
const IMMEDIATE = { behavior: "immediate" } as const;
const WORKER = `${os.hostname()}-${process.pid}`;
const BASE = "timetable";
/** How many times a job interrupted by a worker stopping (a restart of the app, or a crash) starts again by itself, from the
 * beginning, with the same seeds. A job that keeps stopping its worker doesn't loop for ever. */
export const MAX_RESTARTS = 2;
/** Set when the worker is told to stop (an update of the app): the running job's engine is stopped at once and the job is put
 * back in the queue, instead of running on until it is killed. */
let shuttingDown = false;

type Settings = { timeLimitSeconds: number; fileName?: string; engine?: EngineId; restarts?: number; series?: Series; output?: OutputSettings; chooseTeachers?: boolean };

export const INTERRUPTED = "The app restarted during this generation, and it had already started over as many times as it may. The best timetable found so far is kept.";
export const LOST = "The generation was interrupted when its worker stopped, and again each time it started over. Start it again, or try a shorter time limit.";

/** Puts an interrupted job back at the front of the queue to start again, or, after MAX_RESTARTS, says it can't be. Returns
 * whether it was put back. */
export function requeue(db: Pick<Db, "update">, job: { id: string; settings: unknown }): boolean {
  const settings = job.settings as Settings;
  const restarts = settings.restarts ?? 0;
  if (restarts >= MAX_RESTARTS) return false;
  db.update(jobs)
    .set({ state: "queued", startedAt: null, worker: null, progress: null, settings: { ...settings, restarts: restarts + 1 } })
    .where(and(eq(jobs.id, job.id), eq(jobs.state, "running")))
    .run();
  return true;
}

/** Queues the next timetable of a series (src/engine/series.ts) when one of them has ended in `state`, in the same transaction
 * that records the end, so that it is queued once. It is made from the same revision as the others, with its own seeds, by the
 * person who started the series, and goes to the back of the queue, so that other generations aren't held up behind a long
 * series. Returns the new job's id, or null if the series has ended (or its timetable was deleted meanwhile). */
export function nextInSeries(tx: Pick<Db, "insert" | "select">, job: Pick<typeof jobs.$inferSelect, "orgId" | "timetableId" | "revision" | "settings" | "createdBy">, state: string): string | null {
  const settings = job.settings as Settings;
  const series = settings.series;
  if (!series || !goesOn(series, state)) return null;
  if (!tx.select({ id: timetables.id }).from(timetables).where(eq(timetables.id, job.timetableId)).get()) return null;
  const next: Series = { ...series, number: series.number + 1 };
  const id = randomUUID();
  const { restarts: _, ...rest } = settings;
  tx.insert(jobs)
    .values({ id, orgId: job.orgId, timetableId: job.timetableId, revision: job.revision, settings: { ...rest, series: next }, seeds: seriesSeeds(series.seeds, next.number, series.count), createdBy: job.createdBy })
    .run();
  return id;
}

/** In a series, FET's full files are kept for the best `keep` timetables so far (src/engine/series.ts, seriesOrder) and for a
 * published one; the others keep only the files the app needs (src/server/disk.ts, needed), so that a long series doesn't fill
 * the disk. Their timetables can still be opened and kept, and generating one again with its seeds gives back all its files.
 * Marks each one trimmed (result.trimmed). Returns how many were trimmed now. */
export function trimSeries(tx: Pick<Db, "select" | "delete" | "update">, seriesId: string, keep: number): number {
  const list = tx
    .select({ id: jobs.id, state: jobs.state, outcome: jobs.outcome, progress: jobs.progress, settings: jobs.settings, timetableId: jobs.timetableId, trimmed: sql<number | null>`json_extract(${jobs.result}, '$.trimmed')`, softTotal: sql<string | null>`json_extract(${jobs.result}, '$.softConflicts.total')` })
    .from(jobs)
    .where(sql`json_extract(${jobs.settings}, '$.series.id') = ${seriesId}`)
    .all()
    .filter((j) => j.state !== "queued" && j.state !== "running");
  if (!list.length) return 0;
  const published = new Set(tx.select({ id: timetables.publishedJobId }).from(timetables).where(eq(timetables.id, list[0].timetableId)).all().map((t) => t.id));
  const ordered = seriesOrder(list.map((j) => ({ ...j, number: (j.settings as Settings).series!.number, placed: (j.progress as { placed?: number } | null)?.placed ?? 0 })));
  let n = 0;
  for (const j of ordered.slice(Math.max(0, keep))) {
    if (j.trimmed || published.has(j.id)) continue;
    const drop = tx.select({ path: jobFiles.path }).from(jobFiles).where(eq(jobFiles.jobId, j.id)).all().map((f) => f.path).filter((f) => !needed(f));
    if (drop.length) tx.delete(jobFiles).where(and(eq(jobFiles.jobId, j.id), inArray(jobFiles.path, drop))).run();
    tx.update(jobs).set({ result: sql`json_set(coalesce(${jobs.result}, '{}'), '$.trimmed', json('true'))` }).where(eq(jobs.id, j.id)).run();
    n++;
  }
  return n;
}

function claim(db: Db) {
  return db.transaction((tx) => {
    const next = tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.state, "queued")).orderBy(asc(jobs.createdAt)).limit(1).get();
    if (!next) return null;
    const r = tx.update(jobs).set({ state: "running", startedAt: new Date(), worker: WORKER }).where(and(eq(jobs.id, next.id), eq(jobs.state, "queued"))).run();
    return r.changes === 1 ? tx.select().from(jobs).where(eq(jobs.id, next.id)).get()! : null;
  }, IMMEDIATE);
}

/** A running job's progress is written every second. One silent for two minutes lost its worker (killed, or the machine
 * stopped): it starts again from the beginning (requeue), or after MAX_RESTARTS is marked as failed with the outcome "lost". */
export function recover(db: Db, now = Date.now()) {
  const stale = now - 120_000;
  for (const j of db.select({ id: jobs.id, progress: jobs.progress, startedAt: jobs.startedAt, settings: jobs.settings }).from(jobs).where(eq(jobs.state, "running")).all()) {
    const at = (j.progress as { at?: number } | null)?.at ?? j.startedAt?.getTime() ?? 0;
    if (at >= stale) continue;
    if (requeue(db, j)) {
      console.log(`job ${j.id}: its worker stopped; queued to start again`);
      continue;
    }
    db.update(jobs)
      .set({ state: "failed", outcome: "lost", error: LOST, finishedAt: new Date() })
      .where(and(eq(jobs.id, j.id), eq(jobs.state, "running")))
      .run();
  }
}

function readOr(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/** What the app keeps of a run: the best timetable's placements, soft conflicts and seeds, and FET's own words about what went
 * wrong: the activities it could not place (logs/difficult_activities.txt) and the messages it would have shown (errors and
 * warnings). */
/** `lang`: the language FET wrote its files in (fet-cl's --language), if not US English. */
export function readResult(outcome: Outcome, folder: string | null, outDir: string, model: FetModel, lang?: string) {
  const logs = (f: string) => readOr(path.join(outDir, "logs", f));
  const difficultText = logs("difficult_activities.txt");
  const diagnostics = {
    difficult: difficultText ? readDifficult(difficultText, lang) : null,
    errors: readFetMessages(logs("errors.txt") ?? "", lang),
    warnings: readFetMessages(logs("warnings.txt") ?? "", lang),
  };
  if (!folder) return { outcome, placements: [], softConflicts: null, seedsBefore: null, seedsAfter: null, ...diagnostics };
  const dir = path.join(outDir, folder);
  // NAME/, or NAME-highest/ and NAME-current/ after a stop: the files inside are named NAME_... in each.
  const name = path.basename(folder).replace(/-(highest|current)$/, "");
  const read = (suffix: string) => readOr(path.join(dir, `${name}_${suffix}`));
  const acts = read("activities.xml");
  const soft = read("soft_conflicts.txt");
  const before = read("random_seed_before.txt");
  const after = read("random_seed_after.txt");
  return {
    outcome,
    folder,
    placements: acts ? readActivitiesXml(acts, model) : [],
    softConflicts: soft ? readSoftConflicts(soft, lang) : null,
    seedsBefore: before ? readSeeds(before) : null,
    seedsAfter: after ? readSeeds(after) : null,
    ...diagnostics,
  };
}

/** Why a run failed, in FET's words: its error messages if it wrote any, otherwise the last lines it printed. */
function failure(stdout: string, result: { errors?: string[] } | null) {
  const last = stdout.trim().split("\n").slice(-3).join("\n");
  return result?.errors?.length ? `${last}\n\n${result.errors.join("\n\n")}` : last;
}

/** What the check for impossible timetables found, once FET has ended. If FET has a timetable, or refused with its own reason, or
 * was stopped, the check ends too. If FET found none, the check gets the rest of its time. */
export async function endCheck(check: Check, outcome: Outcome, stopRequested: () => boolean, report: () => void) {
  if (outcome === "timed out" || outcome === "impossible") {
    let ended = false;
    void check.done.then(() => (ended = true));
    for (;;) {
      await Promise.race([check.done, new Promise((r) => setTimeout(r, 1000))]);
      if (ended) break;
      if (stopRequested()) check.stop();
      else report();
    }
  } else check.stop();
  return outcome === "solved" || outcome === "rejected" || outcome === "error" ? null : check.finding();
}

/** Ends a job before it starts when the disk is short of space (src/server/disk.ts), which also ends its series. */
function refuseLowDisk(db: Db, job: { id: string }) {
  db.update(jobs).set({ state: "failed", outcome: "error", error: LOW_DISK, finishedAt: new Date() }).where(eq(jobs.id, job.id)).run();
  console.log(`job ${job.id}: the disk is short of space; not started`);
}

async function runJob(db: Db, job: typeof jobs.$inferSelect) {
  if (!enoughDisk(config.db, config.minFreeBytes, config.minFreeTmpBytes)) return refuseLowDisk(db, job);
  const rev = db.select({ model: revisions.model }).from(revisions).where(and(eq(revisions.timetableId, job.timetableId), eq(revisions.number, job.revision))).get();
  if (!rev) throw new Error("the revision of this job is gone");
  let model = rev.model as FetModel;
  const total = model.activities.filter((a) => a.active).length;
  const workDir = mkdtempSync(path.join(os.tmpdir(), "fet-job-"));
  let check: Check | null = null;
  const byPerson = () => db.select({ s: jobs.stopRequested }).from(jobs).where(eq(jobs.id, job.id)).get()?.s ?? true; // gone: its timetable was deleted
  const stopRequested = () => shuttingDown || byPerson();
  let placedSoFar = 0;
  let go: { number: number; of: number } | null = null;
  const report = () => {
    const finding = check?.finding();
    const progress = { placed: placedSoFar, total, at: Date.now(), ...(go && go.number > 1 ? { go } : {}), ...(finding ? { finding } : check?.proved() ? { proved: true } : {}) };
    db.update(jobs).set({ progress }).where(eq(jobs.id, job.id)).run();
  };
  try {
    db.update(jobs).set({ progress: { placed: 0, total, at: Date.now() } }).where(eq(jobs.id, job.id)).run();
    const settings = job.settings as Settings;
    const run = (m: FetModel, dir: string, seconds: number) =>
      generate({
        fet: writeFet(m),
        baseName: settings.fileName ? fileStem(settings.fileName) : BASE,
        timeLimitSeconds: seconds,
        seeds: job.seeds as number[],
        workDir: dir,
        engine: settings.engine,
        output: settings.output,
        onProgress: (placed) => {
          placedSoFar = placed;
          report();
        },
        shouldStop: stopRequested,
      });
    let chosen: Chosen | null = null;
    if (settings.chooseTeachers && chooses(model)) {
      chosen = await generateChoosing({
        model,
        limit: settings.timeLimitSeconds,
        seed: (job.seeds as number[])[0] % 1_000_000_000,
        workDir,
        language: settings.output?.language as string | undefined,
        run: async (g) => {
          go = g;
          placedSoFar = 0;
          // The check looks at the timetable with these teachers, so what it proves is no reason to give up on others: only the last go has it.
          if (g.number === g.of) check = startCheck({ fet: writeFet(g.model), model: g.model, workDir, timeLimitSeconds: g.seconds });
          const res = await run(g.model, g.workDir, g.seconds);
          return { res, placed: placedSoFar };
        },
        more: () => !stopRequested() && enoughDisk(config.db, config.minFreeBytes, config.minFreeTmpBytes),
      });
      model = chosen.model;
      if (check && chosen.kept !== chosen.goes) {
        // It is about teachers other than those of the timetable kept.
        (check as Check).stop();
        check = null;
      }
    } else check = startCheck({ fet: writeFet(model), model, workDir, timeLimitSeconds: settings.timeLimitSeconds });
    const res = chosen?.res ?? (await run(model, workDir, settings.timeLimitSeconds));
    // Stopped because the worker is stopping, not by a person: start again with the next worker, while restarts remain. After
    // them, it is kept as stopped, with the best timetable found, as when a person stops it.
    const cut = shuttingDown && res.outcome === "interrupted" && !byPerson();
    if (cut && requeue(db, job)) {
      console.log(`job ${job.id}: the worker is stopping; queued to start again`);
      return;
    }
    const finding = check ? await endCheck(check, res.outcome, stopRequested, report) : null;
    if (res.outcome === "solved" && check?.finding()?.outcome === "impossible") {
      // Both can't be right, and FET has the timetable to show for it.
      console.error(`job ${job.id}: the check called this timetable impossible, but FET solved it. Report this: ${JSON.stringify(check.finding()!.rules!.map((r) => r.type))}`);
    }
    let result: object | null = null;
    let error: string | null = null;
    const stem = res.timetableFolder ? path.basename(res.timetableFolder).replace(/-(highest|current)$/, "") : "";
    const cutShort = filesCutShort(res.outDir, res.timetableFolder ? path.join(res.outDir, res.timetableFolder) : null, stem);
    if (cutShort) {
      // Not kept: what FET wrote can't be trusted. The job fails with the reason, and its series ends.
      console.log(`job ${job.id}: FET's files were cut short for lack of room in the temporary folder`);
      error = TMP_FULL;
    } else try {
      result = { ...readResult(res.outcome, res.timetableFolder, res.outDir, model, settings.output?.language as string | undefined), ...(finding ? { finding } : {}), ...(chosen ? { teachers: chosen.teachers, goes: chosen.goes } : {}) };
    } catch (e) {
      error = "The result files could not be read back: " + (e as Error).message;
    }
    const placed = (result as any)?.placements?.filter((p: any) => p.day !== null).length;
    // FET's files, compressed. If keeping them all would leave less than the minimum free, only those the app needs are kept.
    const packed = (cutShort ? [] : res.files).map((f) => {
      const data = readFileSync(path.join(res.outDir, f));
      return { path: f, size: data.length, data: pack(data) };
    });
    const bytes = packed.reduce((t, f) => t + f.data.length, 0);
    const short = config.minFreeBytes > 0 && freeBytes(path.dirname(config.db)) - bytes < config.minFreeBytes;
    if (short && result) result = { ...result, trimmed: true, trimmedForSpace: LOW_DISK_FILES };
    db.transaction((tx) => {
      for (const f of packed) if (!short || needed(f.path)) tx.insert(jobFiles).values({ jobId: job.id, ...f }).run();
      const state = res.outcome === "interrupted" ? "stopped" : res.outcome === "rejected" || res.outcome === "error" || error ? "failed" : "finished";
      tx.update(jobs)
        .set({
          state,
          outcome: cutShort ? "error" : res.outcome,
          log: res.stdout.slice(0, 200_000),
          result,
          error: error ?? (state === "failed" ? failure(res.stdout, result as { errors?: string[] } | null) : cut ? INTERRUPTED : null),
          finishedAt: new Date(),
          progress: { placed: placed ?? 0, total, at: Date.now() },
        })
        .where(eq(jobs.id, job.id))
        .run();
      // A person's stop ends the whole series, as in FET, even when this timetable was complete before the stop came.
      if (!byPerson()) nextInSeries(tx, job, state);
      const series = (job.settings as Settings).series;
      if (series) trimSeries(tx, series.id, config.seriesKeepFiles);
    }, IMMEDIATE);
    console.log(`job ${job.id}: ${cutShort ? "error" : res.outcome}, ${packed.length} files`);
  } finally {
    check?.stop();
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function main() {
  const db = openDb(config.db, config.migrations);
  recover(db);
  let lastRecover = Date.now();
  console.log(`worker ${WORKER} ready`);
  const stop = () => (shuttingDown = true);
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  while (!shuttingDown) {
    if (Date.now() - lastRecover > 60_000) {
      recover(db);
      lastRecover = Date.now();
    }
    const job = claim(db);
    if (!job) {
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }
    try {
      await runJob(db, job);
    } catch (e) {
      console.error(`job ${job.id} failed`, e);
      db.update(jobs).set({ state: "failed", error: String((e as Error).message ?? e), finishedAt: new Date() }).where(eq(jobs.id, job.id)).run();
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("worker.js")) main();

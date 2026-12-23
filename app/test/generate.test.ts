// Generating: reading FET's own words about a run, the seeds fet-cl accepts, and the API's limits on jobs.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { LOST, MAX_RESTARTS, recover } from "../src/worker/main.js";
import path from "node:path";
import { openDb } from "../src/db/client.js";
import { jobFiles, jobs } from "../src/db/schema.js";
import { DEFAULT_ENGINE, ENGINE_IDS, ENGINES, engineName } from "../src/engine/engines.js";
import { canRunRattle, offeredEngines } from "../src/engine/available.js";
import { engineBinary, generate, seedProblem } from "../src/engine/fetcl.js";
import { makeApp } from "../src/server/app.js";
import { makeData } from "../src/server/data.js";
import { config } from "../src/server/config.js";
import { readDifficult, readFetMessages } from "../src/translator/results.js";
import { eq } from "drizzle-orm";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { readFet } from "../src/translator/read.js";
import { readResult } from "../src/worker/main.js";

describe("FET's logs", () => {
  it("reads difficult_activities.txt after a time-out (src/cl/fetcl.cpp)", () => {
    const t =
      "\uFEFFFET managed to schedule correctly the first 3 most difficult activities. You can see the initial order of placing the activities in the corresponding output file. The activity which might cause problems might be the next activity in the initial order of evaluation. This activity is listed below:\n\nId: 17 (T: A, S: Maths, St: 9a)\n\n----------\n\nHere are the placed activities which led to an inconsistency, in order, from the first one to the last one (the last one FET failed to schedule and the last ones are most likely the difficult ones):\n\nNo: 1, Id: 4 (T: A, S: Maths, St: 9a)\nNo: 2, Id: 9 (T: B)\n";
    expect(readDifficult(t)).toEqual({ suspect: 17, chain: [4, 9] });
  });
  it("reads it after Impossible", () => {
    const t = "Please check the constraints related to the activity below, which might be impossible to schedule:\n\nNo: 1, Id: 12 (T: A)\n";
    expect(readDifficult(t)).toEqual({ suspect: null, chain: [12] });
  });
  it("reads errors.txt (src/cl/messageboxescl.cpp)", () => {
    const t =
      "\uFEFFTitle: FET warning\nMessage: Cannot optimize for teacher T1, because the number of hours for teacher is 6 and you have only 0 free slots.\nButton 0 text: Skip rest\nButton 1 text: See next\nDefault button: 1\nEscape button: 0\nPressing default button 1\n\nTitle: FET warning\nMessage: Two lines\n\nPlease modify your data\nButton 0 text: Skip rest\n";
    expect(readFetMessages(t)).toEqual(["Cannot optimize for teacher T1, because the number of hours for teacher is 6 and you have only 0 free slots.", "Two lines\n\nPlease modify your data"]);
  });
});

describe("the best timetable so far", () => {
  it("is read from NAME-highest/, whose files are named NAME_...", () => {
    const out = mkdtempSync(path.join(os.tmpdir(), "w4-test-"));
    mkdirSync(path.join(out, "timetables/x-highest"), { recursive: true });
    mkdirSync(path.join(out, "logs"));
    writeFileSync(path.join(out, "timetables/x-highest/x_activities.xml"), "\uFEFF<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Activities_Timetable>\n  <Activity>\n    <Id>1</Id>\n    <Day>Mon</Day>\n    <Hour>1</Hour>\n    <Room></Room>\n  </Activity>\n</Activities_Timetable>\n");
    writeFileSync(path.join(out, "logs/difficult_activities.txt"), "Please check:\n\nNo: 1, Id: 1 (x)\n");
    const model = readFet(FET.replace("<Mode>", "<Days_List><Number_of_Days>1</Number_of_Days><Day><Name>Mon</Name></Day></Days_List><Hours_List><Number_of_Hours>1</Number_of_Hours><Hour><Name>1</Name></Hour></Hours_List><Mode>"));
    if (!model.ok) throw new Error(model.error);
    const r = readResult("timed out", "timetables/x-highest", out, model.model);
    expect(r.placements).toEqual([{ activityId: 1, day: 0, hour: 0, room: "", realRooms: [] }]);
    expect(r.difficult).toEqual({ suspect: null, chain: [1] });
    rmSync(out, { recursive: true });
  });
});

describe("seeds", () => {
  it("accepts what fet-cl accepts", () => {
    expect(seedProblem([1, 2, 3, 4, 5, 6])).toBeNull();
    // FET checks the second component against m1 too, so 4294944443 (m2) passes.
    expect(seedProblem([1, 0, 0, 4294944443, 0, 0])).toBeNull();
    expect(seedProblem([0, 0, 0, 1, 1, 1])).toMatch(/component 1/);
    expect(seedProblem([1, 1, 1, 0, 0, 0])).toMatch(/component 2/);
    expect(seedProblem([4294967087, 1, 1, 1, 1, 1])).toMatch(/s10/);
    expect(seedProblem([1, 1, 1, 1, 1])).toMatch(/six/);
    expect(seedProblem([1, 1, 1, 1, 1, 1.5])).toMatch(/s22/);
  });
});

describe("engines", () => {
  it("has one program for each, the default one being FET_CL itself", () => {
    expect(ENGINES.map((e) => e.id).sort()).toEqual([...ENGINE_IDS].sort());
    expect(engineBinary(DEFAULT_ENGINE, "/x/fet-cl")).toBe("/x/fet-cl");
    expect(engineBinary(undefined, "/x/fet-cl")).toBe("/x/fet-cl"); // a job from before there was a choice
    expect(new Set(ENGINE_IDS.map((id) => engineBinary(id, "/x/fet-cl"))).size).toBe(ENGINE_IDS.length);
    expect(engineName(undefined)).toBeNull();
  });
  it("offers the experimental one only where it is turned on, there, and can run", () => {
    const intel = "processor : 0\nflags\t\t: fpu sse2 fma bmi1 avx2 bmi2\n";
    expect(canRunRattle("x64", intel)).toBe(true);
    expect(canRunRattle("arm64", intel)).toBe(false);
    expect(canRunRattle("x64", intel.replace(" avx2", ""))).toBe(false);
    expect(canRunRattle("x64", "")).toBe(false);
    expect(offeredEngines(false)).toEqual(["faster", "original", "search"]);
    const old = process.env.FET_CL;
    process.env.FET_CL = "/nowhere/fet-cl";
    expect(offeredEngines(true)).not.toContain("rattle");
    if (old === undefined) delete process.env.FET_CL;
    else process.env.FET_CL = old;
  });
  it("runs the chosen program, and says so when it isn't there", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "engine-test-"));
    const old = process.env.FET_CL;
    process.env.FET_CL = path.join(dir, "fet-cl");
    for (const suffix of ["", "-search"]) writeFileSync(path.join(dir, "fet-cl" + suffix), `#!/bin/sh\necho "this is fet-cl${suffix}"\necho Impossible\n`, { mode: 0o755 });
    const run = (engine?: (typeof ENGINE_IDS)[number]) => generate({ fet: "", baseName: "x", timeLimitSeconds: 5, seeds: [1, 2, 3, 4, 5, 6], workDir: dir, engine });
    try {
      expect((await run()).stdout).toContain("this is fet-cl\n");
      expect((await run("search")).stdout).toContain("this is fet-cl-search\n");
      await expect(run("original")).rejects.toThrow(/could not be started/);
    } finally {
      if (old === undefined) delete process.env.FET_CL;
      else process.env.FET_CL = old;
      rmSync(dir, { recursive: true });
    }
  });
});

config.devSignIn = true;
const db = openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"));
const app = makeApp(makeData(db));
const ORIGIN = "http://localhost";
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activities_List><Activity><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;

async function signIn(email: string) {
  const res = await app.request("/api/v1/dev/sign-in", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Host: "localhost" }, body: JSON.stringify({ email, name: email }) });
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const me = await (await app.request("/api/v1/me", { headers: { Cookie: cookie } })).json();
  return { cookie, org: me.orgs[0].id as string };
}

describe("jobs", () => {
  it("allows one generation per timetable and a few per organisation, checks seeds, and keeps a result", async () => {
    const a = await signIn("jobs@example.org");
    const h = { Cookie: a.cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" };
    const upload = async () => (await (await app.request(`/api/v1/orgs/${a.org}/timetables?name=made-up.fet`, { method: "POST", headers: { ...h, "Content-Type": "application/octet-stream" }, body: FET })).json()).id as string;
    const start = (tt: string, body: object = {}) => app.request(`/api/v1/orgs/${a.org}/timetables/${tt}/jobs`, { method: "POST", headers: h, body: JSON.stringify(body) });
    const t1 = await upload();
    expect((await start(t1, { seeds: [0, 0, 0, 1, 1, 1] })).status).toBe(422);
    const first = await start(t1, { timeLimitSeconds: 5, seeds: [1, 2, 3, 4, 5, 6] });
    expect(first.status).toBe(201);
    const { id } = await first.json();
    const engineOf = (job: string) => (db.select().from(jobs).where(eq(jobs.id, job)).get()!.settings as { engine?: string }).engine;
    expect(engineOf(id)).toBe(DEFAULT_ENGINE);
    expect((await start(await upload(), { engine: "rattle" })).status).toBe(422); // not turned on
    expect((await start(await upload(), { engine: "/bin/sh" })).status).toBe(400);
    expect((await start(t1)).status).toBe(409);
    const max = config.maxActiveJobsPerOrg;
    for (let i = 1; i < max; i++) {
      const r = await start(await upload(), { engine: "search" });
      expect(r.status).toBe(201);
      expect(engineOf((await r.json()).id)).toBe("search");
    }
    expect((await start(await upload())).status).toBe(429);

    // The job as the worker leaves it: a timetable folder with FET's data-and-timetable file.
    const placed = FET.replace("</Activities_List>", "</Activities_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime></Time_Constraints_List>");
    const folder = "timetables/timetable";
    db.update(jobs).set({ state: "finished", outcome: "solved", result: { outcome: "solved", folder, placements: [] } }).where(eq(jobs.id, id)).run();
    db.insert(jobFiles).values({ jobId: id, path: `${folder}/timetable_data_and_timetable.fet`, size: placed.length, data: Buffer.from(placed) }).run();
    const keep = await app.request(`/api/v1/orgs/${a.org}/jobs/${id}/keep`, { method: "POST", headers: h });
    expect(keep.status).toBe(201);
    expect((await keep.json()).revision).toBe(2);
    const revs = await (await app.request(`/api/v1/orgs/${a.org}/timetables/${t1}/revisions`, { headers: h })).json();
    expect(revs[0].edit.op).toBe("keepTimetable");
    // That one has ended, so this timetable may generate again, which fills the organisation's places once more.
    expect((await start(t1)).status).toBe(201);
    expect((await start(await upload())).status).toBe(429);
  });
});

describe("a job whose worker stopped", () => {
  it("starts again from the beginning, with the same seeds, up to MAX_RESTARTS times; then it is failed as lost", async () => {
    const a = await signIn("lost@example.org");
    const h = { Cookie: a.cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" };
    const tt = (await (await app.request(`/api/v1/orgs/${a.org}/timetables?name=made-up.fet`, { method: "POST", headers: { ...h, "Content-Type": "application/octet-stream" }, body: FET })).json()).id as string;
    const { id } = await (await app.request(`/api/v1/orgs/${a.org}/timetables/${tt}/jobs`, { method: "POST", headers: h, body: JSON.stringify({ seeds: [1, 2, 3, 4, 5, 6] }) })).json();
    const get = () => db.select().from(jobs).where(eq(jobs.id, id)).get()!;
    const silent = () => db.update(jobs).set({ state: "running", worker: "gone", startedAt: new Date(0), progress: { placed: 3, total: 4, at: 0 } }).where(eq(jobs.id, id)).run();
    for (let i = 1; i <= MAX_RESTARTS; i++) {
      silent();
      recover(db);
      const j = get();
      expect([j.state, j.worker, j.progress, (j.settings as { restarts?: number }).restarts, j.seeds]).toEqual(["queued", null, null, i, [1, 2, 3, 4, 5, 6]]);
    }
    silent();
    recover(db);
    expect([get().state, get().outcome, get().error]).toEqual(["failed", "lost", LOST]);
    // One that wrote its progress lately is left running.
    db.update(jobs).set({ state: "running", settings: { timeLimitSeconds: 60 }, progress: { placed: 1, total: 4, at: Date.now() } }).where(eq(jobs.id, id)).run();
    recover(db);
    expect(get().state).toBe("running");
  });
});

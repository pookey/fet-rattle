// FET's "Generate multiple": several timetables one after another (src/engine/series.ts, src/worker/main.ts nextInSeries).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { eq } from "drizzle-orm";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/db/client.js";
import { jobs, timetables } from "../src/db/schema.js";
import { M1, M2, seedProblem } from "../src/engine/fetcl.js";
import { goesOn, seriesOrder, seriesSeeds, type Series } from "../src/engine/series.js";
import { config } from "../src/server/config.js";
import { makeApp } from "../src/server/app.js";
import { makeData } from "../src/server/data.js";
import { nextInSeries } from "../src/worker/main.js";

describe("the seeds of each timetable", () => {
  it("follow FET's rule for its threads: (g * n + t) in each component, modulo m1 and m2", () => {
    const g = [1, 2, 3, 4, 5, 6];
    expect(seriesSeeds(g, 1, 10)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(seriesSeeds(g, 10, 10)).toEqual([19, 29, 39, 49, 59, 69]);
    const big = [M1 - 1, M1 - 2, 7, M2 - 1, 8, 9];
    // (m - 1) * 3 + 1 = 3m - 2, which is m - 2 modulo m.
    expect(seriesSeeds(big, 2, 3)).toEqual([M1 - 2, M1 - 5, 22, M2 - 2, 25, 28]);
  });
  it("use (g * n + n) when the three of a component would all be zero", () => {
    // fet-cl takes second components up to m1 - 1 (seedProblem), so m2 itself is a seed that FET's rule makes zero.
    const g = [1, 1, 1, M2, M2, M2];
    expect(seedProblem(g)).toBeNull();
    expect(seriesSeeds(g, 1, 4)).toEqual([4, 4, 4, 4, 4, 4]);
    expect(seriesSeeds(g, 2, 4)).toEqual([5, 5, 5, 1, 1, 1]);
  });
  it("are always seeds fet-cl takes", () => {
    for (const g of [[1, 2, 3, 4, 5, 6], [M1 - 1, M1 - 1, M1 - 1, M1 - 1, M1 - 1, M1 - 1], [0, 0, 1, M2, M2, M2]])
      for (let n = 1; n <= 20; n++) expect(seedProblem(seriesSeeds(g, n, 20))).toBeNull();
  });
});

describe("a series", () => {
  const s: Series = { id: "s", number: 2, count: 3, seeds: [1, 2, 3, 4, 5, 6] };
  it("goes on after a timetable that ended, also impossible or out of time, but not after the last, a stop or a failure", () => {
    expect(goesOn(s, "finished")).toBe(true);
    expect(goesOn({ ...s, number: 3 }, "finished")).toBe(false);
    expect(goesOn(s, "stopped")).toBe(false);
    expect(goesOn(s, "failed")).toBe(false);
  });
  it("is listed as FET's sorted report: complete ones by soft conflicts, a stable sort; then the rest, most placed first", () => {
    const e = (number: number, outcome: string | null, softTotal: string | null, placed: number, state = "finished") => ({ id: String(number), number, state, outcome, softTotal, placed });
    const list = [e(1, "timed out", null, 50), e(2, "solved", "12.50", 60), e(3, "solved", "3.00", 60), e(4, "impossible", null, 55), e(5, "solved", "3.00", 60), e(6, null, null, 0, "running"), e(7, "interrupted", null, 58, "stopped")];
    expect(seriesOrder(list).map((x) => x.number)).toEqual([3, 5, 2, 7, 4, 1, 6]);
  });
});

config.devSignIn = true;
const db = openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"));
const app = makeApp(makeData(db));
const ORIGIN = "http://localhost";
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activities_List><Activity><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;

describe("generating several timetables", () => {
  it("starts the first with its own seeds, and the worker queues each next one from the same revision when one ends", async () => {
    const res = await app.request("/api/v1/dev/sign-in", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Host: "localhost" }, body: JSON.stringify({ email: "series@example.org", name: "series" }) });
    const cookie = res.headers.get("set-cookie")!.split(";")[0];
    const org = (await (await app.request("/api/v1/me", { headers: { Cookie: cookie } })).json()).orgs[0].id as string;
    const h = { Cookie: cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" };
    const tt = (await (await app.request(`/api/v1/orgs/${org}/timetables?name=made-up.fet`, { method: "POST", headers: { ...h, "Content-Type": "application/octet-stream" }, body: FET })).json()).id as string;
    const start = (body: object) => app.request(`/api/v1/orgs/${org}/timetables/${tt}/jobs`, { method: "POST", headers: h, body: JSON.stringify(body) });
    expect((await start({ count: 0 })).status).toBe(400);
    expect((await start({ count: 1001 })).status).toBe(400);
    const r = await start({ timeLimitSeconds: 5, seeds: [1, 2, 3, 4, 5, 6], count: 3 });
    expect(r.status).toBe(201);
    const get = (id: string) => db.select().from(jobs).where(eq(jobs.id, id)).get()!;
    let job = get((await r.json()).id);
    const series = (job.settings as { series: Series }).series;
    expect([series.number, series.count, series.seeds, job.seeds]).toEqual([1, 3, [1, 2, 3, 4, 5, 6], [3, 6, 9, 12, 15, 18]]);
    // Only one generation of a timetable at a time, a series too.
    expect((await start({ count: 2 })).status).toBe(409);

    const ids = [job.id];
    for (const n of [2, 3]) {
      db.update(jobs).set({ state: "finished", outcome: n === 2 ? "timed out" : "solved", settings: { ...(job.settings as object), restarts: 1 } }).where(eq(jobs.id, job.id)).run();
      const next = nextInSeries(db, get(job.id), "finished");
      expect(next).not.toBeNull();
      job = get(next!);
      ids.push(job.id);
      const s = (job.settings as { series: Series; restarts?: number });
      expect([job.state, job.revision, s.series.number, s.restarts, job.seeds]).toEqual(["queued", 1, n, undefined, seriesSeeds([1, 2, 3, 4, 5, 6], n, 3)]);
    }
    expect(nextInSeries(db, get(job.id), "finished")).toBeNull();
    // The list carries what the series' list needs, the soft conflicts' total among it.
    db.update(jobs).set({ state: "finished", outcome: "solved", result: { softConflicts: { broken: 1, total: "2.50", list: [] } } }).where(eq(jobs.id, job.id)).run();
    const listed = await (await app.request(`/api/v1/orgs/${org}/timetables/${tt}/jobs`, { headers: h })).json();
    type Listed = { settings: { series?: Series }; softTotal: string | null };
    const mine = (listed as Listed[]).filter((j) => j.settings.series?.id === series.id).sort((a, b) => a.settings.series!.number - b.settings.series!.number);
    expect(mine.map((j) => j.softTotal)).toEqual([null, null, "2.50"]);
    // Not after a stop, nor once the timetable is gone.
    expect(nextInSeries(db, { ...get(ids[0]) }, "stopped")).toBeNull();
    db.delete(timetables).where(eq(timetables.id, tt)).run();
    expect(nextInSeries(db, get(ids[0]) ?? { orgId: org, timetableId: tt, revision: 1, settings: { timeLimitSeconds: 5, series }, createdBy: null }, "finished")).toBeNull();
  });
});

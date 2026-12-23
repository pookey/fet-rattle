// Keeping generations from filling the disk (src/server/disk.ts, src/worker/main.ts trimSeries, src/db/backup.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { backUp } from "../src/db/backup.js";
import { openDb } from "../src/db/client.js";
import { jobFiles, jobs, memberships, timetables } from "../src/db/schema.js";
import { readFet } from "../src/translator/read.js";
import { makeApp } from "../src/server/app.js";
import { config } from "../src/server/config.js";
import { makeData } from "../src/server/data.js";
import { enoughDisk, filesCutShort, LOW_DISK, needed, pack, TMP_FULL, TMP_SLACK, unpack } from "../src/server/disk.js";
import { trimSeries } from "../src/worker/main.js";

const migrations = path.resolve(import.meta.dirname, "../drizzle");
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activities_List><Activity><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;
const ORIGIN = "http://localhost";
config.devSignIn = true;

/** Signs in with a new organisation, and makes a timetable in it. */
function setUp(db: ReturnType<typeof openDb>, email: string) {
  const data = makeData(db);
  const { personId } = data.signInDev(email, "Someone");
  const orgId = db.select({ orgId: memberships.orgId }).from(memberships).where(eq(memberships.personId, personId)).get()!.orgId;
  const s = data.authorize(personId, orgId, "edit");
  const r = readFet(Buffer.from(FET));
  if (!r.ok) throw new Error(r.error);
  const tt = data.createTimetable(s, "made-up", "made-up.fet", r.model, { op: "import" });
  return { data, s, tt };
}

describe("FET's files as stored", () => {
  it("are compressed, and read back the same; files stored before, uncompressed, read back as they are", () => {
    const html = Buffer.from("<html>" + "<td>Maths</td>".repeat(1000) + "</html>");
    const stored = pack(html);
    expect(stored.length).toBeLessThan(html.length / 10);
    expect(unpack(stored).equals(html)).toBe(true);
    expect(unpack(html).equals(html)).toBe(true);
    expect(unpack(Buffer.from("")).length).toBe(0);
  });
  it("that the app needs are the placements, soft conflicts, seeds and FET's data-and-timetable file", () => {
    for (const f of ["timetables/x/x_activities.xml", "timetables/x/x_soft_conflicts.txt", "timetables/x/x_random_seed_before.txt", "timetables/x/x_random_seed_after.txt", "timetables/x-highest/x_data_and_timetable.fet"]) expect(needed(f)).toBe(true);
    for (const f of ["timetables/x/x_teachers_days_horizontal.html", "timetables/x/x_stylesheet.css", "timetables/x/x_teachers.xml", "csv/x/x_timetable.csv", "logs/result.txt"]) expect(needed(f)).toBe(false);
  });
});

describe("free space", () => {
  it("is enough only when both the database's disk and the temporary folder's have the minimum", () => {
    const tmp = os.tmpdir();
    const free = (data: number, t: number) => (d: string) => (d === "/data" ? data : d === tmp ? t : -1);
    expect(enoughDisk("/data/fet.db", 100, 10, free(100, 10))).toBe(true);
    expect(enoughDisk("/data/fet.db", 100, 10, free(99, 1000))).toBe(false);
    expect(enoughDisk("/data/fet.db", 100, 10, free(1000, 9))).toBe(false);
    expect(enoughDisk("/data/fet.db", 0, 10, free(0, 10))).toBe(true);
    expect(enoughDisk("/data/fet.db", 100, 0, free(100, 0))).toBe(true);
  });
  it("short: a generation is refused with a clear message, and a series can't be longer than the limit", async () => {
    const db = openDb(":memory:", migrations);
    const app = makeApp(makeData(db));
    const res = await app.request("/api/v1/dev/sign-in", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Host: "localhost" }, body: JSON.stringify({ email: "disk@example.org", name: "disk" }) });
    const cookie = res.headers.get("set-cookie")!.split(";")[0];
    const org = (await (await app.request("/api/v1/me", { headers: { Cookie: cookie } })).json()).orgs[0].id as string;
    const h = { Cookie: cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" };
    const tt = (await (await app.request(`/api/v1/orgs/${org}/timetables?name=made-up.fet`, { method: "POST", headers: { ...h, "Content-Type": "application/octet-stream" }, body: FET })).json()).id as string;
    const start = (body: object) => app.request(`/api/v1/orgs/${org}/timetables/${tt}/jobs`, { method: "POST", headers: h, body: JSON.stringify(body) });
    expect((await start({ count: config.maxSeries + 1 })).status).toBe(400);
    const min = config.minFreeBytes;
    config.minFreeBytes = 1e18;
    try {
      const r = await start({});
      expect(r.status).toBe(507);
      expect((await r.json()).error).toBe(LOW_DISK);
    } finally {
      config.minFreeBytes = min;
    }
    expect((await start({ count: config.maxSeries })).status).toBe(201);
  });
});

describe("a series", () => {
  it("keeps all of FET's files only for its best few and a published one", async () => {
    const db = openDb(":memory:", migrations);
    const { data, s, tt } = setUp(db, "trim@example.org");
    const series = { id: "s1", count: 4, seeds: [1, 2, 3, 4, 5, 6] };
    const add = (number: number, outcome: string, total: string | null, placed: number) => {
      const id = `j${number}`;
      db.insert(jobs).values({ id, orgId: s.orgId, timetableId: tt, revision: 1, state: "finished", outcome, settings: { timeLimitSeconds: 5, series: { ...series, number } }, seeds: [1, 2, 3, 4, 5, 6], progress: { placed, total: 9, at: 0 }, result: total === null ? { placements: [] } : { softConflicts: { broken: 1, total, list: [] } } }).run();
      for (const f of ["timetables/x/x_activities.xml", "timetables/x/x_teachers_days_horizontal.html", "timetables/x/x_data_and_timetable.fet"]) db.insert(jobFiles).values({ jobId: id, path: f, size: 1, data: pack(Buffer.from("x")) }).run();
    };
    add(1, "solved", "5.00", 9);
    add(2, "solved", "1.00", 9);
    add(3, "timed out", null, 7);
    add(4, "solved", "3.00", 9);
    db.update(timetables).set({ publishedJobId: "j3" }).where(eq(timetables.id, tt)).run();
    expect(trimSeries(db, "s1", 2)).toBe(1); // the best two are 2 and 4; 3 is published; 1 is trimmed
    const files = (id: string) => db.select({ path: jobFiles.path }).from(jobFiles).where(eq(jobFiles.jobId, id)).all().map((f) => f.path).sort();
    expect(files("j1")).toEqual(["timetables/x/x_activities.xml", "timetables/x/x_data_and_timetable.fet"]);
    for (const id of ["j2", "j3", "j4"]) expect(files(id).length).toBe(3);
    const result = (id: string) => db.select().from(jobs).where(eq(jobs.id, id)).get()!.result as { trimmed?: boolean; softConflicts?: unknown };
    expect(result("j1")).toMatchObject({ trimmed: true, softConflicts: { total: "5.00" } });
    expect(result("j2").trimmed).toBeUndefined();
    expect(trimSeries(db, "s1", 2)).toBe(0);
    // The files of a kept timetable still read back whole.
    expect(data.getJobFile(s, "j1", "timetables/x/x_data_and_timetable.fet").data.toString()).toBe("x");
    // Fewer kept: one more goes.
    expect(trimSeries(db, "s1", 1)).toBe(1);
    expect(files("j4").length).toBe(2);
  });
});

describe("a backup", () => {
  it("leaves out FET's files of generations that aren't published", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "disk-"));
    try {
      const file = path.join(dir, "fet.db");
      const db = openDb(file, migrations);
      const { s, tt } = setUp(db, "backup-files@example.org");
      for (const id of ["a", "b"]) {
        db.insert(jobs).values({ id, orgId: s.orgId, timetableId: tt, revision: 1, state: "finished", outcome: "solved", settings: { timeLimitSeconds: 5 }, seeds: [1, 2, 3, 4, 5, 6], result: { placements: [] } }).run();
        db.insert(jobFiles).values({ jobId: id, path: "f.html", size: 1, data: pack(Buffer.from("x")) }).run();
      }
      db.update(timetables).set({ publishedJobId: "b" }).where(eq(timetables.id, tt)).run();
      const copy = new Database(await backUp(file, path.join(dir, "b"), 2), { readonly: true });
      expect(copy.prepare("select job_id from job_files").all()).toEqual([{ job_id: "b" }]);
      expect(copy.prepare("select count(*) n from jobs").get()).toEqual({ n: 2 });
      copy.close();
      expect(db.select().from(jobFiles).all().length).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const ACTIVITY = "  <Activity>\n    <Id>1</Id>\n    <Day>Monday</Day>\n    <Hour>08:00</Hour>\n    <Room></Room>\n  </Activity>\n";

describe("FET's files cut short for lack of room", () => {
  const dir = () => mkdtempSync(path.join(os.tmpdir(), "cut-"));
  const plenty = () => 10 * 1024 * 1024;
  const whole = (d: string) => {
    // Longer than the part read from the end of each file.
    writeFileSync(path.join(d, "x_activities.xml"), '<?xml version="1.0" encoding="UTF-8"?>\n<Activities_Timetable>\n' + ACTIVITY.repeat(20) + "</Activities_Timetable>\n");
    writeFileSync(path.join(d, "x_data_and_timetable.fet"), "<fet>\n</fet>\n");
  };
  it("are whole when both files end as FET ends them and there was room left", () => {
    const d = dir();
    whole(d);
    expect(filesCutShort(d, d, "x", plenty)).toBe(false);
    expect(filesCutShort(d, null, "x", plenty)).toBe(false);
    rmSync(d, { recursive: true });
  });
  it("are cut short in the middle of the activities", () => {
    const d = dir();
    whole(d);
    writeFileSync(path.join(d, "x_activities.xml"), '<?xml version="1.0" encoding="UTF-8"?>\n<Activities_Timetable>\n' + ACTIVITY.repeat(3) + "  <Activity>\n    <Id>4</Id>");
    expect(filesCutShort(d, d, "x", plenty)).toBe(true);
    rmSync(d, { recursive: true });
  });
  it("are cut short with less than 1 MB left, a missing or cut activities file, or a cut data file", () => {
    const d = dir();
    whole(d);
    expect(filesCutShort(d, d, "x", () => TMP_SLACK - 1)).toBe(true);
    expect(filesCutShort(d, null, "x", () => 0)).toBe(true);
    writeFileSync(path.join(d, "x_data_and_timetable.fet"), "<fet>\n<Activities_List>");
    expect(filesCutShort(d, d, "x", plenty)).toBe(true);
    whole(d);
    writeFileSync(path.join(d, "x_activities.xml"), "");
    expect(filesCutShort(d, d, "x", plenty)).toBe(true);
    rmSync(path.join(d, "x_activities.xml"));
    expect(filesCutShort(d, d, "x", plenty)).toBe(true);
    rmSync(d, { recursive: true });
  });
  it("say what to do", () => {
    expect(TMP_FULL).toMatch(/HTML level/);
    expect(TMP_FULL).toMatch(/FET_MIN_FREE_TMP_MB/);
  });
});

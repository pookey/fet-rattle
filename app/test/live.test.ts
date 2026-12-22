// W6 on an in-memory database: following a timetable live, edits made at the same time, a generation's files in one download,
// and publishing by link.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { unzipSync } from "fflate";
import path from "node:path";
import { openDb } from "../src/db/client.js";
import { jobFiles, jobs } from "../src/db/schema.js";
import { makeApp } from "../src/server/app.js";
import { makeData } from "../src/server/data.js";
import { config } from "../src/server/config.js";

config.devSignIn = true;
config.liveIntervalMs = 20;
const db = openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"));
const data = makeData(db);
const app = makeApp(data);
const ORIGIN = "http://localhost";
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Institution_Name>A made-up school</Institution_Name><Comments>Private notes</Comments><Days_List><Number_of_Days>1</Number_of_Days><Day><Name>Mon</Name></Day></Days_List><Hours_List><Number_of_Hours>2</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour></Hours_List><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Teachers_List><Teacher><Name>Made-up teacher</Name></Teacher></Teachers_List><Activities_List><Activity><Teacher>Made-up teacher</Teacher><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active><Comments>Not for the public</Comments></Activity></Activities_List></fet>`;

const call = (cookie: string, method: string, url: string, body?: unknown, type = "application/json") =>
  app.request("/api/v1" + url, { method, headers: { Cookie: cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": type }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });

async function setUp(tag: string) {
  const owner = `fet_session=${data.signInDev(`owner-${tag}@example.org`, "Olive Owner").token}`;
  const org = (await (await call(owner, "GET", "/me")).json()).orgs[0].id as string;
  await call(owner, "POST", `/orgs/${org}/invitations`, { email: `ed-${tag}@example.org`, role: "editor" });
  const editor = `fet_session=${data.signInDev(`ed-${tag}@example.org`, "Eddie Editor").token}`;
  const tt = (await (await call(owner, "POST", `/orgs/${org}/timetables?name=made-up.fet`, FET, "application/octet-stream")).json()).id as string;
  return { owner, editor, org, tt };
}

/** Reads server-sent events from a response until `until` says stop, or a second passes. */
const readers = new WeakMap<Response, { reader: ReadableStreamDefaultReader<Uint8Array>; buf: string }>();
async function events(r: Response, until: (seen: { event: string; data: any }[]) => boolean) {
  if (!readers.has(r)) readers.set(r, { reader: r.body!.getReader(), buf: "" });
  const st = readers.get(r)!;
  const reader = st.reader;
  const seen: { event: string; data: any }[] = [];
  let buf = st.buf;
  const end = Date.now() + 2000;
  while (Date.now() < end && !until(seen)) {
    const chunk = await Promise.race([reader.read(), new Promise<null>((ok) => setTimeout(() => ok(null), 200))]);
    if (!chunk || chunk.done) continue;
    buf += new TextDecoder().decode(chunk.value);
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(block)?.[1];
      const d = /^data: (.*)$/m.exec(block)?.[1];
      if (ev && d) seen.push({ event: ev, data: JSON.parse(d) });
    }
  }
  st.buf = buf;
  return { seen, close: () => reader.cancel() };
}

describe("following a timetable", () => {
  it("tells everyone who has it open of new revisions and of each other", async () => {
    const w = await setUp("live");
    const a = await call(w.owner, "GET", `/orgs/${w.org}/timetables/${w.tt}/events`);
    expect(a.headers.get("content-type")).toContain("text/event-stream");
    const first = await events(a, (s) => s.some((e) => e.event === "here") && s.some((e) => e.event === "state"));
    expect(first.seen.find((e) => e.event === "state")!.data.head.number).toBe(1);
    expect(first.seen.find((e) => e.event === "here")!.data.map((h: { name: string }) => h.name)).toEqual(["Olive Owner"]);

    const b = await call(w.editor, "GET", `/orgs/${w.org}/timetables/${w.tt}/events`);
    const joined = await events(a, (s) => s.some((e) => e.event === "here" && e.data.length === 2));
    expect(joined.seen.at(-1)!.data.map((h: { name: string }) => h.name)).toEqual(["Eddie Editor", "Olive Owner"]);

    await call(w.editor, "POST", `/orgs/${w.org}/timetables/${w.tt}/edits`, { base: 1, edit: { op: "add", what: "teacher", name: "Another teacher" } });
    const edited = await events(a, (s) => s.some((e) => e.event === "state" && e.data.head.number === 2));
    const st = edited.seen.find((e) => e.event === "state" && e.data.head.number === 2)!.data;
    expect(st.head.author).toBe("Eddie Editor");
    expect(st.head.edit).toEqual({ op: "add", what: "teacher", name: "Another teacher" });

    // Removed from the organisation: the stream ends.
    const editorId = (await (await call(w.editor, "GET", "/me")).json()).person.id;
    await call(w.owner, "DELETE", `/orgs/${w.org}/members/${editorId}`);
    const rb = b.body!.getReader(); // not read before
    let done = false;
    for (let i = 0; i < 50 && !done; i++) done = (await rb.read()).done;
    expect(done).toBe(true);
    const left = await events(a, (s) => s.some((e) => e.event === "here" && e.data.length === 1));
    expect(left.seen.at(-1)!.data.map((h: { name: string }) => h.name)).toEqual(["Olive Owner"]);
    await first.close();
  });

  it("keeps every edit made at the same time, each in its own revision", async () => {
    const w = await setUp("together");
    const names = Array.from({ length: 30 }, (_, i) => `Teacher ${i}`);
    const results = await Promise.all(names.map((name, i) => call(i % 2 ? w.owner : w.editor, "POST", `/orgs/${w.org}/timetables/${w.tt}/edits`, { base: 1, edit: { op: "add", what: "teacher", name } })));
    const numbers = await Promise.all(results.map(async (r) => (await r.json()).revision as number));
    expect(numbers.sort((x, y) => x - y)).toEqual(Array.from({ length: 30 }, (_, i) => i + 2));
    const fet = await (await call(w.owner, "GET", `/orgs/${w.org}/timetables/${w.tt}/fet`)).text();
    for (const n of names) expect(fet).toContain(`<Name>${n}</Name>`);
    // One that no longer applies is refused, with FET's reason.
    await call(w.owner, "POST", `/orgs/${w.org}/timetables/${w.tt}/edits`, { base: 31, edit: { op: "remove", what: "teacher", name: "Teacher 3" } });
    const late = await call(w.editor, "POST", `/orgs/${w.org}/timetables/${w.tt}/edits`, { base: 31, edit: { op: "rename", what: "teacher", name: "Teacher 3", newName: "Teacher three" } });
    expect(late.status).toBe(422);
  });
});

describe("downloads and publishing", () => {
  async function finishedJob(w: Awaited<ReturnType<typeof setUp>>) {
    const id = (await (await call(w.owner, "POST", `/orgs/${w.org}/timetables/${w.tt}/jobs`, { timeLimitSeconds: 10 })).json()).id as string;
    db.update(jobs).set({ state: "finished", outcome: "solved", result: { placements: [{ activityId: 1, day: 0, hour: 1, room: "", realRooms: [] }] } }).where(eq(jobs.id, id)).run();
    db.insert(jobFiles).values([{ jobId: id, path: "timetables/x/x_teachers.html", size: 5, data: Buffer.from("<p>T</p>") }, { jobId: id, path: "timetables/x/x_activities.xml", size: 3, data: Buffer.from("<a/>") }]).run();
    return id;
  }

  it("gives a generation's files as one zip", async () => {
    const w = await setUp("zip");
    const job = await finishedJob(w);
    const r = await call(w.editor, "GET", `/orgs/${w.org}/jobs/${job}/zip`);
    expect(r.headers.get("content-type")).toBe("application/zip");
    const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(["timetables/x/x_activities.xml", "timetables/x/x_teachers.html"]);
    expect(new TextDecoder().decode(files["timetables/x/x_teachers.html"])).toBe("<p>T</p>");
  });

  it("publishes one generation by link, to anyone, and a new link each time", async () => {
    const w = await setUp("publish");
    const queued = (await (await call(w.owner, "POST", `/orgs/${w.org}/timetables/${w.tt}/jobs`, { timeLimitSeconds: 10 })).json()).id;
    expect((await call(w.owner, "POST", `/orgs/${w.org}/timetables/${w.tt}/publish`, { job: queued })).status).toBe(422);
    await call(w.owner, "POST", `/orgs/${w.org}/jobs/${queued}/stop`);
    const job = await finishedJob(w);
    expect((await call(w.editor, "POST", `/orgs/${w.org}/timetables/${w.tt}/publish`, { job })).status).toBe(403);
    const link = (await (await call(w.owner, "POST", `/orgs/${w.org}/timetables/${w.tt}/publish`, { job })).json()).link as string;
    const seen = await app.request(`/api/v1/p/${link}`);
    expect(seen.status).toBe(200);
    const body = await seen.json();
    expect(body).toMatchObject({ name: "made-up", model: { institution: "A made-up school", teachers: [{ name: "Made-up teacher" }] }, placements: [{ activityId: 1, day: 0, hour: 1 }] });
    const text = JSON.stringify(body);
    for (const secret of ["Private notes", "Not for the public", "timeConstraints", "comments"]) expect(text).not.toContain(secret);
    expect((await (await call(w.owner, "GET", `/orgs/${w.org}/timetables/${w.tt}`)).json()).publishedLink).toBe(link);

    const again = (await (await call(w.owner, "POST", `/orgs/${w.org}/timetables/${w.tt}/publish`, { job })).json()).link;
    expect(again).not.toBe(link);
    expect((await app.request(`/api/v1/p/${link}`)).status).toBe(404);
    // A suspended organisation's links show nothing.
    const admin = data.signInDev("admin-publish@example.org", "Admin");
    config.admins = ["admin-publish@example.org"];
    await call(`fet_session=${admin.token}`, "POST", `/admin/orgs/${w.org}/suspend`, { suspended: true });
    expect((await app.request(`/api/v1/p/${again}`)).status).toBe(404);
    await call(`fet_session=${admin.token}`, "POST", `/admin/orgs/${w.org}/suspend`, { suspended: false });
    expect((await app.request(`/api/v1/p/${again}`)).status).toBe(200);
    expect((await call(w.owner, "DELETE", `/orgs/${w.org}/timetables/${w.tt}/publish`)).status).toBe(200);
    expect((await app.request(`/api/v1/p/${again}`)).status).toBe(404);
  });
});

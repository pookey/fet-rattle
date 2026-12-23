// The printed pages' logic: whose lessons a week holds, how overlapping lessons share it, the notes, the hours left out; and the
// saved settings and logo through the API, with what a published link then shows.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { eq } from "drizzle-orm";
import path from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/db/client.js";
import { jobs } from "../src/db/schema.js";
import { logoType } from "../src/print/logo.js";
import { PRINT_DEFAULTS, schoolName, sheetGrid, sheetSize } from "../src/print/settings.js";
import { blocksOf, lessonsOf, notesOf, usedHours, type WeekModel } from "../src/print/week.js";
import { makeApp } from "../src/server/app.js";
import { config } from "../src/server/config.js";
import { makeData } from "../src/server/data.js";

const named = (...l: string[]) => l.map((name) => ({ name, longName: "" }));
const act = (id: number, subject: string, teachers: string[], students: string[], duration = 1) => ({ id, subject, teachers, students, duration });
const model: WeekModel = {
  days: named("Mon", "Tue"),
  hours: named("1", "2", "3", "4", "5", "6"),
  studentsSets: [
    { name: "Y7", below: ["7A", "7B"] },
    { name: "7A", below: ["7A1"] },
    { name: "7B", below: [] },
    { name: "7A1", below: [] },
  ],
  activities: [act(1, "Maths", ["Ann"], ["7A"], 2), act(2, "Art", ["Bob"], ["7A1"]), act(3, "Maths", ["Ann"], ["7A"]), act(4, "PE", ["Cy", "Bob"], ["Y7"]), act(5, "Music", ["Cy"], ["7B"])],
};
const at = (activityId: number, day: number | null, hour: number | null, room = "", realRooms: string[] = []) => ({ activityId, day, hour, room, realRooms });
const placements = [at(1, 0, 1, "R1"), at(2, 0, 2, "V", ["R1"]), at(3, 1, 1), at(4, 1, 3), at(5, null, null)];
const ids = (view: "teachers" | "students" | "rooms", of: string) => lessonsOf(model, placements, view, of).map((l) => l.activity.id);

describe("a week", () => {
  it("holds the lessons of a teacher, of a students set with its parts and what it is part of, or of a room", () => {
    expect(ids("teachers", "Bob")).toEqual([2, 4]);
    expect(ids("students", "7A")).toEqual([1, 2, 3, 4]);
    expect(ids("students", "7B")).toEqual([4, 5]);
    expect(ids("students", "7A1")).toEqual([1, 2, 3, 4]);
    expect(ids("rooms", "R1")).toEqual([1, 2]);
    expect(lessonsOf(model, placements, "students", "7B").find((l) => l.activity.id === 5)).toMatchObject({ day: null, hour: null });
  });

  it("keeps a lesson that starts while a longer one is on", () => {
    const l = (id: string, hour: number, duration: number) => ({ id, hour, duration });
    const [long, late, after, same] = [l("long", 1, 2), l("late", 2, 2), l("after", 4, 1), l("same", 1, 2)];
    const blocks = blocksOf([after, late, long, same], 6);
    expect(blocks).toEqual([
      { hour: 1, span: 3, lanes: [[{ hour: 1, span: 2, items: [long, same] }], [{ hour: 2, span: 2, items: [late] }]] },
      { hour: 4, span: 1, lanes: [[{ hour: 4, span: 1, items: [after] }]] },
    ]);
    // A free lane is used again, and the end of the day cuts a lesson off.
    const [a, b, c] = [l("a", 0, 4), l("b", 0, 1), l("c", 2, 9)];
    expect(blocksOf([a, b, c], 6)).toEqual([{ hour: 0, span: 6, lanes: [[{ hour: 0, span: 4, items: [a] }], [{ hour: 0, span: 1, items: [b] }, { hour: 2, span: 4, items: [c] }]] }]);
  });

  it("says who teaches what, with periods", () => {
    expect(notesOf("students", "7A", lessonsOf(model, placements, "students", "7A"))).toEqual([
      { subject: "Art", teachers: ["Bob"], classes: [{ students: ["7A1"], periods: 1 }] },
      { subject: "Maths", teachers: ["Ann"], classes: [{ students: [], periods: 3 }] },
      { subject: "PE", teachers: ["Cy", "Bob"], classes: [{ students: ["Y7"], periods: 1 }] },
    ]);
    expect(notesOf("teachers", "Bob", lessonsOf(model, placements, "teachers", "Bob")).map((n) => n.teachers)).toEqual([[], ["Cy"]]);
    const two = [act(1, "Maths", ["Ann"], ["7B"]), act(2, "Maths", ["Ann"], ["7A"], 2), act(3, "Maths", ["Ann"], ["7B"], 2)].map((activity) => ({ activity, day: 0, hour: 0, room: "" }));
    expect(notesOf("teachers", "Ann", two)).toEqual([{ subject: "Maths", teachers: [], classes: [{ students: ["7A"], periods: 2 }, { students: ["7B"], periods: 3 }] }]);
  });

  it("finds the hours anyone uses", () => {
    expect(usedHours(model, placements)).toEqual({ first: 1, last: 3 });
    expect(usedHours(model, [at(1, 0, 5)])).toEqual({ first: 5, last: 5 });
    expect(usedHours(model, [])).toEqual({ first: 0, last: 5 });
  });
});

describe("a sheet", () => {
  it("has the paper's size as it is turned, and room for its weeks", () => {
    expect(sheetSize({ paper: "A4", orientation: "landscape" })).toEqual({ width: 297, height: 210 });
    expect(sheetSize({ paper: "Letter", orientation: "portrait" })).toEqual({ width: 215.9, height: 279.4 });
    for (const orientation of ["landscape", "portrait"] as const) for (const perPage of [1, 2, 3, 4] as const) {
      const g = sheetGrid({ orientation, perPage });
      expect(g.columns * g.rows).toBe(perPage);
    }
    expect(sheetGrid({ orientation: "portrait", perPage: 3 })).toEqual({ columns: 1, rows: 3 });
  });

  it("is headed with the name given, the timetable's institution, or the organisation", () => {
    expect(schoolName({ school: " Made-up School " }, "Other", "Org")).toBe("Made-up School");
    expect(schoolName({ school: "" }, "Other", "Org")).toBe("Other");
    expect(schoolName({ school: "" }, "Default institution", "Org")).toBe("Org");
  });
});

describe("print settings and logo", () => {
  config.devSignIn = true;
  const db = openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"));
  const data = makeData(db);
  const app = makeApp(data);
  const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Teachers_List><Teacher><Name>T1</Name><Long_Name>Ms Made-up</Long_Name><Code></Code><Target_Number_of_Hours>0</Target_Number_of_Hours><Qualified_Subjects></Qualified_Subjects><Comments>On leave in May</Comments></Teacher></Teachers_List><Subjects_List><Subject><Name>Ma</Name><Long_Name>Maths</Long_Name><Code></Code><Comments>Subject remark</Comments></Subject></Subjects_List><Activities_List><Activity><Teacher>T1</Teacher><Subject>Ma</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const cookie = `fet_session=${data.signInDev("print@example.org", "Print").token}`;
  const call = (method: string, url: string, body?: unknown) =>
    app.request("/api/v1" + url, { method, headers: { Cookie: cookie, Origin: "http://localhost", Host: "localhost", "Content-Type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" || body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body) });

  it("knows a picture by its bytes", () => {
    expect(logoType(PNG)).toBe("image/png");
    expect(logoType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(logoType(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    for (const bad of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "<html>", "", "RIFF0000WAVE"]) expect(logoType(Buffer.from(bad))).toBeNull();
  });

  it("are saved, copied, exported and used by the published link, which shows long names and comments only then", async () => {
    const org = (await (await call("GET", "/me")).json()).orgs[0].id;
    const tt = (await (await call("POST", `/orgs/${org}/timetables?name=x.fet`, FET)).json()).id;
    const info = async (id = tt) => (await call("GET", `/orgs/${org}/timetables/${id}`)).json();
    expect(await info()).toMatchObject({ print: null, logo: null });
    const job = (await (await call("POST", `/orgs/${org}/timetables/${tt}/jobs`, { timeLimitSeconds: 10 })).json()).id;
    db.update(jobs).set({ state: "finished", outcome: "solved", result: { placements: [at(1, 0, 1)] } }).where(eq(jobs.id, job)).run();
    const link = (await (await call("POST", `/orgs/${org}/timetables/${tt}/publish`, { job })).json()).link;
    const seen = async () => JSON.stringify(await (await app.request(`/api/v1/p/${link}`)).json());
    const secrets = async () => { const t = await seen(); return ["Ms Made-up", "On leave in May", "Subject remark"].filter((s) => t.includes(s)); };
    expect(await secrets()).toEqual([]);

    const put = (p: object) => call("PUT", `/orgs/${org}/timetables/${tt}/print`, p);
    expect((await put({ ...PRINT_DEFAULTS, notes: false })).status).toBe(200);
    expect(await secrets()).toEqual([]);
    await put({ ...PRINT_DEFAULTS, notes: false, comments: true });
    expect(await secrets()).toEqual(["On leave in May"]);
    await put({ ...PRINT_DEFAULTS, notes: false, names: "long" });
    expect(await secrets()).toEqual(["Ms Made-up"]);
    const kept = { ...PRINT_DEFAULTS, heading: "Autumn term\nfrom September", paper: "A3", perPage: 2 };
    await put(kept);
    expect(await secrets()).toEqual(["Ms Made-up"]);
    expect((await info()).print).toEqual(kept);
    for (const bad of [{}, { ...kept, paper: "A9" }, { ...kept, perPage: 5 }, { ...kept, footer: "x".repeat(1001) }]) expect((await put(bad)).status).toBe(400);
    expect((await info()).print).toEqual(kept);

    const logo = `/orgs/${org}/logo`;
    expect((await app.request(`/api/v1/p/${link}/logo`)).status).toBe(404);
    expect((await call("PUT", logo, "<svg/>")).status).toBe(422);
    expect((await call("PUT", logo, new Uint8Array(Buffer.concat([PNG, Buffer.alloc(512 * 1024)])))).status).toBe(413);
    expect((await call("PUT", logo, new Uint8Array(PNG))).status).toBe(200);
    expect((await info()).logo).toMatch(/^[0-9a-f]{12}$/);
    const shown = await app.request(`/api/v1/p/${link}/logo`);
    expect(shown.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await shown.arrayBuffer())).toEqual(PNG);

    const copy = (await (await call("POST", `/orgs/${org}/timetables/${tt}/copy`, { name: "Next year" })).json()).id;
    expect((await info(copy)).print).toEqual(kept);
    const files = unzipSync(new Uint8Array(await (await call("GET", `/orgs/${org}/export`)).arrayBuffer()));
    expect(Buffer.from(files["logo.png"])).toEqual(PNG);
    expect(JSON.parse(new TextDecoder().decode(files["x/print.json"]))).toEqual(kept);

    await put({ ...kept, logo: false });
    expect((await app.request(`/api/v1/p/${link}/logo`)).status).toBe(404);
    expect(JSON.parse(await seen()).logo).toBeNull();
    await call("DELETE", logo);
    expect((await call("GET", logo)).status).toBe(404);
    expect((await info()).logo).toBeNull();
  });
});

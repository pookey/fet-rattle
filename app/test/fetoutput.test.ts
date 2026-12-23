// FET's settings for its files (src/engine/fetoutput.ts), as the API takes them and fet-cl is given them.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { eq } from "drizzle-orm";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/db/client.js";
import { jobs } from "../src/db/schema.js";
import { changedOutput, OUTPUT_OPTIONS, outputArgs, outputProblem, TABLES } from "../src/engine/fetoutput.js";
import { makeApp } from "../src/server/app.js";
import { config } from "../src/server/config.js";
import { makeData } from "../src/server/data.js";

describe("FET's settings for its files", () => {
  it("are fet-cl's, each once, with 25 for each of the 18 kinds of timetable", () => {
    expect(new Set(OUTPUT_OPTIONS.map((o) => o.flag)).size).toBe(OUTPUT_OPTIONS.length);
    expect(TABLES.length).toBe(18);
    expect(OUTPUT_OPTIONS.filter((o) => o.flag.startsWith("teachersdayshv")).length).toBe(25);
    expect(OUTPUT_OPTIONS.length).toBe(518);
  });
  it("keep only the changes, and give fet-cl those in the list's order", () => {
    const s = { printbreak: true, htmllevel: 0, writetimetablesdaysvertical: false, quotescsv: "none" };
    expect(changedOutput(s)).toEqual({ htmllevel: 0, writetimetablesdaysvertical: false, quotescsv: "none" });
    expect(outputArgs(s)).toEqual(["--htmllevel=0", "--writetimetablesdaysvertical=false", "--quotescsv=none"]);
  });
  it("refuse what fet-cl doesn't take, and turning off the files the app reads", () => {
    expect(outputProblem({ htmllevel: 3, teachersdayshvprintroomscodes: true })).toBeNull();
    expect(outputProblem({ language: "fr" })).toBeNull();
    expect(outputProblem({ lang: "fr" })).toMatch(/no setting "lang"/);
    expect(outputProblem({ htmllevel: 8 })).toMatch(/can't be 8/);
    expect(outputProblem({ htmllevel: "2" })).toMatch(/can't be "2"/);
    expect(outputProblem({ printbreak: "false" })).toMatch(/can't be "false"/);
    expect(outputProblem({ quotescsv: "backticks" })).toMatch(/can't be/);
    expect(outputProblem({ writetimetablesxml: false })).toMatch(/can't be changed/);
    expect(outputProblem({ writetimetablesxml: true })).toBeNull();
  });
});

config.devSignIn = true;
const db = openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"));
const app = makeApp(makeData(db));
const ORIGIN = "http://localhost";
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activities_List><Activity><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;

describe("a generation", () => {
  it("keeps the changed settings, which a series passes on", async () => {
    const res = await app.request("/api/v1/dev/sign-in", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Host: "localhost" }, body: JSON.stringify({ email: "output@example.org", name: "o" }) });
    const cookie = res.headers.get("set-cookie")!.split(";")[0];
    const org = (await (await app.request("/api/v1/me", { headers: { Cookie: cookie } })).json()).orgs[0].id as string;
    const h = { Cookie: cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" };
    const upload = async () => (await (await app.request(`/api/v1/orgs/${org}/timetables?name=made-up.fet`, { method: "POST", headers: { ...h, "Content-Type": "application/octet-stream" }, body: FET })).json()).id as string;
    const start = (tt: string, body: object) => app.request(`/api/v1/orgs/${org}/timetables/${tt}/jobs`, { method: "POST", headers: h, body: JSON.stringify(body) });
    const t1 = await upload();
    expect((await start(t1, { output: { writetimetablesactivities: false } })).status).toBe(422);
    expect((await start(t1, { output: { printbreak: [] } })).status).toBe(400);
    const r = await start(t1, { count: 2, output: { htmllevel: 5, printbreak: true, subjectsdayshvprintsubjectscodes: true } });
    expect(r.status).toBe(201);
    const j = db.select().from(jobs).where(eq(jobs.id, (await r.json()).id)).get()!;
    expect((j.settings as { output?: object }).output).toEqual({ htmllevel: 5, subjectsdayshvprintsubjectscodes: true });
    const t2 = await upload();
    const plain = db.select().from(jobs).where(eq(jobs.id, (await (await start(t2, { output: { printbreak: true } })).json()).id)).get()!;
    expect("output" in (plain.settings as object)).toBe(false);
  });
});

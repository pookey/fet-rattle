// Pupils and their classes: the subgroups the app works out for FET (src/pupils/derive.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";
import { followEdit, setYearPupils, subgroupOf, type PupilsData } from "../src/pupils/derive.js";
import type { FetModel } from "../src/translator/model.js";

const FET = `<?xml version="1.0" encoding="UTF-8"?>
<fet version="7.14.1"><Mode>Official</Mode>
<Students_List><Year><Name>Y10</Name><Number_of_Students>0</Number_of_Students>
<Group><Name>10A</Name><Number_of_Students>0</Number_of_Students></Group>
<Group><Name>10B</Name><Number_of_Students>0</Number_of_Students></Group>
</Year></Students_List>
<Subjects_List><Subject><Name>French</Name></Subject></Subjects_List>
<Activities_List><Activity><Subject>French</Subject><Students>10A</Students><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;

function model(): FetModel {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  return r.model;
}
const set = (m: FetModel, n: string) => m.studentsSets.find((s) => s.name === n)!;

describe("pupils", () => {
  it("makes one subgroup per combination taken, with the counts, and FET reads it", () => {
    const m = model();
    const data: PupilsData = {};
    setYearPupils(m, data, "Y10", [
      { id: "p1", classes: ["10A", "French"] },
      { id: "p2", classes: ["French", "10A"] },
      { id: "p3", classes: ["10B", "French"] },
      { id: "p4", classes: ["10B", "Spanish"] },
    ]);
    expect(set(m, "Y10").below).toEqual(["10A", "10B", "French", "Spanish"]);
    expect(set(m, "10A").below).toEqual(["Y10: 10A + French"]);
    expect(set(m, "French").below).toEqual(["Y10: 10A + French", "Y10: 10B + French"]);
    expect(set(m, "Y10: 10A + French").number).toBe(2);
    expect([set(m, "Y10").number, set(m, "10A").number, set(m, "French").number, set(m, "Spanish").number]).toEqual([4, 2, 3, 1]);
    expect(subgroupOf(data, "p4")).toEqual({ year: "Y10", subgroup: "Y10: 10B + Spanish" });
    const back = readFet(writeFet(m));
    expect(back.ok).toBe(true);
    // No pupils' ids or names in the file.
    expect(writeFet(m)).not.toContain("p1");
  });

  it("remakes only its own subgroups when choices change, and keeps one made by hand", () => {
    const m = model();
    m.studentsSets.push({ name: "10A hand", longName: "", code: "", comments: "", level: 2, number: 3, below: [], categories: [], permanent: false, separator: " " });
    set(m, "10A").below.push("10A hand");
    const data: PupilsData = {};
    setYearPupils(m, data, "Y10", [{ id: "p1", classes: ["10A", "French"] }]);
    setYearPupils(m, data, "Y10", [{ id: "p1", classes: ["10A", "Spanish"] }]);
    expect(set(m, "10A").below).toEqual(["10A hand", "Y10: 10A + Spanish"]);
    expect(m.studentsSets.some((s) => s.name === "Y10: 10A + French")).toBe(false);
    expect(data.Y10.subgroups).toEqual(["Y10: 10A + Spanish"]);
  });

  it("refuses what can't be", () => {
    const m = model();
    expect(() => setYearPupils(m, {}, "Y11", [])).toThrow(/no year/);
    expect(() => setYearPupils(m, {}, "Y10", [{ id: "p", classes: [] }])).toThrow(/at least one class/);
    expect(() => setYearPupils(m, {}, "Y10", [{ id: "p", classes: ["Y10"] }])).toThrow(/can't be added/);
    expect(() => setYearPupils(m, {}, "Y10", [{ id: "p", classes: ["10A"] }, { id: "p", classes: ["10B"] }])).toThrow(/twice/);
  });

  it("follows a renamed class and forgets a removed year", () => {
    const m = model();
    const data: PupilsData = {};
    setYearPupils(m, data, "Y10", [{ id: "p1", classes: ["10A", "French"] }]);
    set(m, "Y10").below = set(m, "Y10").below.map((g) => (g === "French" ? "Francais" : g));
    set(m, "French").name = "Francais";
    const after = followEdit(data, m, { from: "French", to: "Francais" });
    expect(after.Y10.pupils[0].classes).toEqual(["10A", "Francais"]);
    expect(after.Y10.pupils[0].subgroup).toBe("Y10: 10A + French");
    m.studentsSets = [];
    expect(followEdit(data, m)).toEqual({});
  });
});

import { readPupilsCsv } from "../src/pupils/csv.js";
import { makeApp } from "../src/server/app.js";
import { makeData } from "../src/server/data.js";
import { openDb } from "../src/db/client.js";
import { config } from "../src/server/config.js";
import path from "node:path";

describe("pupils from CSV", () => {
  it("reads option blocks and a classes column, quoted, with semicolons", () => {
    const r = readPupilsCsv('\uFEFFName;Year;Tutor group;Block A;Classes\r\n"Smith, Ann";Y10;10A;French;"Art;Music"\r\nBo;Y10;10B;;Art\r\n');
    expect(r).toEqual({ ok: true, pupils: [
      { name: "Smith, Ann", code: "", year: "Y10", classes: ["Art", "Music", "10A", "French"], row: 2 },
      { name: "Bo", code: "", year: "Y10", classes: ["Art", "10B"], row: 3 },
    ] });
  });
  it("says what is wrong", () => {
    expect(readPupilsCsv("Year,Block\nY10,x\n")).toEqual({ ok: false, error: 'The header row needs a "Name" column' });
    expect(readPupilsCsv("Name,Block\nAnn,x\n")).toEqual({ ok: false, error: 'The header row needs a "Year" column' });
    expect(readPupilsCsv("Name,Block\nAnn,x\n", "Y10").ok).toBe(true);
    expect(readPupilsCsv("Name,Year,Block\nAnn,Y10,\n")).toEqual({ ok: false, error: "Row 2 (Ann) has no classes" });
  });
});

describe("pupils through the API", () => {
  config.devSignIn = true;
  const app = makeApp(makeData(openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"))));
  const ORIGIN = "http://localhost";
  it("saves names apart from the file, makes revisions, follows renames, restores, and removes a name for good", async () => {
    const res = await app.request("/api/v1/dev/sign-in", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Host: "localhost" }, body: JSON.stringify({ email: "pupils@example.org", name: "x" }) });
    const cookie = res.headers.get("set-cookie")!.split(";")[0];
    const h = { Cookie: cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" };
    const org = (await (await app.request("/api/v1/me", { headers: h })).json()).orgs[0].id;
    const tt = (await (await app.request(`/api/v1/orgs/${org}/timetables?name=made-up.fet`, { method: "POST", headers: { ...h, "Content-Type": "application/octet-stream" }, body: FET })).json()).id;
    const base = `/api/v1/orgs/${org}/timetables/${tt}`;
    const put = (list: object[]) => app.request(`${base}/pupils/Y10`, { method: "PUT", headers: h, body: JSON.stringify({ pupils: list }) });
    expect((await put([{ name: "Ann Example", classes: ["10A", "French"] }, { name: "Bo Example", classes: ["10B"] }])).status).toBe(201);
    let got = await (await app.request(`${base}/pupils`, { headers: h })).json();
    expect(got.revision).toBe(2);
    const ann = got.years[0].pupils[0];
    expect(ann).toMatchObject({ name: "Ann Example", classes: ["10A", "French"], subgroup: "Y10: 10A + French" });
    const fet = await (await app.request(`${base}/fet`, { headers: h })).text();
    expect(fet).toContain("Y10: 10A + French");
    expect(fet).not.toContain("Ann Example");
    expect((await put([{ name: "Cy", classes: [] }])).status).toBe(422);
    // Renaming a class through the usual edit follows into the pupils' classes.
    const ren = await app.request(`${base}/edits`, { method: "POST", headers: h, body: JSON.stringify({ edit: { op: "rename", what: "students", name: "French", newName: "Francais" } }) });
    expect(ren.status).toBe(201);
    got = await (await app.request(`${base}/pupils`, { headers: h })).json();
    expect(got.years[0].pupils[0].classes).toEqual(["10A", "Francais"]);
    // Taking Ann out, then removing her name; restoring revision 2 brings her classes back, without her name.
    expect((await app.request(`${base}/pupils/${ann.id}`, { method: "DELETE", headers: h })).status).toBe(409);
    expect((await put([{ id: got.years[0].pupils[1].id, name: "Bo Example", classes: ["10B"] }])).status).toBe(201);
    expect((await app.request(`${base}/pupils/${ann.id}`, { method: "DELETE", headers: h })).status).toBe(200);
    expect((await app.request(`${base}/restore`, { method: "POST", headers: h, body: JSON.stringify({ number: 2 }) })).status).toBe(201);
    got = await (await app.request(`${base}/pupils`, { headers: h })).json();
    expect(got.years[0].pupils.map((p: { name: string | null }) => p.name)).toEqual([null, "Bo Example"]);
  });
});

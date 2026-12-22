// Exporting everything an organisation holds: a zip whose files open again in FET and on the Pupils page.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import path from "node:path";
import { openDb } from "../src/db/client.js";
import { readPupilsCsv } from "../src/pupils/csv.js";
import { makeApp } from "../src/server/app.js";
import { config } from "../src/server/config.js";
import { makeData } from "../src/server/data.js";
import { readFet } from "../src/translator/read.js";

config.devSignIn = true;
const data = makeData(openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle")));
const app = makeApp(data);
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Students_List><Year><Name>Y7</Name><Number_of_Students>0</Number_of_Students><Group><Name>Y7 A</Name><Number_of_Students>0</Number_of_Students></Group><Group><Name>Y7 "Art", B</Name><Number_of_Students>0</Number_of_Students></Group></Year></Students_List><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List></fet>`;
const call = (cookie: string, method: string, url: string, body?: unknown, type = "application/json") =>
  app.request("/api/v1" + url, { method, headers: { Cookie: cookie, Origin: "http://localhost", Host: "localhost", "Content-Type": type }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });

describe("export", () => {
  it("gives owners everything, in files that read back", async () => {
    const owner = `fet_session=${data.signInDev("owner@example.org", "Olive Owner").token}`;
    const org = (await (await call(owner, "GET", "/me")).json()).orgs[0].id;
    await call(owner, "POST", `/orgs/${org}/invitations`, { email: "v@example.org", role: "viewer" });
    const viewer = `fet_session=${data.signInDev("v@example.org", "Vi Viewer").token}`;
    for (const name of ["Made up", "Made up"]) {
      const tt = (await (await call(owner, "POST", `/orgs/${org}/timetables?name=${encodeURIComponent(name)}.fet`, FET, "application/octet-stream")).json()).id;
      await call(owner, "PUT", `/orgs/${org}/timetables/${tt}/pupils/Y7`, { pupils: [{ name: "Ann, Example", code: "E1", classes: ["Y7 A", 'Y7 "Art", B'] }, { name: "Bo Example", classes: ["Y7 A"] }] });
    }
    expect((await call(viewer, "GET", `/orgs/${org}/export`)).status).toBe(403);
    const r = await call(owner, "GET", `/orgs/${org}/export`);
    expect(r.headers.get("content-type")).toBe("application/zip");
    const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(["Made up (2)/Made up (2).fet", "Made up (2)/generations.json", "Made up (2)/history.json", "Made up (2)/pupils.csv", "Made up/Made up.fet", "Made up/generations.json", "Made up/history.json", "Made up/pupils.csv", "README.txt", "members.csv"]);
    const text = (f: string) => new TextDecoder().decode(files[f]);
    expect(readFet(files["Made up/Made up.fet"]).ok).toBe(true);
    const pupils = readPupilsCsv(text("Made up/pupils.csv"));
    expect(pupils.ok && pupils.pupils.map((p) => [p.name, p.code, p.year, p.classes])).toEqual([
      ["Ann, Example", "E1", "Y7", ["Y7 A", 'Y7 "Art", B']],
      ["Bo Example", "", "Y7", ["Y7 A"]],
    ]);
    expect(text("members.csv")).toContain("Vi Viewer,v@example.org,viewer");
    expect(JSON.parse(text("Made up/history.json")).length).toBe(2);
  });
});

// The API on an in-memory database: signing in, importing, and the wall between organisations.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { openDb } from "../src/db/client.js";
import { makeApp } from "../src/server/app.js";
import { makeData } from "../src/server/data.js";
import { config } from "../src/server/config.js";

config.devSignIn = true;
const app = makeApp(makeData(openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"))));
const ORIGIN = "http://localhost";
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activities_List><Activity><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;

async function signIn(email: string) {
  const res = await app.request("/api/v1/dev/sign-in", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Host: "localhost" }, body: JSON.stringify({ email, name: email }) });
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const me = await (await app.request("/api/v1/me", { headers: { Cookie: cookie } })).json();
  return { cookie, org: me.orgs[0].id as string };
}

describe("API", () => {
  it("needs a session", async () => {
    expect((await app.request("/api/v1/me")).status).toBe(401);
  });

  it("refuses a change from another site", async () => {
    const res = await app.request("/api/v1/dev/sign-in", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://elsewhere.example", Host: "localhost" }, body: "{}" });
    expect(res.status).toBe(403);
  });

  it("imports a .fet file and gives it back, and keeps organisations apart", async () => {
    const a = await signIn("a@example.org");
    const b = await signIn("b@example.org");
    const up = await app.request(`/api/v1/orgs/${a.org}/timetables?name=made-up.fet`, { method: "POST", headers: { Cookie: a.cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/octet-stream" }, body: FET });
    expect(up.status).toBe(201);
    const { id } = await up.json();
    const fet = await app.request(`/api/v1/orgs/${a.org}/timetables/${id}/fet`, { headers: { Cookie: a.cookie } });
    expect(await fet.text()).toContain("<Name>Maths</Name>");
    // Another organisation's person sees nothing, whichever organisation they name.
    expect((await app.request(`/api/v1/orgs/${a.org}/timetables`, { headers: { Cookie: b.cookie } })).status).toBe(404);
    expect((await app.request(`/api/v1/orgs/${b.org}/timetables/${id}`, { headers: { Cookie: b.cookie } })).status).toBe(404);
    expect(await (await app.request(`/api/v1/orgs/${b.org}/timetables`, { headers: { Cookie: b.cookie } })).json()).toEqual([]);
  });

  it("refuses a file FET would refuse, with FET's reason", async () => {
    const a = await signIn("c@example.org");
    const up = await app.request(`/api/v1/orgs/${a.org}/timetables?name=bad.fet`, { method: "POST", headers: { Cookie: a.cookie, Origin: ORIGIN, Host: "localhost" }, body: FET.replace("<Id>1</Id>", "<Id>-1</Id>") });
    expect(up.status).toBe(422);
    expect((await up.json()).error).toContain("Id is incorrect");
  });

  it("copies a timetable's latest revision, unlocked if asked, only within its organisation", async () => {
    const a = await signIn("copy-a@example.org");
    const b = await signIn("copy-b@example.org");
    const headers = (who: { cookie: string }) => ({ Cookie: who.cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" });
    const up = await app.request(`/api/v1/orgs/${a.org}/timetables?name=made-up.fet`, { method: "POST", headers: { ...headers(a), "Content-Type": "application/octet-stream" }, body: FET });
    const { id } = await up.json();
    await app.request(`/api/v1/orgs/${a.org}/timetables/${id}/edits`, { method: "POST", headers: headers(a), body: JSON.stringify({ edit: { op: "move", id: 1, to: { day: 0, hour: 0 } } }) });
    const copy = (who: typeof a, org: string, body: object) => app.request(`/api/v1/orgs/${org}/timetables/${id}/copy`, { method: "POST", headers: headers(who), body: JSON.stringify(body) });
    expect((await copy(b, a.org, { name: "Theirs" })).status).toBe(404);
    expect((await copy(b, b.org, { name: "Theirs" })).status).toBe(404);
    expect((await copy(a, a.org, { name: " " })).status).toBe(400);
    const fetOf = async (t: string) => (await app.request(`/api/v1/orgs/${a.org}/timetables/${t}/fet`, { headers: { Cookie: a.cookie } })).text();
    const kept = await (await copy(a, a.org, { name: "Next year", unlock: false })).json();
    expect(await fetOf(kept.id)).toContain("ConstraintActivityPreferredStartingTime");
    const fresh = await copy(a, a.org, { name: "Next year", unlock: true });
    expect(fresh.status).toBe(201);
    const t = (await fresh.json()).id;
    expect(await fetOf(t)).not.toContain("ConstraintActivityPreferredStartingTime");
    expect(await fetOf(t)).toContain("<Name>Maths</Name>");
    const info = await (await app.request(`/api/v1/orgs/${a.org}/timetables/${t}`, { headers: { Cookie: a.cookie } })).json();
    expect([info.name, info.headRevision]).toEqual(["Next year", 1]);
  });

  it("makes edits as new revisions, refuses what FET refuses, restores, and keeps organisations apart", async () => {
    const a = await signIn("e@example.org");
    const b = await signIn("f@example.org");
    const headers = (who: { cookie: string }) => ({ Cookie: who.cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" });
    const up = await app.request(`/api/v1/orgs/${a.org}/timetables?name=made-up.fet`, { method: "POST", headers: { ...headers(a), "Content-Type": "application/octet-stream" }, body: FET });
    const { id } = await up.json();
    const edit = (who: typeof a, org: string, e: object) => app.request(`/api/v1/orgs/${org}/timetables/${id}/edits`, { method: "POST", headers: headers(who), body: JSON.stringify({ edit: e }) });
    const add = await edit(a, a.org, { op: "add", what: "teacher", name: "Made-up teacher" });
    expect(add.status).toBe(201);
    expect((await add.json()).revision).toBe(2);
    const again = await edit(a, a.org, { op: "add", what: "teacher", name: "Made-up teacher" });
    expect(again.status).toBe(422);
    expect((await again.json()).error).toBe("Could not insert item. Must be a duplicate");
    // An activity naming a subject that doesn't exist: refused with the reader's message.
    const bad = await edit(a, a.org, { op: "addActivity", activity: { teachers: [], subject: "Nothing", tags: [], students: [], duration: 1, active: true, comments: "" } });
    expect(bad.status).toBe(422);
    // Another organisation can't edit it, whichever organisation they name.
    expect((await edit(b, a.org, { op: "general", institution: "x", comments: "" })).status).toBe(404);
    expect((await edit(b, b.org, { op: "general", institution: "x", comments: "" })).status).toBe(404);
    const fet = async () => (await app.request(`/api/v1/orgs/${a.org}/timetables/${id}/fet`, { headers: { Cookie: a.cookie } })).text();
    expect(await fet()).toContain("Made-up teacher");
    const restore = await app.request(`/api/v1/orgs/${a.org}/timetables/${id}/restore`, { method: "POST", headers: headers(a), body: JSON.stringify({ number: 1 }) });
    expect((await restore.json()).revision).toBe(3);
    expect(await fet()).not.toContain("Made-up teacher");
    const revisions = await (await app.request(`/api/v1/orgs/${a.org}/timetables/${id}/revisions`, { headers: { Cookie: a.cookie } })).json();
    expect(revisions.map((r: { number: number }) => r.number)).toEqual([3, 2, 1]);
    const diff = await (await app.request(`/api/v1/orgs/${a.org}/timetables/${id}/compare?from=1&to=2`, { headers: { Cookie: a.cookie } })).json();
    expect(diff).toEqual([{ section: "Teachers", added: ["Made-up teacher"], removed: [], changed: [] }]);
  });
});

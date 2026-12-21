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
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.0"><Mode>Official</Mode><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activities_List><Activity><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;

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
});

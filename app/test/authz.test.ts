// Who may call what: every route under /api/v1, for each role, for someone from another organisation and for no one signed in.
// The W5 acceptance check (docs/design/webapp.md, "Roles"). A route added to app.ts without a row here fails the first test.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { openDb } from "../src/db/client.js";
import { makeApp } from "../src/server/app.js";
import { makeData } from "../src/server/data.js";
import { config } from "../src/server/config.js";
import { PRINT_DEFAULTS } from "../src/print/settings.js";

config.devSignIn = true;
config.admins = ["admin@example.org"];
config.liveIntervalMs = 20;
const data = makeData(openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle")));
const app = makeApp(data);
const ORIGIN = "http://localhost";
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Students_List><Year><Name>Y7</Name><Number_of_Students>0</Number_of_Students><Group><Name>Y7 A</Name><Number_of_Students>0</Number_of_Students></Group></Year></Students_List><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activities_List><Activity><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;

type Caller = "owner" | "editor" | "viewer" | "outsider" | "nobody";
const CALLERS: Caller[] = ["owner", "editor", "viewer", "outsider", "nobody"];
type Need = "anyone" | "signedIn" | "view" | "edit" | "manage" | "admin";

/** One organisation with something of everything in it, and its people. Made afresh for each call, so a delete can't spoil the next. */
let n = 0;
async function world() {
  const tag = ++n;
  const cookie = (token: string) => `fet_session=${token}`;
  const owner = cookie(data.signInDev(`owner${tag}@example.org`, "Owner").token);
  const outsider = cookie(data.signInDev(`outsider${tag}@example.org`, "Outsider").token);
  const call = (who: string, method: string, url: string, body?: unknown, type = "application/json") =>
    app.request("/api/v1" + url, { method, headers: { Cookie: who, Origin: ORIGIN, Host: "localhost", "Content-Type": type }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const org = (await (await call(owner, "GET", "/me")).json()).orgs[0].id as string;
  const outsiderOrg = (await (await call(outsider, "GET", "/me")).json()).orgs[0].id as string;
  for (const role of ["editor", "viewer"]) expect((await call(owner, "POST", `/orgs/${org}/invitations`, { email: `${role}${tag}@example.org`, role })).status).toBe(201);
  const editorIn = data.signInVerified(`editor${tag}@example.org`, "Editor");
  const viewerIn = data.signInVerified(`viewer${tag}@example.org`, "Viewer");
  const pending = await (await call(owner, "POST", `/orgs/${org}/invitations`, { email: `pending${tag}@example.org`, role: "viewer" })).json();
  const tt = (await (await call(owner, "POST", `/orgs/${org}/timetables?name=made-up.fet`, FET, "application/octet-stream")).json()).id as string;
  const put = await call(owner, "PUT", `/orgs/${org}/timetables/${tt}/pupils/Y7`, { pupils: [{ name: "Made-up pupil", classes: ["Y7 A"] }] });
  expect(put.status, await put.clone().text()).toBe(201);
  const pupil = (await (await call(owner, "GET", `/orgs/${org}/timetables/${tt}/pupils`)).json()).years[0].pupils[0].id as string;
  expect((await call(owner, "PUT", `/orgs/${org}/timetables/${tt}/pupils/Y7`, { pupils: [] })).status).toBe(201); // so it can be deleted
  const job = (await (await call(owner, "POST", `/orgs/${org}/timetables/${tt}/jobs`, { timeLimitSeconds: 10 })).json()).id as string;
  return {
    who: { owner, editor: cookie(editorIn.token), viewer: cookie(viewerIn.token), outsider, nobody: "" } as Record<Caller, string>,
    ids: { org, outsiderOrg, tt, job, pupil, invitation: pending.id as string, viewerId: viewerIn.personId, editorId: editorIn.personId },
    call,
  };
}
type Ids = Awaited<ReturnType<typeof world>>["ids"];

interface Row { method: string; route: string; need: Need; url: (i: Ids) => string; body?: (i: Ids) => unknown; type?: string; also?: Caller[] }
const ROWS: Row[] = [
  { method: "GET", route: "/health", need: "anyone", url: () => "/health" },
  { method: "GET", route: "/config", need: "anyone", url: () => "/config" },
  { method: "GET", route: "/schema", need: "anyone", url: () => "/schema" },
  { method: "GET", route: "/examples", need: "signedIn", url: () => "/examples" },
  { method: "GET", route: "/me", need: "signedIn", url: () => "/me" },
  { method: "POST", route: "/sign-out", need: "anyone", url: () => "/sign-out" },
  { method: "POST", route: "/dev/sign-in", need: "anyone", url: () => "/dev/sign-in", body: () => ({ email: "someone@example.org" }) },
  { method: "POST", route: "/sign-in/email", need: "anyone", url: () => "/sign-in/email", body: () => ({ email: "someone@example.org" }) },
  { method: "POST", route: "/sign-in/email/verify", need: "anyone", url: () => "/sign-in/email/verify", body: () => ({ email: "someone@example.org", code: "123456" }) },
  { method: "GET", route: "/sign-in/oidc/:provider", need: "anyone", url: () => "/sign-in/oidc/none" },
  { method: "GET", route: "/sign-in/oidc/:provider/callback", need: "anyone", url: () => "/sign-in/oidc/none/callback" },
  { method: "GET", route: "/admin/orgs", need: "admin", url: () => "/admin/orgs" },
  { method: "POST", route: "/admin/orgs", need: "admin", url: () => "/admin/orgs", body: () => ({ name: "Made up" }) },
  { method: "POST", route: "/admin/orgs/:id/suspend", need: "admin", url: (i) => `/admin/orgs/${i.org}/suspend`, body: () => ({ suspended: true }) },
  { method: "GET", route: "/orgs/:org", need: "view", url: (i) => `/orgs/${i.org}` },
  { method: "PATCH", route: "/orgs/:org", need: "manage", url: (i) => `/orgs/${i.org}`, body: () => ({ name: "Renamed" }) },
  { method: "DELETE", route: "/orgs/:org", need: "manage", url: (i) => `/orgs/${i.org}`, body: () => ({ confirmName: "x" }) },
  { method: "PUT", route: "/orgs/:org/logo", need: "edit", url: (i) => `/orgs/${i.org}/logo`, body: () => "not a picture", type: "application/octet-stream" },
  { method: "GET", route: "/orgs/:org/logo", need: "view", url: (i) => `/orgs/${i.org}/logo` },
  { method: "DELETE", route: "/orgs/:org/logo", need: "edit", url: (i) => `/orgs/${i.org}/logo` },
  { method: "GET", route: "/orgs/:org/members", need: "view", url: (i) => `/orgs/${i.org}/members` },
  { method: "POST", route: "/orgs/:org/invitations", need: "manage", url: (i) => `/orgs/${i.org}/invitations`, body: () => ({ email: "new@example.org", role: "viewer" }) },
  { method: "DELETE", route: "/orgs/:org/invitations/:id", need: "manage", url: (i) => `/orgs/${i.org}/invitations/${i.invitation}` },
  { method: "PATCH", route: "/orgs/:org/members/:person", need: "manage", url: (i) => `/orgs/${i.org}/members/${i.viewerId}`, body: () => ({ role: "editor" }) },
  // Anyone in the organisation may leave it; only an owner may remove someone else. The target here is the editor.
  { method: "DELETE", route: "/orgs/:org/members/:person", need: "manage", also: ["editor"], url: (i) => `/orgs/${i.org}/members/${i.editorId}` },
  { method: "GET", route: "/orgs/:org/timetables", need: "view", url: (i) => `/orgs/${i.org}/timetables` },
  { method: "POST", route: "/orgs/:org/timetables", need: "edit", url: (i) => `/orgs/${i.org}/timetables?name=other.fet`, body: () => FET, type: "application/octet-stream" },
  { method: "POST", route: "/orgs/:org/timetables/new", need: "edit", url: (i) => `/orgs/${i.org}/timetables/new`, body: () => ({ name: "New", days: ["Mon"], hours: ["1"] }) },
  { method: "POST", route: "/orgs/:org/timetables/from-example", need: "edit", url: (i) => `/orgs/${i.org}/timetables/from-example`, body: () => ({ path: "no/such/example.fet" }) },
  { method: "GET", route: "/orgs/:org/timetables/:tt", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}` },
  { method: "PATCH", route: "/orgs/:org/timetables/:tt", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}`, body: () => ({ name: "Renamed" }) },
  { method: "PUT", route: "/orgs/:org/timetables/:tt/print", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/print`, body: () => PRINT_DEFAULTS },
  { method: "DELETE", route: "/orgs/:org/timetables/:tt", need: "manage", url: (i) => `/orgs/${i.org}/timetables/${i.tt}` },
  { method: "GET", route: "/orgs/:org/timetables/:tt/model", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/model` },
  { method: "GET", route: "/orgs/:org/timetables/:tt/fet", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/fet` },
  { method: "GET", route: "/orgs/:org/timetables/:tt/csv", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/csv` },
  { method: "PUT", route: "/orgs/:org/timetables/:tt/calendar", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/calendar`, body: () => ({ version: 0, calendar: null }) },
  { method: "POST", route: "/orgs/:org/timetables/:tt/copy", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/copy`, body: () => ({ name: "A copy" }) },
  { method: "POST", route: "/orgs/:org/timetables/:tt/edits", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/edits`, body: () => ({ edit: { op: "add", what: "teacher", name: "Made-up teacher" } }) },
  { method: "POST", route: "/orgs/:org/timetables/:tt/edits/preview", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/edits/preview`, body: () => ({ edit: { op: "add", what: "teacher", name: "Made-up teacher" } }) },
  { method: "GET", route: "/orgs/:org/timetables/:tt/revisions", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/revisions` },
  { method: "GET", route: "/orgs/:org/timetables/:tt/compare", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/compare?from=1&to=2` },
  { method: "POST", route: "/orgs/:org/timetables/:tt/restore", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/restore`, body: () => ({ number: 1 }) },
  { method: "GET", route: "/orgs/:org/timetables/:tt/pupils", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/pupils` },
  { method: "PUT", route: "/orgs/:org/timetables/:tt/pupils/:year", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/pupils/Y7`, body: () => ({ pupils: [] }) },
  { method: "DELETE", route: "/orgs/:org/timetables/:tt/pupils/:pupil", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/pupils/${i.pupil}` },
  { method: "POST", route: "/orgs/:org/timetables/:tt/jobs", need: "edit", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/jobs`, body: () => ({ timeLimitSeconds: 10 }) },
  { method: "GET", route: "/orgs/:org/timetables/:tt/jobs", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/jobs` },
  { method: "GET", route: "/orgs/:org/jobs/:job", need: "view", url: (i) => `/orgs/${i.org}/jobs/${i.job}` },
  { method: "POST", route: "/orgs/:org/jobs/:job/stop", need: "edit", url: (i) => `/orgs/${i.org}/jobs/${i.job}/stop` },
  { method: "POST", route: "/orgs/:org/jobs/:job/keep", need: "edit", url: (i) => `/orgs/${i.org}/jobs/${i.job}/keep` },
  { method: "GET", route: "/orgs/:org/jobs/:job/files", need: "view", url: (i) => `/orgs/${i.org}/jobs/${i.job}/files` },
  { method: "GET", route: "/orgs/:org/jobs/:job/files/*", need: "view", url: (i) => `/orgs/${i.org}/jobs/${i.job}/files/x.html` },
  { method: "GET", route: "/orgs/:org/jobs/:job/zip", need: "view", url: (i) => `/orgs/${i.org}/jobs/${i.job}/zip` },
  { method: "GET", route: "/orgs/:org/timetables/:tt/events", need: "view", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/events` },
  { method: "POST", route: "/orgs/:org/timetables/:tt/publish", need: "manage", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/publish`, body: (i) => ({ job: i.job }) },
  { method: "DELETE", route: "/orgs/:org/timetables/:tt/publish", need: "manage", url: (i) => `/orgs/${i.org}/timetables/${i.tt}/publish` },
  { method: "GET", route: "/orgs/:org/export", need: "manage", url: (i) => `/orgs/${i.org}/export` },
  { method: "GET", route: "/p/:link", need: "anyone", url: () => "/p/no-such-link-at-all" },
  { method: "GET", route: "/feed/:key/:file", need: "anyone", url: () => "/feed/no-such-key-at-all/teachers-QQ.ics" },
  { method: "GET", route: "/p/:link/logo", need: "anyone", url: () => "/p/no-such-link-at-all/logo" },
];

const ROLE_CAN: Record<"view" | "edit" | "manage", Caller[]> = { view: ["owner", "editor", "viewer"], edit: ["owner", "editor"], manage: ["owner"] };
function allowed(row: Row, who: Caller): boolean {
  if (row.need === "anyone") return true;
  if (row.need === "signedIn") return who !== "nobody";
  if (row.need === "admin") return false; // none of these callers is an administrator
  return ROLE_CAN[row.need].includes(who) || (row.also ?? []).includes(who);
}
const REFUSALS = ["No such organisation", "Your role in this organisation doesn't allow that", "Sign in first", "Not found"];

describe("authorization", () => {
  it("has a row for every route", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../src/server/app.ts"), "utf8");
    const routes = [...src.matchAll(/api\.(get|post|put|patch|delete)\("([^"]+)"/g)].map((m) => `${m[1].toUpperCase()} ${m[2]}`).sort();
    expect(ROWS.map((r) => `${r.method} ${r.route}`).sort()).toEqual(routes);
  });

  for (const row of ROWS) {
    it(`${row.method} ${row.route}`, async () => {
      for (const who of CALLERS) {
        const w = await world();
        const r = await w.call(w.who[who], row.method, row.url(w.ids), row.body?.(w.ids), row.type);
        if (r.headers.get("content-type")?.startsWith("text/event-stream")) await r.body?.cancel();
        const error = r.status >= 400 ? ((await r.json().catch(() => ({}))) as { error?: string }).error : undefined;
        const seen = `${who}: ${r.status} ${error ?? ""}`;
        expect(r.status, seen).toBeLessThan(500);
        if (allowed(row, who)) {
          expect(REFUSALS.includes(error ?? ""), seen).toBe(false);
        } else if (who === "nobody") {
          expect(r.status, seen).toBe(401);
        } else if (who === "outsider" || row.need === "admin") {
          expect([r.status, error], seen).toEqual([404, row.need === "admin" ? "Not found" : "No such organisation"]);
        } else {
          expect([r.status, error], seen).toEqual([403, "Your role in this organisation doesn't allow that"]);
        }
        // From their own organisation, someone else's things don't exist: never a success, never a role refusal.
        if (who === "outsider" && row.url(w.ids).includes(w.ids.org)) {
          const own = await w.call(w.who.outsider, row.method, row.url(w.ids).replace(w.ids.org, w.ids.outsiderOrg), row.body?.(w.ids), row.type);
          if (own.headers.get("content-type")?.startsWith("text/event-stream")) await own.body?.cancel();
          const ownSeen = `outsider in own organisation: ${own.status}`;
          if (/:tt|:job|:id|:person|:pupil/.test(row.route)) expect([404, 422], ownSeen).toContain(own.status);
        }
      }
    });
  }

  it("lets an administrator list and suspend organisations, but not open their timetables", async () => {
    const w = await world();
    const admin = `fet_session=${data.signInDev("admin@example.org", "Admin").token}`;
    expect((await w.call(admin, "GET", "/admin/orgs")).status).toBe(200);
    expect((await w.call(admin, "POST", `/admin/orgs/${w.ids.org}/suspend`, { suspended: true })).status).toBe(200);
    expect((await w.call(w.who.owner, "GET", `/orgs/${w.ids.org}/timetables`)).status).toBe(403);
    expect((await w.call(admin, "GET", `/orgs/${w.ids.org}/timetables`)).status).toBe(404);
    expect((await w.call(admin, "GET", `/orgs/${w.ids.org}/timetables/${w.ids.tt}/fet`)).status).toBe(404);
  });
});

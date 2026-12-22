// Signing in: OpenID Connect against a mock provider, codes by email, invitations, roles and the last owner.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { OAuth2Server } from "oauth2-mock-server";
import { openDb } from "../src/db/client.js";
import { makeApp } from "../src/server/app.js";
import { makeData } from "../src/server/data.js";
import { config } from "../src/server/config.js";

const ORIGIN = "http://localhost";
const mailDir = mkdtempSync(path.join(os.tmpdir(), "signin-mail-"));
const mock = new OAuth2Server();
let claims: Record<string, unknown> = {};
const app = makeApp(makeData(openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"))));

beforeAll(async () => {
  await mock.issuer.keys.generate("RS256");
  await mock.start(0, "localhost");
  mock.service.on("beforeTokenSigning", (token) => Object.assign(token.payload, claims));
  config.devSignIn = false;
  config.publicUrl = ORIGIN;
  config.mailDir = mailDir;
  config.admins = ["admin@example.org"];
  config.oidc = [{ id: "mock", name: "Mock", issuer: mock.issuer.url!, clientId: "app", clientSecret: "secret" }];
});
afterAll(async () => {
  await mock.stop();
  rmSync(mailDir, { recursive: true, force: true });
  config.devSignIn = true;
});

const cookieOf = (r: Response, name: string) => r.headers.getSetCookie().find((c) => c.startsWith(name + "="))?.split(";")[0] ?? null;

/** The whole browser round trip: our start, the provider's authorize, our callback. */
async function oidc(who: Record<string, unknown>, opts: { dropStateCookie?: boolean } = {}) {
  claims = who;
  const start = await app.request("/api/v1/sign-in/oidc/mock");
  expect(start.status).toBe(302);
  const stateCookie = cookieOf(start, "fet_oidc")!;
  const auth = await fetch(start.headers.get("location")!, { redirect: "manual" });
  const back = new URL(auth.headers.get("location")!);
  expect(back.pathname).toBe("/api/v1/sign-in/oidc/mock/callback");
  const cb = await app.request(back.pathname + back.search, { headers: opts.dropStateCookie ? {} : { Cookie: stateCookie } });
  expect(cb.status).toBe(302);
  return { location: cb.headers.get("location")!, session: cookieOf(cb, "fet_session") };
}

const h = (cookie: string) => ({ Cookie: cookie, Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json" });
const json = async (cookie: string, method: string, url: string, body?: object) => {
  const r = await app.request("/api/v1" + url, { method, headers: h(cookie), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

function lastMail(to: string) {
  const files = readdirSync(mailDir).sort();
  const mails = files.map((f) => JSON.parse(readFileSync(path.join(mailDir, f), "utf8"))).filter((m) => m.to.toLowerCase() === to);
  return mails[mails.length - 1];
}

describe("sign-in", () => {
  it("offers what is set up", async () => {
    const c = await (await app.request("/api/v1/config")).json();
    expect(c).toMatchObject({ devSignIn: false, emailSignIn: true, providers: [{ id: "mock", name: "Mock" }] });
    expect((await app.request("/api/v1/dev/sign-in", { method: "POST", headers: h(""), body: "{}" })).status).toBe(404);
  });

  it("signs in with OpenID Connect only with a verified email, and only in the browser that started", async () => {
    const ok = await oidc({ email: "Admin@Example.org", email_verified: true, name: "Ada Admin" });
    expect(ok.location).toBe("/");
    const me = await json(ok.session!, "GET", "/me");
    expect(me.body).toMatchObject({ person: { email: "admin@example.org", name: "Ada Admin" }, orgs: [], admin: true });

    const unverified = await oidc({ email: "x@example.org", email_verified: false });
    expect(unverified.session).toBeNull();
    expect(decodeURIComponent(unverified.location)).toContain("isn't verified");

    const elsewhere = await oidc({ email: "x@example.org", email_verified: true }, { dropStateCookie: true });
    expect(elsewhere.session).toBeNull();
    expect(decodeURIComponent(elsewhere.location)).toContain("another browser");
  });

  it("signs in with a code sent by email, and a few wrong tries use it up", async () => {
    const send = await app.request("/api/v1/sign-in/email", { method: "POST", headers: h(""), body: JSON.stringify({ email: "code@example.org" }) });
    expect(send.status).toBe(200);
    const code = /is (\d{6})\./.exec(lastMail("code@example.org").text)![1];
    const verify = (c: string) => app.request("/api/v1/sign-in/email/verify", { method: "POST", headers: h(""), body: JSON.stringify({ email: "code@example.org", code: c }) });
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await verify(wrong)).status).toBe(422);
    expect((await verify(code)).status).toBe(422); // used up
    await app.request("/api/v1/sign-in/email", { method: "POST", headers: h(""), body: JSON.stringify({ email: "code@example.org" }) });
    const fresh = /is (\d{6})\./.exec(lastMail("code@example.org").text)![1];
    const r = await verify(fresh);
    expect(r.status).toBe(200);
    expect(cookieOf(r, "fet_session")).not.toBeNull();
    expect((await verify(fresh)).status).toBe(422); // once only
  });

  it("limits how many codes go to one address", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await app.request("/api/v1/sign-in/email", { method: "POST", headers: h(""), body: JSON.stringify({ email: "many@example.org" }) })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });
});

describe("organisations, invitations and roles", () => {
  it("lets an administrator make an organisation, invite people, change roles, and keeps an owner", async () => {
    const admin = (await oidc({ email: "admin@example.org", email_verified: true })).session!;
    const plain = (await oidc({ email: "plain@example.org", email_verified: true })).session!;
    expect((await json(plain, "POST", "/admin/orgs", { name: "No" })).status).toBe(404);
    const org = (await json(admin, "POST", "/admin/orgs", { name: "A made-up school" })).body.id;

    // Invite by email; the invitation is emailed and taken up at sign-in with that verified address.
    const inv = await json(admin, "POST", `/orgs/${org}/invitations`, { email: "Editor@Example.org", role: "editor" });
    expect(inv.body.emailed).toBe(true);
    expect(lastMail("editor@example.org").subject).toContain("A made-up school");
    expect((await json(plain, "GET", `/orgs/${org}/members`)).status).toBe(404);
    const editor = (await oidc({ email: "editor@example.org", email_verified: true })).session!;
    const me = await json(editor, "GET", "/me");
    expect(me.body.orgs).toEqual([{ id: org, name: "A made-up school", role: "editor" }]);

    // Editors see members but not invitations, and can't manage.
    await json(admin, "POST", `/orgs/${org}/invitations`, { email: "later@example.org", role: "viewer" });
    const seen = await json(editor, "GET", `/orgs/${org}/members`);
    expect(seen.body.members.map((m: { email: string }) => m.email).sort()).toEqual(["admin@example.org", "editor@example.org"]);
    expect(seen.body.invited).toEqual([]);
    expect((await json(editor, "POST", `/orgs/${org}/invitations`, { email: "z@example.org", role: "owner" })).status).toBe(403);

    // The last owner can't step down or leave; with a second owner they can.
    const adminId = (await json(admin, "GET", "/me")).body.person.id;
    const editorId = me.body.person.id;
    expect((await json(admin, "PATCH", `/orgs/${org}/members/${adminId}`, { role: "viewer" })).status).toBe(409);
    expect((await json(admin, "DELETE", `/orgs/${org}/members/${adminId}`)).status).toBe(409);
    expect((await json(admin, "PATCH", `/orgs/${org}/members/${editorId}`, { role: "owner" })).status).toBe(200);
    expect((await json(admin, "PATCH", `/orgs/${org}/members/${adminId}`, { role: "viewer" })).status).toBe(200);
    expect((await json(admin, "PATCH", `/orgs/${org}/members/${editorId}`, { role: "viewer" })).status).toBe(403); // no longer an owner

    // Suspension shuts the organisation, for everyone in it.
    const owner = editor;
    const adminTool = (await oidc({ email: "admin@example.org", email_verified: true })).session!;
    expect((await json(adminTool, "POST", `/admin/orgs/${org}/suspend`, { suspended: true })).status).toBe(200);
    expect((await json(owner, "GET", `/orgs/${org}/timetables`)).status).toBe(403);
    expect((await json(adminTool, "POST", `/admin/orgs/${org}/suspend`, { suspended: false })).status).toBe(200);
    expect((await json(owner, "GET", `/orgs/${org}/timetables`)).status).toBe(200);

    // Deleting needs the name typed.
    expect((await json(owner, "DELETE", `/orgs/${org}`, { confirmName: "wrong" })).status).toBe(422);
    expect((await json(owner, "DELETE", `/orgs/${org}`, { confirmName: "A made-up school" })).status).toBe(200);
    expect((await json(owner, "GET", "/me")).body.orgs).toEqual([]);
  });
});

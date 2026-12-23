// The API, JSON under /api/v1 (docs/design/webapp.md, "The API"). Handlers only call the data layer, never the database.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { zipSync } from "fflate";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { DEFAULT_ENGINE, ENGINE_IDS } from "../engine/engines.js";
import { offeredEngines } from "../engine/available.js";
import { fileStem, randomSeeds, seedProblem } from "../engine/fetcl.js";
import { MAX_TIMETABLES, seriesSeeds, type Series } from "../engine/series.js";
import { enoughDisk, LOW_DISK } from "./disk.js";
import { changedOutput, outputProblem } from "../engine/fetoutput.js";
import { fitCalendar, MAX_WEEKS } from "../calendar/calendar.js";
import { feed, feedReady, isTimeZone, readFeedName } from "../calendar/feed.js";
import { contextOf, shortDescription } from "../translator/describe.js";
import { PAPERS, schoolName, type Paper, type PrintSettings } from "../print/settings.js";
import { logoType, MAX_LOGO_BYTES } from "../print/logo.js";
import { summarize, type FetModel } from "../translator/model.js";
import { choices } from "../edit/teacherchoice.js";
import { chooses } from "../engine/choosing.js";
import { applyEdit, Edit, preview } from "../edit/index.js";
import { linesOf } from "../edit/importcsv-format.js";
import { filterProblem, hasRegexp } from "../edit/activityfilter.js";
import { pickSafely } from "../edit/filter-safely.js";
import { compareModels } from "../edit/compare.js";
import DEFAULTS from "../edit/defaults.json" with { type: "json" };
import { readFet } from "../translator/read.js";
import { CONSTRAINT_TYPES } from "../translator/schema.js";
import { exportCsv } from "../translator/csv.js";
import type { Placement } from "../translator/results.js";
import { writeFet } from "../translator/write.js";
import { config } from "./config.js";
import { arrive, hereNow } from "./live.js";
import { callbackUrl, finishOidc, mailOn, provider, sendMail, SignInRefused, startOidc } from "./signin.js";

const isAdmin = (p: { email: string }) => config.admins.includes(p.email.toLowerCase());
import { HttpError, type Action, type Data } from "./data.js";

const COOKIE = "fet_session";

type Person = { id: string; email: string; name: string };
type Env = { Variables: { person: Person | null } };

export interface ExampleFile {
  path: string;
  group: string;
  name: string;
  size: number;
}

/** FET's own example files, shipped in the image, so that the app can be tried on real-shaped data at once. */
export function listExamples(root: string): ExampleFile[] {
  if (!existsSync(root)) return [];
  const out: ExampleFile[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".fet")) {
        const rel = path.relative(root, p).split(path.sep).join("/");
        out.push({ path: rel, group: rel.split("/").slice(0, -1).join(" / "), name: e.name.slice(0, -4), size: statSync(p).size });
      }
    }
  };
  walk(root);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

const line = z.string().trim().max(200);
const PRINT = z.object({
  school: line,
  heading: z.string().trim().max(1000),
  footer: z.string().trim().max(1000),
  logo: z.boolean(),
  paper: z.enum(Object.keys(PAPERS) as [Paper, ...Paper[]]),
  orientation: z.enum(["landscape", "portrait"]),
  perPage: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  notes: z.boolean(),
  comments: z.boolean(),
  names: z.enum(["short", "long"]),
  colours: z.boolean(),
  trimHours: z.boolean(),
  skipEmpty: z.boolean(),
  rightToLeft: z.boolean(),
}) satisfies z.ZodType<PrintSettings>;

/** A name for a new timetable, from a file name. */
function nameFrom(fileName: string): string {
  return path.basename(fileName).replace(/\.fet$/i, "").replace(/[_]+/g, " ").trim().slice(0, 200) || "Timetable";
}

export function makeApp(data: Data) {
  const app = new Hono<Env>();
  const examples = listExamples(config.examples);

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as any);
    if (err instanceof z.ZodError) return c.json({ error: "The request is not valid", issues: err.issues }, 400);
    console.error(err);
    return c.json({ error: "Something went wrong on the server" }, 500);
  });

  // Security headers for every response, and the Origin check on every change (as webapp.md asks).
  app.use("*", async (c, next) => {
    const method = c.req.method;
    if (method !== "GET" && method !== "HEAD") {
      const origin = c.req.header("origin");
      const host = c.req.header("host");
      const allowed = origin && (config.origins.includes(origin) || (host && (origin === `http://${host}` || origin === `https://${host}`)));
      if (!allowed) return c.json({ error: "Changes must come from the app's own pages" }, 403);
    }
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "same-origin");
    c.header("X-Frame-Options", "SAMEORIGIN");
    if (!c.res.headers.has("Content-Security-Policy")) {
      c.header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'");
    }
  });

  app.use("/api/*", async (c, next) => {
    c.set("person", data.personForToken(getCookie(c, COOKIE)));
    await next();
    c.header("Cache-Control", "no-store");
  });

  const api = new Hono<Env>();
  const person = (c: Context<Env>): Person => {
    const p = c.get("person");
    if (!p) throw new HttpError(401, "Please sign in");
    return p;
  };
  const scope = (c: Context<Env>, action: Action) => data.authorize(person(c).id, c.req.param("org")!, action);

  api.get("/health", (c) => c.json({ ok: true }));

  api.get("/config", (c) =>
    c.json({
      devSignIn: config.devSignIn,
      emailSignIn: mailOn(),
      providers: config.oidc.map((p) => ({ id: p.id, name: p.name })),
      sourceUrl: config.sourceUrl,
      maxTimeLimitSeconds: config.maxTimeLimitSeconds,
      maxSeries: config.maxSeries,
      seriesKeepFiles: config.seriesKeepFiles,
      engines: offeredEngines(),
    }),
  );

  const startSession = (c: Context<Env>, token: string) => setCookie(c, COOKIE, token, { httpOnly: true, secure: config.secureCookies, sameSite: "Lax", path: "/", maxAge: 30 * 86400 });
  const OIDC_COOKIE = "fet_oidc";

  // ---- signing in with OpenID Connect. The state is also kept in a cookie of this browser, so that a sign-in someone else
  // started can't be finished in it (login CSRF).
  api.get("/sign-in/oidc/:provider", async (c) => {
    const p = provider(c.req.param("provider"));
    if (!p) throw new HttpError(404, "No such way of signing in");
    const start = await startOidc(p);
    data.saveOidcState({ state: start.state, provider: p.id, codeVerifier: start.codeVerifier, nonce: start.nonce });
    setCookie(c, OIDC_COOKIE, start.state, { httpOnly: true, secure: config.secureCookies, sameSite: "Lax", path: "/api/v1/sign-in/oidc", maxAge: 600 });
    return c.redirect(start.url, 302);
  });

  api.get("/sign-in/oidc/:provider/callback", async (c) => {
    const p = provider(c.req.param("provider"));
    if (!p) throw new HttpError(404, "No such way of signing in");
    const back = (error?: string) => c.redirect(error ? `/?sign-in-error=${encodeURIComponent(error)}` : "/", 302);
    const state = c.req.query("state") ?? "";
    const mine = getCookie(c, OIDC_COOKIE);
    deleteCookie(c, OIDC_COOKIE, { path: "/api/v1/sign-in/oidc" });
    if (c.req.query("error")) return back(`${p.name} didn't sign you in (${c.req.query("error")}).`);
    const saved = state && mine === state ? data.takeOidcState(state, p.id) : null;
    if (!saved) return back("That sign-in had expired or was started in another browser. Please try again.");
    try {
      const url = new URL(c.req.url);
      const current = new URL(callbackUrl(p.id) + url.search);
      const who = await finishOidc(p, current, saved);
      startSession(c, data.signInVerified(who.email, who.name).token);
      return back();
    } catch (e) {
      console.error(`sign-in with ${p.id} failed:`, (e as Error).message);
      return back(e instanceof SignInRefused ? e.message : "The sign-in didn't work. Please try again.");
    }
  });

  // ---- signing in with a code sent by email. The answer never says whether the address is known.
  api.post("/sign-in/email", async (c) => {
    if (!mailOn()) throw new HttpError(404, "Signing in by email isn't set up on this server");
    const body = z.object({ email: z.string().trim().email().max(200) }).parse(await c.req.json());
    const code = data.newSignInCode(body.email);
    await sendMail(body.email, `Your sign-in code: ${code}`, `Your code to sign in to Timetabler is ${code}.\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.\n\n${config.publicUrl}\n`);
    return c.json({ ok: true });
  });

  api.post("/sign-in/email/verify", async (c) => {
    if (!mailOn()) throw new HttpError(404, "Signing in by email isn't set up on this server");
    const body = z.object({ email: z.string().trim().email().max(200), code: z.string().trim().regex(/^\d{6}$/, "The code is six digits") }).parse(await c.req.json());
    if (!data.checkSignInCode(body.email, body.code)) throw new HttpError(422, "That code isn't right, or has expired. Ask for a new one.");
    startSession(c, data.signInVerified(body.email, "").token);
    return c.json({ ok: true });
  });

  api.post("/dev/sign-in", async (c) => {
    if (!config.devSignIn) throw new HttpError(404, "Not found");
    const body = z.object({ email: z.string().email().max(200), name: z.string().max(100).default("") }).parse(await c.req.json());
    startSession(c, data.signInDev(body.email, body.name).token);
    return c.json({ ok: true });
  });

  api.post("/sign-out", (c) => {
    const t = getCookie(c, COOKIE);
    if (t) data.signOut(t);
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  api.get("/me", (c) => {
    const p = person(c);
    return c.json({ person: p, orgs: data.membershipsOf(p.id), admin: isAdmin(p) });
  });

  // ---- the organisation and its people
  const ROLE = z.enum(["owner", "editor", "viewer"]);

  api.get("/orgs/:org", (c) => c.json(data.getOrg(scope(c, "view"))));

  api.patch("/orgs/:org", async (c) => {
    const s = scope(c, "manage");
    const body = z.object({ name: z.string().trim().min(1).max(200) }).parse(await c.req.json());
    data.renameOrg(s, body.name);
    return c.json({ ok: true });
  });

  const showLogo = (c: Context<Env>, logo: Buffer) => c.body(new Uint8Array(logo), 200, { "Content-Type": logoType(logo) ?? "application/octet-stream" });

  api.get("/orgs/:org/logo", (c) => showLogo(c, data.getLogo(scope(c, "view"))));

  api.put("/orgs/:org/logo", async (c) => {
    const s = scope(c, "edit");
    const tooBig = () => new HttpError(413, `The logo is larger than ${MAX_LOGO_BYTES / 1024} KB`);
    if (Number(c.req.header("content-length") ?? 0) > MAX_LOGO_BYTES) throw tooBig();
    const logo = Buffer.from(await c.req.arrayBuffer());
    if (logo.length > MAX_LOGO_BYTES) throw tooBig();
    if (!logoType(logo)) throw new HttpError(422, "The logo must be a PNG, JPEG or WebP picture");
    return c.json({ logo: data.setLogo(s, logo) });
  });

  api.delete("/orgs/:org/logo", (c) => {
    data.setLogo(scope(c, "edit"), null);
    return c.json({ ok: true });
  });

  api.delete("/orgs/:org", async (c) => {
    const s = scope(c, "manage");
    const body = z.object({ confirmName: z.string() }).parse(await c.req.json().catch(() => ({})));
    if (body.confirmName !== data.getOrg(s).name) throw new HttpError(422, "Type the organisation's name exactly to delete it");
    data.deleteOrg(s);
    return c.json({ ok: true });
  });

  api.get("/orgs/:org/members", (c) => c.json(data.listMembers(scope(c, "view"))));

  api.post("/orgs/:org/invitations", async (c) => {
    const s = scope(c, "manage");
    const body = z.object({ email: z.string().trim().email().max(200), role: ROLE }).parse(await c.req.json());
    const inv = data.invite(s, body.email, body.role);
    let emailed = false;
    if (mailOn()) {
      await sendMail(body.email, `${inv.byName} invited you to ${inv.orgName} on Timetabler`, `${inv.byName} invited you to work on the timetables of ${inv.orgName}, as ${body.role === "viewer" ? "a viewer" : `an ${body.role}`}.\n\nSign in with this email address to join: ${config.publicUrl}\n\nThe invitation lasts 14 days.\n`);
      emailed = true;
    }
    return c.json({ id: inv.id, emailed }, 201);
  });

  api.delete("/orgs/:org/invitations/:id", (c) => {
    data.revokeInvitation(scope(c, "manage"), c.req.param("id"));
    return c.json({ ok: true });
  });

  api.patch("/orgs/:org/members/:person", async (c) => {
    const s = scope(c, "manage");
    const body = z.object({ role: ROLE }).parse(await c.req.json());
    data.setRole(s, c.req.param("person"), body.role);
    return c.json({ ok: true });
  });

  api.delete("/orgs/:org/members/:person", (c) => {
    data.removeMember(scope(c, "view"), c.req.param("person"));
    return c.json({ ok: true });
  });

  // ---- platform administration (FET_ADMIN_EMAILS): organisations and their use, never their timetables
  const admin = (c: Context<Env>) => {
    const p = person(c);
    if (!isAdmin(p)) throw new HttpError(404, "Not found");
    return p;
  };

  api.get("/admin/orgs", (c) => {
    admin(c);
    return c.json(data.listOrgsForAdmin());
  });

  api.post("/admin/orgs", async (c) => {
    const p = admin(c);
    const body = z.object({ name: z.string().trim().min(1).max(200) }).parse(await c.req.json());
    return c.json({ id: data.createOrg(p.id, body.name) }, 201);
  });

  api.post("/admin/orgs/:id/suspend", async (c) => {
    const p = admin(c);
    const body = z.object({ suspended: z.boolean() }).parse(await c.req.json());
    data.suspendOrg(p.id, c.req.param("id"), body.suspended);
    return c.json({ ok: true });
  });

  api.get("/schema", (c) =>
    c.json(
      CONSTRAINT_TYPES.map((t) => ({
        name: t.name, label: plainLabel(t.name, t.label), longLabel: plainLabel(t.name, t.long_label), category: t.category, space: t.space, modes: t.modes, anyWeight: t.any_weight, fields: t.fields,
        // What FET's dialog to add one starts with, where it differs from the field's default (src/edit/defaults.json).
        starts: (DEFAULTS as Record<string, unknown>)[t.name] ?? {},
      })),
    ),
  );

  api.get("/examples", (c) => {
    person(c);
    return c.json(examples);
  });

  // ---- timetables
  api.get("/orgs/:org/timetables", (c) => c.json(data.listTimetables(scope(c, "view"))));

  const importModel = (c: Context<Env>, bytes: Uint8Array, fileName: string, source: string, how: object) => {
    const s = scope(c, "edit");
    const r = readFet(bytes);
    if (!r.ok) return c.json({ error: r.error, notSupported: r.notSupported ?? false, messages: r.messages }, 422);
    const id = data.createTimetable(s, nameFrom(fileName), source, r.model, { ...how, messages: r.messages });
    return c.json({ id, messages: r.messages, summary: summarize(r.model) }, 201);
  };

  api.post("/orgs/:org/timetables", async (c) => {
    const fileName = z.string().min(1).max(300).parse(c.req.query("name") ?? "timetable.fet");
    const length = Number(c.req.header("content-length") ?? 0);
    if (length > config.maxUploadBytes) throw new HttpError(413, `The file is larger than ${Math.round(config.maxUploadBytes / 1048576)} MB`);
    const buf = new Uint8Array(await c.req.arrayBuffer());
    if (buf.length > config.maxUploadBytes) throw new HttpError(413, "The file is too large");
    if (!buf.length) throw new HttpError(400, "The file is empty");
    return importModel(c, buf, fileName, fileName, { kind: "upload", fileName });
  });

  /** A new, empty timetable, as FET's File > New makes one (FetMainForm::fileNewAction_triggered: Rules::init, then the two
   * basic compulsory constraints), in the Official mode, with the days and hours given instead of FET's D1..D5 and H1..H12. */
  api.post("/orgs/:org/timetables/new", async (c) => {
    scope(c, "edit"); // before reading the request
    const name = z.string().trim().min(1, "Give the timetable a name").max(200);
    const label = z.string().trim().min(1, "Every day and hour needs a name").max(100);
    const body = z
      .object({ name, institution: z.string().trim().max(200).default(""), days: z.array(label).min(1).max(1000), hours: z.array(label).min(1).max(1440) })
      .parse(await c.req.json());
    for (const [list, what] of [[body.days, "day"], [body.hours, "hour"]] as const) {
      const seen = new Set<string>();
      for (const x of list) {
        if (seen.has(x)) throw new HttpError(422, `Two ${what}s are both called "${x}"`);
        seen.add(x);
      }
    }
    const x = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Institution_Name>${x(body.institution || "Default institution")}</Institution_Name><Comments></Comments>` +
      `<Days_List><Number_of_Days>${body.days.length}</Number_of_Days>${body.days.map((d) => `<Day><Name>${x(d)}</Name></Day>`).join("")}</Days_List>` +
      `<Hours_List><Number_of_Hours>${body.hours.length}</Number_of_Hours>${body.hours.map((h) => `<Hour><Name>${x(h)}</Name></Hour>`).join("")}</Hours_List>` +
      `<Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime></Time_Constraints_List>` +
      `<Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List></fet>\n`;
    return importModel(c, new TextEncoder().encode(xml), body.name + ".fet", "New timetable", { kind: "new" });
  });

  api.post("/orgs/:org/timetables/from-example", async (c) => {
    scope(c, "edit"); // before looking anything up
    const { path: rel } = z.object({ path: z.string().max(500) }).parse(await c.req.json());
    const ex = examples.find((e) => e.path === rel);
    if (!ex) throw new HttpError(404, "No such example");
    return importModel(c, readFileSync(path.join(config.examples, ex.path)), ex.name + ".fet", "FET example: " + ex.path, { kind: "example", path: ex.path });
  });

  /** A copy of a timetable's latest revision as a new timetable, such as next year's, with its lessons unlocked if asked (FET's
   * "Unlock all activities without a generated timetable", src/edit/lock.ts). Pupils are not copied: their names belong to one
   * timetable (docs/design/webapp.md, "Pupils and their classes"). */
  api.post("/orgs/:org/timetables/:tt/copy", async (c) => {
    const s = scope(c, "edit");
    const body = z.object({ name: z.string().trim().min(1, "Give the copy a name").max(200), unlock: z.boolean().default(false) }).parse(await c.req.json());
    const r = data.getRevision(s, c.req.param("tt"));
    let model = r.model;
    if (body.unlock) {
      const a = applyEdit(model, { op: "unlockAll", time: true, space: true });
      if (a.ok) model = a.model;
    }
    const id = data.createTimetable(s, body.name, r.timetable.source, model, { kind: "copy", name: r.timetable.name, revision: r.number, unlocked: body.unlock }, { print: r.timetable.print, calendar: r.timetable.calendar });
    return c.json({ id }, 201);
  });

  // ---- real dates (src/calendar/calendar.ts): the app's own, never in the .fet file
  api.put("/orgs/:org/timetables/:tt/calendar", async (c) => {
    const s = scope(c, "edit");
    const date = z.string().max(10);
    const name = z.string().trim().max(100);
    const time = z.string().max(5);
    const Dates = z.object({
      terms: z.array(z.object({ name, start: date, end: date, firstWeek: z.number().int().min(0).max(MAX_WEEKS - 1).nullable() })).max(60),
      closed: z.array(z.object({ name, start: date, end: date })).max(500),
      days: z.array(z.object({ name: z.string().max(1000), week: z.number().int().min(0).max(MAX_WEEKS - 1), weekday: z.number().int().min(0).max(6).nullable(), bell: z.number().int().min(0).max(19) })).max(1000),
      bells: z.array(z.object({ name, hours: z.array(z.object({ name: z.string().max(1000), start: time, end: time })).max(1440) })).min(1).max(20),
      timeZone: z.string().max(64).refine(isTimeZone, "That isn't a time zone").optional(),
    });
    const body = z.object({ version: z.number().int().min(0), calendar: Dates.nullable() }).parse(await c.req.json());
    const byStart = (a: { start: string }, b: { start: string }) => a.start.localeCompare(b.start);
    body.calendar?.terms.sort(byStart);
    body.calendar?.closed.sort(byStart);
    return c.json({ version: data.setCalendar(s, c.req.param("tt"), body.version, body.calendar) });
  });

  api.get("/orgs/:org/timetables/:tt", (c) => {
    const s = scope(c, "view");
    const r = data.getRevision(s, c.req.param("tt"));
    return c.json({ ...r.timetable, revisionCreatedAt: r.createdAt, summary: summarize(r.model), role: s.role, choices: choiceCounts(r.model), logo: data.logoVersion(s) });
  });

  api.patch("/orgs/:org/timetables/:tt", async (c) => {
    const s = scope(c, "edit");
    const { name } = z.object({ name: z.string().trim().min(1).max(200) }).parse(await c.req.json());
    data.renameTimetable(s, c.req.param("tt"), name);
    return c.json({ ok: true });
  });

  /** How its pages are printed (src/print/settings.ts), for everyone and for its published link. */
  api.put("/orgs/:org/timetables/:tt/print", async (c) => {
    const s = scope(c, "edit");
    data.setPrint(s, c.req.param("tt"), PRINT.parse(await c.req.json()));
    return c.json({ ok: true });
  });

  api.delete("/orgs/:org/timetables/:tt", (c) => {
    data.deleteTimetable(scope(c, "manage"), c.req.param("tt"));
    return c.json({ ok: true });
  });

  const revParam = (c: Context<Env>) => {
    const q = c.req.query("rev");
    return q === undefined ? undefined : z.coerce.number().int().min(1).parse(q);
  };

  api.get("/orgs/:org/timetables/:tt/model", (c) => {
    // With `job`, the data that generation's timetable was made from: its revision, with the teachers the app chose for it.
    const job = c.req.query("job");
    const r = job ? data.getJobModel(scope(c, "view"), job) : data.getRevision(scope(c, "view"), c.req.param("tt"), revParam(c));
    if (r.timetable.id !== c.req.param("tt")) throw new HttpError(404, "No such job");
    const ctx = contextOf(r.model);
    // FET's own descriptions of the constraints, so the app shows them as FET does.
    const describe = (list: typeof r.model.timeConstraints) => list.map((x) => shortDescription(ctx, x));
    return c.json({ revision: r.number, model: r.model, descriptions: { time: describe(r.model.timeConstraints), space: describe(r.model.spaceConstraints) } });
  });

  api.get("/orgs/:org/timetables/:tt/fet", (c) => {
    const r = data.getRevision(scope(c, "view"), c.req.param("tt"), revParam(c));
    const fileName = (r.timetable.name.replace(/[^A-Za-z0-9 _-]+/g, "").trim() || "timetable") + ".fet";
    return c.body(writeFet(r.model), 200, { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${fileName}"` });
  });

  /** FET's CSV export (src/translator/csv.ts) as a zip: the data of the latest revision, or with `job` (an id, or "latest" for the
   * newest generation that made a timetable) that generation's revision and its timetable too. FET's three choices are `sep`,
   * `quote` and `head`. */
  api.get("/orgs/:org/timetables/:tt/csv", (c) => {
    const s = scope(c, "view");
    const tt = c.req.param("tt");
    const q = z
      .object({
        sep: z.enum(["comma", "semicolon", "verticalbar"]).default("comma"),
        quote: z.enum(["double", "single", "none"]).default("double"),
        head: z.enum(["1", "0"]).default("1"),
        job: z.string().max(100).optional(),
      })
      .parse(c.req.query());
    let jobId = q.job;
    if (jobId === "latest") {
      jobId = data.listJobs(s, tt).find((j) => (data.getJob(s, j.id).result as { placements?: unknown[] } | null)?.placements?.length)?.id;
      if (!jobId) throw new HttpError(422, "This timetable hasn't been generated yet");
    }
    let placements: Placement[] | null = null;
    if (jobId) {
      const j = data.getJob(s, jobId);
      if (j.timetableId !== tt) throw new HttpError(404, "No such job");
      placements = (j.result as { placements?: Placement[] } | null)?.placements ?? null;
      if (!placements?.length) throw new HttpError(422, "That generation has no timetable");
    }
    const r = jobId ? data.getJobModel(s, jobId) : data.getRevision(s, tt);
    const files = exportCsv(r.model, placements, {
      fieldSeparator: ({ comma: ",", semicolon: ";", verticalbar: "|" } as const)[q.sep],
      textQuote: ({ double: '"', single: "'", none: "" } as const)[q.quote],
      head: q.head === "1",
    });
    const base = r.timetable.name.replace(/[^A-Za-z0-9 _-]+/g, "").trim().replaceAll(" ", "_") || "timetable";
    const enc = new TextEncoder();
    const tree: Record<string, Uint8Array> = {};
    for (const [name, text] of Object.entries(files)) if (name !== "timetable.csv" || placements) tree[`${base}_${name}`] = enc.encode(text);
    return c.body(zipSync(tree, { level: 6 }), 200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${base}-csv.zip"` });
  });

  // ---- editing (docs/design/webapp.md, "Editing together")
  api.post("/orgs/:org/timetables/:tt/edits", async (c) => {
    const s = scope(c, "edit");
    const body = z.object({ base: z.number().int().min(1).optional(), edit: Edit }).parse(await c.req.json());
    // A filter with a regular expression is run first where it can be stopped, on the head revision; if another edit lands
    // meanwhile, this one is refused rather than run on a model the filter didn't see.
    const at = await pickFirst(data.getRevision(s, c.req.param("tt")), body.edit);
    if (typeof at === "string") throw new HttpError(422, at);
    const revision = data.addRevision(s, c.req.param("tt"), (model, number) => {
      if (at !== null && number !== at) throw new HttpError(409, "The timetable changed while the filter ran. Please try again.");
      const r = applyEdit(model, body.edit);
      if (!r.ok) throw new HttpError(422, r.refusal);
      // The ids the filter picked aren't kept with the history: the filter is.
      if ((body.edit.op === "lockMany" || body.edit.op === "unlockMany") && body.edit.which.kind === "filter") delete body.edit.which.filter.picked;
      // A CSV file's text isn't kept with the history: what it changed is in the revision itself.
      const kept = body.edit.op === "importCsv" ? { ...body.edit, text: undefined, lines: linesOf(body.edit.text).length } : body.edit;
      return { model: r.model, edit: kept };
    });
    return c.json({ revision }, 201);
  });

  /** What a removal would take with it, so the app can ask first, as FET does. */
  api.post("/orgs/:org/timetables/:tt/edits/preview", async (c) => {
    const body = z.object({ edit: Edit }).parse(await c.req.json());
    const r = data.getRevision(scope(c, "edit"), c.req.param("tt"));
    const at = await pickFirst(r, body.edit);
    if (typeof at === "string") return c.json({ takes: { activities: 0, timeConstraints: 0, spaceConstraints: 0, picked: { refused: at } } });
    const takes = preview(r.model, body.edit);
    // The spreading's new constraints, as FET describes them in its last confirmation.
    const sp = takes?.spread as { ok: boolean; added?: Parameters<typeof shortDescription>[1][] } | undefined;
    if (sp?.ok) {
      const ctx = contextOf(r.model);
      Object.assign(sp, { addedText: sp.added!.map((x) => shortDescription(ctx, x)) });
    }
    return c.json({ revision: r.number, takes });
  });

  api.get("/orgs/:org/timetables/:tt/revisions", (c) => c.json(data.listRevisions(scope(c, "view"), c.req.param("tt"))));

  api.get("/orgs/:org/timetables/:tt/compare", (c) => {
    const s = scope(c, "view");
    const n = (k: string) => z.coerce.number().int().min(1).parse(c.req.query(k));
    const a = data.getRevision(s, c.req.param("tt"), n("from"));
    const b = data.getRevision(s, c.req.param("tt"), n("to"));
    return c.json(compareModels(a.model, b.model));
  });

  /** An earlier revision, again as the newest: history is kept, nothing is lost. */
  api.post("/orgs/:org/timetables/:tt/restore", async (c) => {
    const s = scope(c, "edit");
    const { number } = z.object({ number: z.number().int().min(1) }).parse(await c.req.json());
    const old = data.getRevision(s, c.req.param("tt"), number);
    const revision = data.addRevision(s, c.req.param("tt"), () => ({ model: old.model, edit: { op: "restore", number }, pupils: old.pupils }));
    return c.json({ revision }, 201);
  });

  // ---- pupils (src/pupils/derive.ts): names from the database, classes and subgroups from the revision

  api.get("/orgs/:org/timetables/:tt/pupils", (c) => {
    const s = scope(c, "view");
    const r = data.getRevision(s, c.req.param("tt"), revParam(c));
    const names = new Map(data.listPupils(s, r.timetable.id).map((p) => [p.id, p]));
    const years = Object.entries(r.pupils).map(([year, yp]) => ({
      year,
      subgroups: yp.subgroups,
      pupils: yp.pupils.map((p) => ({ ...p, name: names.get(p.id)?.name ?? null, code: names.get(p.id)?.code ?? "" })),
    }));
    return c.json({ revision: r.number, years });
  });

  api.put("/orgs/:org/timetables/:tt/pupils/:year", async (c) => {
    const s = scope(c, "edit");
    const pupil = z.object({ id: z.string().optional(), name: z.string().trim().min(1, "Every pupil needs a name").max(200), code: z.string().trim().max(100).default(""), classes: z.array(z.string().trim().min(1).max(200)).max(100) });
    const body = z.object({ pupils: z.array(pupil).max(5000) }).parse(await c.req.json());
    const revision = data.setYearPupils(s, c.req.param("tt"), c.req.param("year"), body.pupils);
    return c.json({ revision }, 201);
  });

  api.delete("/orgs/:org/timetables/:tt/pupils/:pupil", (c) => {
    data.removePupil(scope(c, "edit"), c.req.param("tt"), c.req.param("pupil"));
    return c.json({ ok: true });
  });

  // ---- generation
  api.post("/orgs/:org/timetables/:tt/jobs", async (c) => {
    const s = scope(c, "edit");
    const body = z
      .object({
        timeLimitSeconds: z.number().int().min(1).max(config.maxTimeLimitSeconds).default(60),
        seeds: z.array(z.number()).optional(),
        engine: z.enum(ENGINE_IDS).default(DEFAULT_ENGINE),
        /** FET's "Generate multiple": how many timetables, one after another (src/engine/series.ts). */
        count: z.number().int().min(1).max(Math.min(MAX_TIMETABLES, config.maxSeries)).default(1),
        /** FET's settings for its files (src/engine/fetoutput.ts). */
        output: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])).optional(),
        /** Choose the teachers of lessons that have a list of possible ones (src/engine/choosing.ts). */
        chooseTeachers: z.boolean().default(true),
      })
      .parse(await c.req.json().catch(() => ({})));
    if (body.seeds) {
      const p = seedProblem(body.seeds);
      if (p) throw new HttpError(422, p);
    }
    if (!offeredEngines().includes(body.engine)) throw new HttpError(422, "That engine isn't available here");
    const outputIssue = body.output ? outputProblem(body.output) : null;
    if (outputIssue) throw new HttpError(422, outputIssue);
    const output = changedOutput(body.output ?? {});
    const r = data.getRevision(s, c.req.param("tt"));
    if (!r.model.activities.some((a) => a.active)) throw new HttpError(422, "Add at least one active activity before generating");
    if (!enoughDisk(config.db, config.minFreeBytes, config.minFreeTmpBytes)) throw new HttpError(507, LOW_DISK);
    const seeds = body.seeds ?? randomSeeds();
    const series: Series | undefined = body.count > 1 ? { id: randomUUID(), number: 1, count: body.count, seeds } : undefined;
    const settings = { timeLimitSeconds: body.timeLimitSeconds, engine: body.engine, fileName: fileStem(r.timetable.source.replace(/^FET example: /, ""), r.timetable.name), ...(series ? { series } : {}), ...(Object.keys(output).length ? { output } : {}), ...(body.chooseTeachers && chooses(r.model) ? { chooseTeachers: true } : {}) };
    const id = data.startJob(s, r.timetable.id, settings, series ? seriesSeeds(seeds, 1, series.count) : seeds, config.maxActiveJobsPerOrg);
    return c.json({ id }, 201);
  });

  /** Keeps a generated timetable as a new revision: FET's own *_data_and_timetable.fet of the run, which holds the data and
   * every placement as a locked starting time and room (src/engine/timetableexport.cpp, where each placement becomes a 100% ConstraintActivityPreferredStartingTime and room, not permanently locked). */
  api.post("/orgs/:org/jobs/:job/keep", (c) => {
    const s = scope(c, "edit");
    const j = data.getJob(s, c.req.param("job"));
    const folder = (j.result as { folder?: string } | null)?.folder;
    if (!folder) throw new HttpError(422, "This generation has no timetable to keep");
    const name = folder.split("/").pop()!.replace(/-(highest|current)$/, "");
    const f = data.getJobFile(s, j.id, `${folder}/${name}_data_and_timetable.fet`);
    const read = readFet(f.data);
    if (!read.ok) throw new HttpError(422, "FET's file of this timetable could not be read: " + read.error);
    const model = read.model;
    const revision = data.addRevision(s, j.timetableId, () => ({ model, edit: { op: "keepTimetable", job: j.id, revision: j.revision } }));
    return c.json({ revision }, 201);
  });

  api.get("/orgs/:org/timetables/:tt/jobs", (c) => c.json(data.listJobs(scope(c, "view"), c.req.param("tt"))));

  api.get("/orgs/:org/jobs/:job", (c) => {
    const j = data.getJob(scope(c, "view"), c.req.param("job"));
    return c.json({ ...j, queuePosition: j.state === "queued" ? data.countJobsAhead(j.createdAt) + 1 : null });
  });

  api.post("/orgs/:org/jobs/:job/stop", (c) => {
    data.stopJob(scope(c, "edit"), c.req.param("job"));
    return c.json({ ok: true });
  });

  api.get("/orgs/:org/jobs/:job/files", (c) => c.json(data.listJobFiles(scope(c, "view"), c.req.param("job"))));

  api.get("/orgs/:org/jobs/:job/files/*", (c) => {
    const s = scope(c, "view");
    const prefix = `/api/v1/orgs/${c.req.param("org")}/jobs/${c.req.param("job")}/files/`;
    const rel = decodeURIComponent(c.req.path.slice(prefix.length));
    const f = data.getJobFile(s, c.req.param("job"), rel);
    const ext = path.extname(f.path).toLowerCase();
    const type = { ".html": "text/html", ".css": "text/css", ".xml": "application/xml", ".csv": "text/csv", ".txt": "text/plain", ".fet": "application/xml" }[ext] ?? "application/octet-stream";
    const headers: Record<string, string> = { "Content-Type": `${type}; charset=utf-8` };
    // FET's own HTML pages are shown as they are, in a sandbox: no script runs, and they can't reach the app.
    headers["Content-Security-Policy"] = "sandbox; default-src 'none'; style-src 'self' 'unsafe-inline'; img-src data:";
    if (c.req.query("download") !== undefined || ![".html", ".css", ".txt"].includes(ext)) headers["Content-Disposition"] = `attachment; filename="${path.basename(f.path)}"`;
    return c.body(new Uint8Array(f.data), 200, headers);
  });

  // ---- following a timetable live: new revisions, generations, and who else has it open
  api.get("/orgs/:org/timetables/:tt/events", (c) => {
    const s = scope(c, "view");
    const tt = c.req.param("tt");
    data.getTimetable(s, tt);
    const me = person(c);
    return streamSSE(c, async (stream) => {
      const leave = arrive(tt, { personId: me.id, name: me.name });
      let gone = false;
      stream.onAbort(() => {
        gone = true;
      });
      let lastState = "";
      let lastHere = "";
      let beat = Date.now();
      try {
        while (!gone) {
          // Checked again each time: someone removed, or an organisation suspended, stops following at once.
          const now = data.authorize(me.id, s.orgId, "view");
          const state = JSON.stringify(data.liveState(now, tt));
          if (state !== lastState) {
            await stream.writeSSE({ event: "state", data: state });
            lastState = state;
          }
          const here = JSON.stringify(hereNow(tt));
          if (here !== lastHere) {
            await stream.writeSSE({ event: "here", data: here });
            lastHere = here;
          }
          if (Date.now() - beat > 20_000) {
            await stream.write(": still here\n\n");
            beat = Date.now();
          }
          await stream.sleep(config.liveIntervalMs);
        }
      } catch {
        // The page went away, or its access did: either way this stream ends.
      } finally {
        leave();
      }
    });
  });

  // ---- downloads
  api.get("/orgs/:org/jobs/:job/zip", (c) => {
    const { job, files } = data.jobFilesWithData(scope(c, "view"), c.req.param("job"));
    if (!files.length) throw new HttpError(404, "This generation has no files yet");
    const tree: Record<string, Uint8Array> = {};
    for (const f of files) tree[f.path] = new Uint8Array(f.data);
    const when = new Date(job.createdAt).toISOString().slice(0, 16).replace(/[-:T]/g, "");
    return c.body(zipSync(tree, { level: 6 }), 200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="timetable-${when}.zip"` });
  });

  /** Everything an organisation holds, for its owners: each timetable's newest .fet, its history, its pupils (in the CSV form
   * the Pupils page reads back), its generations, and the organisation's members. Generated files are left out: generating
   * again with the recorded seeds gives them back. */
  api.get("/orgs/:org/export", (c) => {
    const s = scope(c, "manage");
    const org = data.getOrg(s);
    const enc = new TextEncoder();
    const tree: Record<string, Uint8Array> = {};
    const used = new Set<string>();
    const folderFor = (name: string) => {
      const base = name.replace(/[^\p{L}\p{N} ._()-]+/gu, "").trim().slice(0, 80) || "timetable";
      let f = base;
      for (let i = 2; used.has(f.toLowerCase()); i++) f = `${base} (${i})`;
      used.add(f.toLowerCase());
      return f;
    };
    const { members, invited } = data.listMembers(s);
    tree["members.csv"] = enc.encode(csv([["Name", "Email", "Role", "Since"], ...members.map((m) => [m.name, m.email, m.role, iso(m.since)]), ...invited.map((i) => ["", i.email, i.role + " (invited)", iso(i.createdAt)])]));
    const version = data.logoVersion(s);
    if (version) {
      const logo = data.getLogo(s);
      tree[`logo.${logoType(logo)?.split("/")[1] ?? "bin"}`] = new Uint8Array(logo);
    }
    const list = data.listTimetables(s);
    for (const t of list) {
      const dir = folderFor(t.name);
      const head = data.getRevision(s, t.id);
      tree[`${dir}/${dir}.fet`] = enc.encode(writeFet(head.model));
      if (head.timetable.print) tree[`${dir}/print.json`] = enc.encode(JSON.stringify(head.timetable.print, null, 1));
      tree[`${dir}/history.json`] = enc.encode(JSON.stringify(data.listRevisions(s, t.id), null, 1));
      const { calendar } = head.timetable;
      if (calendar) tree[`${dir}/dates.json`] = enc.encode(JSON.stringify(calendar, null, 1));
      tree[`${dir}/generations.json`] = enc.encode(JSON.stringify(data.listJobs(s, t.id).map((j) => ({ ...j, seeds: data.getJob(s, j.id).seeds })), null, 1));
      const names = new Map(data.listPupils(s, t.id).map((p) => [p.id, p]));
      const rows: string[][] = [];
      for (const [year, yp] of Object.entries(head.pupils)) for (const p of yp.pupils) rows.push([names.get(p.id)?.name ?? "", year, names.get(p.id)?.code ?? "", p.classes.join("; ")]);
      if (rows.length) tree[`${dir}/pupils.csv`] = enc.encode(csv([["Name", "Year", "Code", "Classes"], ...rows]));
    }
    tree["README.txt"] = enc.encode(
      `Everything ${org.name} holds in Timetabler, exported ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.\n\n` +
        `Each folder is one timetable: its newest data as a FET file (opens in FET 7.14.1), its history, its dates (terms and\n` +
        `holidays) if it has any, its generations with their seeds, and its pupils as a CSV file the Pupils page can read back. members.csv lists the organisation's people.\n` +
        `Timetabler is free software derived from FET by Liviu Lalescu, Volker Dirr and contributors (GNU AGPL v3).\n`,
    );
    const stamp = new Date().toISOString().slice(0, 10);
    return c.body(zipSync(tree, { level: 6 }), 200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="timetabler-export-${stamp}.zip"` });
  });

  // ---- publishing (docs/design/webapp.md, "Roles": owners publish; anyone with the link sees that timetable only)
  api.post("/orgs/:org/timetables/:tt/publish", async (c) => {
    const s = scope(c, "manage");
    const { job } = z.object({ job: z.string().max(100) }).parse(await c.req.json());
    return c.json({ link: data.publish(s, c.req.param("tt"), job) }, 201);
  });

  api.delete("/orgs/:org/timetables/:tt/publish", (c) => {
    data.unpublish(scope(c, "manage"), c.req.param("tt"));
    return c.json({ ok: true });
  });

  api.get("/p/:link", (c) => {
    const link = c.req.param("link");
    if (!/^[A-Za-z0-9_-]{10,64}$/.test(link)) throw new HttpError(404, "This link doesn't show a timetable, or no longer does");
    const p = data.getPublished({ link });
    const calendar = p.calendar && fitCalendar(p.calendar, p.model).calendar;
    c.header("Cache-Control", "no-store");
    c.header("X-Robots-Tag", "noindex");
    return c.json({ org: p.org, name: p.name, publishedAt: p.publishedAt, madeAt: p.madeAt, calendar, print: p.print, logo: p.logo, model: publicModel(p.model, p.print), placements: p.placements, feed: feedReady(calendar) ? p.feedKey : null, editor: data.editorPath(c.get("person")?.id, p.orgId, p.id) });
  });

  // A calendar feed (src/calendar/feed.ts): fetched by Google, Outlook and phones, which can't sign in. It says no more than the link.
  api.get("/feed/:key/:file", (c) => {
    c.header("X-Robots-Tag", "noindex");
    const key = c.req.param("key");
    const what = readFeedName(c.req.param("file"));
    if (!what || !/^[A-Za-z0-9_-]{10,64}$/.test(key)) throw new HttpError(404, "There is no such calendar");
    const p = data.getPublished({ feedKey: key });
    const model = publicModel(p.model, p.print);
    // People share events, so the timetable's id isn't in them as it is.
    const id = createHash("sha256").update(p.id).digest("hex").slice(0, 24);
    const body = feed({ id, school: schoolName({ school: p.print?.school ?? "" }, model.institution, p.org), timetable: p.name, model, placements: p.placements as Placement[], calendar: p.calendar, long: p.print?.names === "long" }, what.view, what.of);
    return c.body(body, 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="lessons.ics"', "Cache-Control": "private, max-age=900" });
  });

  api.get("/p/:link/logo", (c) => {
    c.header("X-Robots-Tag", "noindex");
    return showLogo(c, data.getPublishedLogo(c.req.param("link")));
  });

  app.route("/api/v1", api);
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));
  return app;
}

/** What a published link shows of a timetable: the week, the names of its teachers, students sets and rooms, and its active
 * activities. Not its constraints, or anything about pupils. Long names and comments are sent only if someone saved print settings
 * that show them: a link published before that goes on showing what it did. */
export function publicModel(m: FetModel, print: PrintSettings | null = null) {
  const named = (e: { name: string; longName: string; comments: string }) => ({
    name: e.name,
    ...(print && (print.notes || print.names === "long") && e.longName ? { longName: e.longName } : {}),
    ...(print?.comments && e.comments ? { comments: e.comments } : {}),
  });
  const activities = [];
  for (const a of m.activities) if (a.active) activities.push({ id: a.id, subject: a.subject, teachers: a.teachers, students: a.students, duration: a.duration, active: true });
  return {
    institution: m.institution,
    mode: m.mode,
    daysPerTerm: m.daysPerTerm,
    days: m.days.map((d) => ({ name: d.name, longName: d.longName })),
    hours: m.hours.map((h) => ({ name: h.name, longName: h.longName })),
    subjects: m.subjects.map((x) => ({ ...named(x), comments: undefined })),
    teachers: m.teachers.map(named),
    studentsSets: m.studentsSets.map((x) => ({ ...named(x), below: x.below })),
    rooms: m.rooms.map(named),
    activities,
  };
}

/** How many lessons (a split one counts once) have a list of possible teachers, and how many of those have no teacher yet. */
function choiceCounts(m: FetModel) {
  const list = choices(m).filter((c) => !c.byHand && c.hours > 0);
  return { total: list.length, without: list.filter((c) => c.teacher === null).length };
}

const iso = (d: Date | string | number) => new Date(d).toISOString();

/** CSV as spreadsheets read it: commas, quotes around a field that needs them, a byte order mark for UTF-8. */
function csv(rows: string[][]): string {
  const field = (v: string) => (/[",\n\r;]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  return "\uFEFF" + rows.map((r) => r.map((v) => field(String(v ?? ""))).join(",")).join("\r\n") + "\r\n";
}

/** Kinds whose description in FET is another kind's: "activities max activity tags from set in selected time slots" says
 * "Activities occupy max time slots from selection" (timeconstraint.cpp 82992 in 7.14.1), copied from that one. */
const WRONG_DESCRIPTION = new Set(["ActivitiesMaxActivityTagsFromSetInSelectedTimeSlots"]);

/** A type's label, or its name in words, such as "Activity preferred starting time", where FET's description starts with
 * placeholders ("Activity with id={a0} ({A0})") or only with "Activities with:", which eight kinds share. */
function plainLabel(name: string, label: string) {
  if (!label.includes("{") && !label.endsWith(":") && !WRONG_DESCRIPTION.has(name)) return label;
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words[0].toUpperCase() + words.slice(1);
}

/**
 * For a lock or unlock by an advanced filter with a regular expression, the activities it picks, worked out in a worker thread
 * that is stopped if it runs too long (src/edit/filter-safely.ts), and kept on the edit for lock.ts. Returns the revision it was
 * worked out on, null when there was nothing to work out, or why the filter can't be run.
 */
async function pickFirst(head: { number: number; model: FetModel }, edit: Edit): Promise<number | null | string> {
  if ((edit.op !== "lockMany" && edit.op !== "unlockMany") || edit.which.kind !== "filter") return null;
  const f = edit.which.filter;
  delete f.picked;
  if (filterProblem(f) || !hasRegexp(f)) return null;
  const picked = await pickSafely(head.model, f);
  if (typeof picked === "string") return picked;
  f.picked = picked;
  return head.number;
}

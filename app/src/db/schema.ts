// The app's database, through Drizzle so that it can move from SQLite to Postgres (docs/design/webapp.md, "The data model").
// Only src/server/data.ts and the worker's queue use these tables; route handlers never do.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { sql } from "drizzle-orm";
import { blob, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { PrintSettings } from "../print/settings.js";
import type { Calendar } from "../calendar/calendar.js";
import type { Summary } from "../translator/model.js";

const now = () => sql`(unixepoch('subsec') * 1000)`;
const created = () => integer("created_at", { mode: "timestamp_ms" }).notNull().default(now());

export const people = sqliteTable("people", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  createdAt: created(),
});

export const orgs = sqliteTable("orgs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: created(),
  /** Set by a platform administrator: its people can't open anything until it is lifted. */
  suspendedAt: integer("suspended_at", { mode: "timestamp_ms" }),
  /** Printed on its timetables: a small PNG, JPEG or WebP (src/print/logo.ts), and a new version each time it changes. */
  logo: blob("logo", { mode: "buffer" }),
  logoVersion: text("logo_version"),
});

export const ROLES = ["owner", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const memberships = sqliteTable(
  "memberships",
  {
    orgId: text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    role: text("role", { enum: ROLES }).notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.personId] }), index("memberships_person").on(t.personId)],
);

export const sessions = sqliteTable("sessions", {
  /** SHA-256 of the cookie's token, so a copy of the database holds no usable session. */
  tokenHash: text("token_hash").primaryKey(),
  personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
  createdAt: created(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

/** An owner's invitation: whoever signs in with this email, verified by the sign-in, becomes a member with this role. */
export const invitations = sqliteTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role", { enum: ROLES }).notNull(),
    invitedBy: text("invited_by").references(() => people.id, { onDelete: "set null" }),
    createdAt: created(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("invitations_email").on(t.email), index("invitations_org").on(t.orgId)],
);

/** One-time sign-in codes sent by email. Only a hash of the code is kept. */
export const signInCodes = sqliteTable("sign_in_codes", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  createdAt: created(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

/** A sign-in with an OpenID Connect provider in progress: what the callback must match (state, PKCE verifier, nonce). */
export const oidcStates = sqliteTable("oidc_states", {
  state: text("state").primaryKey(),
  provider: text("provider").notNull(),
  codeVerifier: text("code_verifier").notNull(),
  nonce: text("nonce").notNull(),
  createdAt: created(),
});

export const timetables = sqliteTable(
  "timetables",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    headRevision: integer("head_revision").notNull(),
    /** Where it came from: the uploaded file's name, or the example's path. */
    source: text("source").notNull().default(""),
    /** The head revision's counts, for the list (summarize() in src/translator/model.ts); null for rows made before it existed. */
    summary: text("summary", { mode: "json" }).$type<Summary>(),
    createdBy: text("created_by").references(() => people.id, { onDelete: "set null" }),
    createdAt: created(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now()),
    /** Published: the generation shown at /p/LINK to anyone with the link. A new link each time, so unpublishing revokes it. */
    publishedJobId: text("published_job_id"),
    publishedLink: text("published_link").unique(),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    /** In the addresses of the calendar feeds (src/calendar/feed.ts). Unlike the link, it stays when another generation is published,
     * so that people's calendars follow it; it goes when publishing stops. */
    feedKey: text("feed_key").unique(),
    /** How its pages are printed; null until someone saves that (src/print/settings.ts). */
    print: text("print", { mode: "json" }).$type<PrintSettings>(),
    /** Terms, holidays, weekdays and lesson times (src/calendar/calendar.ts); null until someone sets them. Beside the revisions,
     * not in them: FET has no dates, and restoring an older revision shouldn't move the terms. */
    calendar: text("calendar", { mode: "json" }).$type<Calendar>(),
    /** Counts the changes to `calendar`, so that two people can't overwrite each other's. */
    calendarVersion: integer("calendar_version").notNull().default(0),
  },
  (t) => [index("timetables_org").on(t.orgId)],
);

export const revisions = sqliteTable(
  "revisions",
  {
    timetableId: text("timetable_id").notNull().references(() => timetables.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    authorId: text("author_id").references(() => people.id, { onDelete: "set null" }),
    createdAt: created(),
    /** The whole model as JSON (src/translator/model.ts). */
    model: text("model", { mode: "json" }).notNull(),
    /** The edit that made it, as JSON; for revision 1, how it was imported. */
    edit: text("edit", { mode: "json" }).notNull(),
    /** Each year's pupils by id, their classes and subgroups (src/pupils/derive.ts, PupilsData); null when there are none.
     * Names are not here, but in `pupils`, so that removing a pupil removes their name from every revision. */
    pupils: text("pupils", { mode: "json" }),
  },
  (t) => [primaryKey({ columns: [t.timetableId, t.number] })],
);

export const JOB_STATES = ["queued", "running", "finished", "failed", "stopped"] as const;
export type JobState = (typeof JOB_STATES)[number];

/** Pupils' names, for one timetable. Children's personal data: scoped to the organisation, never written into a .fet file, and
 * deleted outright when a pupil is removed (docs/design/webapp.md, "Pupils and their classes"). */
export const pupils = sqliteTable(
  "pupils",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    timetableId: text("timetable_id").notNull().references(() => timetables.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The school's own reference for the pupil, if any. */
    code: text("code").notNull().default(""),
    createdAt: created(),
  },
  (t) => [index("pupils_timetable").on(t.timetableId)],
);

export const jobs = sqliteTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    timetableId: text("timetable_id").notNull().references(() => timetables.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    state: text("state", { enum: JOB_STATES }).notNull().default("queued"),
    stopRequested: integer("stop_requested", { mode: "boolean" }).notNull().default(false),
    /** { timeLimitSeconds, fileName, engine }; no engine on jobs from before there was a choice (src/engine/engines.ts) */
    settings: text("settings", { mode: "json" }).notNull(),
    /** The six seed components given to fet-cl, so a job can be repeated exactly. */
    seeds: text("seeds", { mode: "json" }).notNull(),
    /** { placed, total, at } while it runs. */
    progress: text("progress", { mode: "json" }),
    /** solved, impossible, timed out, interrupted, or rejected; null until it ends. */
    outcome: text("outcome"),
    /** fet-cl's own output. */
    log: text("log").notNull().default(""),
    /** Placements, soft conflicts and seeds read back from the result files. */
    result: text("result", { mode: "json" }),
    error: text("error"),
    worker: text("worker"),
    createdBy: text("created_by").references(() => people.id, { onDelete: "set null" }),
    createdAt: created(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("jobs_timetable").on(t.timetableId), index("jobs_state").on(t.state)],
);

export const jobFiles = sqliteTable(
  "job_files",
  {
    jobId: text("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    /** Relative to fet-cl's output folder, such as timetables/x/x_teachers_days_horizontal.html. */
    path: text("path").notNull(),
    size: integer("size").notNull(),
    data: blob("data", { mode: "buffer" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.path] })],
);

export const audit = sqliteTable(
  "audit",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orgId: text("org_id"),
    /** Ids only, never names or emails. */
    personId: text("person_id"),
    action: text("action").notNull(),
    target: text("target"),
    at: created(),
  },
  (t) => [index("audit_org").on(t.orgId)],
);

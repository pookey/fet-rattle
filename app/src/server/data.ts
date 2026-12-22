// The data layer: the only code that touches the database for requests. Every function that reads or changes an
// organisation's data takes a Scope, which only `authorize` makes, and adds its organisation to every query. That is the
// wall between organisations (docs/design/webapp.md, "Security and personal data").
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { audit, jobFiles, jobs, memberships, orgs, people, revisions, sessions, timetables, type Role } from "../db/schema.js";
import { summarize, type FetModel } from "../translator/model.js";

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

/** What a role may do (the table "Roles" of webapp.md). */
export type Action = "view" | "edit" | "manage";
/** Write transactions take the write lock at the start, so that one which reads first can wait for another process's
 * write (the busy timeout) instead of failing when it comes to write (SQLITE_BUSY in WAL mode). */
const IMMEDIATE = { behavior: "immediate" } as const;
const ALLOWED: Record<Role, Action[]> = { owner: ["view", "edit", "manage"], editor: ["view", "edit"], viewer: ["view"] };

declare const scopeBrand: unique symbol;
export interface Scope {
  readonly orgId: string;
  readonly personId: string;
  readonly role: Role;
  readonly [scopeBrand]: true;
}

const SESSION_DAYS = 30;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function makeData(db: Db) {
  const log = (orgId: string | null, personId: string | null, action: string, target: string | null = null) =>
    db.insert(audit).values({ orgId, personId, action, target }).run();

  return {
    // ---- people and sessions (not part of any organisation)

    /** The development sign-in: finds or makes the person, and gives a new person an organisation of their own. */
    signInDev(email: string, name: string): { token: string; personId: string } {
      const clean = email.trim().toLowerCase();
      return db.transaction((tx) => {
        let person = tx.select().from(people).where(eq(people.email, clean)).get();
        if (!person) {
          person = { id: randomUUID(), email: clean, name: name.trim() || clean.split("@")[0], createdAt: new Date() };
          tx.insert(people).values(person).run();
          const orgId = randomUUID();
          tx.insert(orgs).values({ id: orgId, name: `${person.name}'s organisation` }).run();
          tx.insert(memberships).values({ orgId, personId: person.id, role: "owner" }).run();
          tx.insert(audit).values({ orgId, personId: person.id, action: "org.create" }).run();
        }
        const token = randomBytes(32).toString("base64url");
        tx.insert(sessions).values({ tokenHash: hash(token), personId: person.id, expiresAt: new Date(Date.now() + SESSION_DAYS * 86400e3) }).run();
        tx.insert(audit).values({ personId: person.id, action: "session.create" }).run();
        return { token, personId: person.id };
      }, IMMEDIATE);
    },

    personForToken(token: string | undefined) {
      if (!token) return null;
      const row = db
        .select({ id: people.id, email: people.email, name: people.name })
        .from(sessions)
        .innerJoin(people, eq(people.id, sessions.personId))
        .where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, new Date())))
        .get();
      return row ?? null;
    },

    signOut(token: string) {
      db.delete(sessions).where(eq(sessions.tokenHash, hash(token))).run();
    },

    membershipsOf(personId: string) {
      return db
        .select({ id: orgs.id, name: orgs.name, role: memberships.role })
        .from(memberships)
        .innerJoin(orgs, eq(orgs.id, memberships.orgId))
        .where(eq(memberships.personId, personId))
        .orderBy(asc(orgs.createdAt))
        .all();
    },

    /** The only way to get a Scope: the person's membership of the organisation, if their role allows the action.
     * A person who isn't a member gets "not found", so ids of other organisations reveal nothing. */
    authorize(personId: string, orgId: string, action: Action): Scope {
      const m = db.select({ role: memberships.role }).from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.personId, personId))).get();
      if (!m) throw new HttpError(404, "No such organisation");
      if (!ALLOWED[m.role].includes(action)) throw new HttpError(403, "Your role in this organisation doesn't allow that");
      return { orgId, personId, role: m.role } as Scope;
    },

    // ---- timetables

    listTimetables(s: Scope) {
      return db
        .select({ id: timetables.id, name: timetables.name, headRevision: timetables.headRevision, source: timetables.source, summary: timetables.summary, createdAt: timetables.createdAt, updatedAt: timetables.updatedAt })
        .from(timetables)
        .where(eq(timetables.orgId, s.orgId))
        .orderBy(desc(timetables.updatedAt))
        .all();
    },

    createTimetable(s: Scope, name: string, source: string, model: FetModel, how: object) {
      const id = randomUUID();
      db.transaction((tx) => {
        tx.insert(timetables).values({ id, orgId: s.orgId, name, headRevision: 1, source, summary: summarize(model), createdBy: s.personId }).run();
        tx.insert(revisions).values({ timetableId: id, number: 1, authorId: s.personId, model, edit: how }).run();
        tx.insert(audit).values({ orgId: s.orgId, personId: s.personId, action: "timetable.create", target: id }).run();
      }, IMMEDIATE);
      return id;
    },

    getTimetable(s: Scope, id: string) {
      const t = db.select().from(timetables).where(and(eq(timetables.id, id), eq(timetables.orgId, s.orgId))).get();
      if (!t) throw new HttpError(404, "No such timetable");
      return t;
    },

    /** The model of a revision (the newest if none is given). */
    getRevision(s: Scope, id: string, number?: number) {
      const t = this.getTimetable(s, id);
      const n = number ?? t.headRevision;
      const r = db
        .select({ number: revisions.number, createdAt: revisions.createdAt, model: revisions.model, authorId: revisions.authorId })
        .from(revisions)
        .where(and(eq(revisions.timetableId, t.id), eq(revisions.number, n)))
        .get();
      if (!r) throw new HttpError(404, "No such revision");
      return { timetable: t, number: r.number, createdAt: r.createdAt, model: r.model as FetModel };
    },

    /**
     * A new revision from the newest one: `make` gets the newest model and gives the next, or throws to refuse. In one transaction, so
     * edits made at the same time are put in order and each applies to the one before.
     */
    addRevision(s: Scope, id: string, make: (model: FetModel, number: number) => { model: FetModel; edit: object }) {
      return db.transaction((tx) => {
        const t = tx.select().from(timetables).where(and(eq(timetables.id, id), eq(timetables.orgId, s.orgId))).get();
        if (!t) throw new HttpError(404, "No such timetable");
        const head = tx.select({ model: revisions.model }).from(revisions).where(and(eq(revisions.timetableId, id), eq(revisions.number, t.headRevision))).get();
        const next = make(head!.model as FetModel, t.headRevision);
        const number = t.headRevision + 1;
        tx.insert(revisions).values({ timetableId: id, number, authorId: s.personId, model: next.model, edit: next.edit }).run();
        tx.update(timetables).set({ headRevision: number, summary: summarize(next.model), updatedAt: new Date() }).where(eq(timetables.id, id)).run();
        return number;
      }, IMMEDIATE);
    },

    /** Every revision, newest first, without its model. */
    listRevisions(s: Scope, id: string) {
      const t = this.getTimetable(s, id);
      return db
        .select({ number: revisions.number, createdAt: revisions.createdAt, edit: revisions.edit, author: people.name })
        .from(revisions)
        .leftJoin(people, eq(people.id, revisions.authorId))
        .where(eq(revisions.timetableId, t.id))
        .orderBy(desc(revisions.number))
        .all();
    },

    renameTimetable(s: Scope, id: string, name: string) {
      this.getTimetable(s, id);
      db.update(timetables).set({ name, updatedAt: new Date() }).where(and(eq(timetables.id, id), eq(timetables.orgId, s.orgId))).run();
      log(s.orgId, s.personId, "timetable.rename", id);
    },

    deleteTimetable(s: Scope, id: string) {
      this.getTimetable(s, id);
      db.delete(timetables).where(and(eq(timetables.id, id), eq(timetables.orgId, s.orgId))).run();
      log(s.orgId, s.personId, "timetable.delete", id);
    },

    // ---- generation jobs

    /** Queues a generation of the timetable's latest revision. Refused while this timetable already has one waiting or running,
     * or while the organisation has `maxActive` of them. */
    startJob(s: Scope, timetableId: string, settings: { timeLimitSeconds: number; fileName?: string }, seeds: number[], maxActive = Infinity) {
      return db.transaction((tx) => {
        const t = this.getTimetable(s, timetableId);
        const active = tx
          .select({ timetableId: jobs.timetableId })
          .from(jobs)
          .where(and(eq(jobs.orgId, s.orgId), inArray(jobs.state, ["queued", "running"])))
          .all();
        if (active.some((a) => a.timetableId === t.id)) throw new HttpError(409, "This timetable is already being generated. Stop that generation first, or wait for it to end.");
        if (active.length >= maxActive) throw new HttpError(429, `Your organisation already has ${active.length} generations waiting or running, the most it can have at once. Try again when one ends.`);
        const id = randomUUID();
        tx.insert(jobs).values({ id, orgId: s.orgId, timetableId: t.id, revision: t.headRevision, settings, seeds, createdBy: s.personId }).run();
        log(s.orgId, s.personId, "job.start", id);
        return id;
      }, IMMEDIATE);
    },

    listJobs(s: Scope, timetableId: string) {
      this.getTimetable(s, timetableId);
      return db
        .select({ id: jobs.id, revision: jobs.revision, state: jobs.state, outcome: jobs.outcome, progress: jobs.progress, settings: jobs.settings, createdAt: jobs.createdAt, startedAt: jobs.startedAt, finishedAt: jobs.finishedAt })
        .from(jobs)
        .where(and(eq(jobs.timetableId, timetableId), eq(jobs.orgId, s.orgId)))
        .orderBy(desc(jobs.createdAt))
        .all();
    },

    getJob(s: Scope, jobId: string) {
      const j = db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.orgId, s.orgId))).get();
      if (!j) throw new HttpError(404, "No such job");
      return j;
    },

    stopJob(s: Scope, jobId: string) {
      const j = this.getJob(s, jobId);
      if (j.state === "queued") {
        db.update(jobs).set({ state: "stopped", outcome: "interrupted", finishedAt: new Date() }).where(and(eq(jobs.id, jobId), eq(jobs.orgId, s.orgId), eq(jobs.state, "queued"))).run();
      } else if (j.state === "running") {
        db.update(jobs).set({ stopRequested: true }).where(and(eq(jobs.id, jobId), eq(jobs.orgId, s.orgId))).run();
      }
      log(s.orgId, s.personId, "job.stop", jobId);
    },

    listJobFiles(s: Scope, jobId: string) {
      this.getJob(s, jobId);
      return db.select({ path: jobFiles.path, size: jobFiles.size }).from(jobFiles).where(eq(jobFiles.jobId, jobId)).orderBy(asc(jobFiles.path)).all();
    },

    getJobFile(s: Scope, jobId: string, filePath: string) {
      this.getJob(s, jobId);
      const f = db.select().from(jobFiles).where(and(eq(jobFiles.jobId, jobId), eq(jobFiles.path, filePath))).get();
      if (!f) throw new HttpError(404, "No such file");
      return f;
    },

    countJobsAhead(createdAt: Date) {
      return db.select({ n: sql<number>`count(*)` }).from(jobs).where(and(eq(jobs.state, "queued"), sql`${jobs.createdAt} < ${createdAt.getTime()}`)).get()?.n ?? 0;
    },
  };
}

export type Data = ReturnType<typeof makeData>;

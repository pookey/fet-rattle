// The data layer: the only code that touches the database for requests. Every function that reads or changes an
// organisation's data takes a Scope, which only `authorize` makes, and adds its organisation to every query. That is the
// wall between organisations (docs/design/webapp.md, "Security and personal data").
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { Db } from "../db/client.js";
import { give } from "../edit/teacherchoice.js";
import { audit, invitations, jobFiles, jobs, memberships, oidcStates, orgs, people, pupils, revisions, sessions, signInCodes, timetables, type Role } from "../db/schema.js";
import { calendarProblem, type Calendar } from "../calendar/calendar.js";
import type { EngineId } from "../engine/engines.js";
import type { Series } from "../engine/series.js";
import type { OutputSettings } from "../engine/fetoutput.js";
import { unpack } from "./disk.js";
import { followEdit, PupilsRefused, setYearPupils as setYearPupilsIn, type PupilsData } from "../pupils/derive.js";
import type { PrintSettings } from "../print/settings.js";
import { summarize, type FetModel } from "../translator/model.js";
import { readFet } from "../translator/read.js";
import { writeFet } from "../translator/write.js";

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
const INVITATION_DAYS = 14;
const CODE_MINUTES = 10;
const CODE_ATTEMPTS = 5;
const CODES_PER_HOUR = 5;
const OIDC_MINUTES = 10;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Refuses to take away the organisation's last owner. */
function lastOwnerCheck(tx: Pick<Db, "select">, orgId: string) {
  const owners = tx.select({ n: sql<number>`count(*)` }).from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.role, "owner"))).get()!.n;
  if (owners <= 1) throw new HttpError(409, "An organisation needs at least one owner. Make someone else an owner first.");
}

/** Finds or makes the person with this (verified, lower-case) email, turns their pending invitations into memberships, and
 * starts a session. */
function signIn(tx: Pick<Db, "select" | "insert" | "delete">, clean: string, name: string): { token: string; personId: string } {
  let person = tx.select().from(people).where(eq(people.email, clean)).get();
  if (!person) {
    person = { id: randomUUID(), email: clean, name: name.trim().slice(0, 100) || clean.split("@")[0], createdAt: new Date() };
    tx.insert(people).values(person).run();
    tx.insert(audit).values({ personId: person.id, action: "person.create" }).run();
  }
  const now = new Date();
  for (const inv of tx.select().from(invitations).where(and(eq(invitations.email, clean), gt(invitations.expiresAt, now))).all()) {
    const has = tx.select().from(memberships).where(and(eq(memberships.orgId, inv.orgId), eq(memberships.personId, person.id))).get();
    if (!has) tx.insert(memberships).values({ orgId: inv.orgId, personId: person.id, role: inv.role }).run();
    tx.delete(invitations).where(eq(invitations.id, inv.id)).run();
    tx.insert(audit).values({ orgId: inv.orgId, personId: person.id, action: "invitation.accept", target: inv.id }).run();
  }
  const token = randomBytes(32).toString("base64url");
  tx.insert(sessions).values({ tokenHash: hash(token), personId: person.id, expiresAt: new Date(Date.now() + SESSION_DAYS * 86400e3) }).run();
  tx.insert(audit).values({ personId: person.id, action: "session.create" }).run();
  return { token, personId: person.id };
}

export function makeData(db: Db) {
  const log = (orgId: string | null, personId: string | null, action: string, target: string | null = null) =>
    db.insert(audit).values({ orgId, personId, action, target }).run();

  return {
    // ---- people and sessions (not part of any organisation)

    /** The development sign-in: as signInVerified, and a new person with no invitation gets an organisation of their own. */
    signInDev(email: string, name: string): { token: string; personId: string } {
      const clean = email.trim().toLowerCase();
      return db.transaction((tx) => {
        const known = tx.select({ id: people.id }).from(people).where(eq(people.email, clean)).get();
        const invited = tx.select({ id: invitations.id }).from(invitations).where(and(eq(invitations.email, clean), gt(invitations.expiresAt, new Date()))).get();
        const r = signIn(tx, clean, name);
        if (!known && !invited) {
          const orgId = randomUUID();
          const n = tx.select({ name: people.name }).from(people).where(eq(people.id, r.personId)).get()!.name;
          tx.insert(orgs).values({ id: orgId, name: `${n}'s organisation` }).run();
          tx.insert(memberships).values({ orgId, personId: r.personId, role: "owner" }).run();
          tx.insert(audit).values({ orgId, personId: r.personId, action: "org.create" }).run();
        }
        return r;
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

    /** A sign-in whose email was verified (by an OpenID Connect provider, or by a code sent to it): finds or makes the
     * person, turns their pending invitations into memberships, and starts a session. A new person gets no organisation
     * of their own: they join by invitation, or a platform administrator makes one. */
    signInVerified(email: string, name: string): { token: string; personId: string } {
      return db.transaction((tx) => signIn(tx, email.trim().toLowerCase(), name), IMMEDIATE);
    },

    /** A new six-digit code for this email, to be sent to it. At most CODES_PER_HOUR an hour for one address. */
    newSignInCode(email: string): string {
      const clean = email.trim().toLowerCase();
      return db.transaction((tx) => {
        const hourAgo = new Date(Date.now() - 3600e3);
        const recent = tx.select({ n: sql<number>`count(*)` }).from(signInCodes).where(and(eq(signInCodes.email, clean), gt(signInCodes.createdAt, hourAgo))).get()!.n;
        if (recent >= CODES_PER_HOUR) throw new HttpError(429, "Too many codes have been sent to this address. Try again in an hour.");
        const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
        tx.insert(signInCodes).values({ id: randomUUID(), email: clean, codeHash: hash(clean + ":" + code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60e3) }).run();
        return code;
      }, IMMEDIATE);
    },

    /** Checks a code against the newest one sent to this email; a few wrong tries use it up. True when it matches, and then
     * every code for this email is spent. */
    checkSignInCode(email: string, code: string): boolean {
      const clean = email.trim().toLowerCase();
      return db.transaction((tx) => {
        const row = tx.select().from(signInCodes).where(and(eq(signInCodes.email, clean), gt(signInCodes.expiresAt, new Date()))).orderBy(desc(signInCodes.createdAt)).limit(1).get();
        if (!row || row.attempts >= CODE_ATTEMPTS) return false;
        const ok = timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(hash(clean + ":" + code.trim())));
        if (ok) tx.delete(signInCodes).where(eq(signInCodes.email, clean)).run();
        else tx.update(signInCodes).set({ attempts: row.attempts + 1 }).where(eq(signInCodes.id, row.id)).run();
        return ok;
      }, IMMEDIATE);
    },

    saveOidcState(v: { state: string; provider: string; codeVerifier: string; nonce: string }) {
      db.delete(oidcStates).where(sql`${oidcStates.createdAt} < ${Date.now() - OIDC_MINUTES * 60e3}`).run();
      db.insert(oidcStates).values(v).run();
    },

    /** The saved sign-in for this state, used once; null if unknown or older than OIDC_MINUTES. */
    takeOidcState(state: string, provider: string) {
      const row = db.select().from(oidcStates).where(and(eq(oidcStates.state, state), eq(oidcStates.provider, provider))).get();
      if (!row) return null;
      db.delete(oidcStates).where(eq(oidcStates.state, state)).run();
      return row.createdAt.getTime() < Date.now() - OIDC_MINUTES * 60e3 ? null : row;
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
      const o = db.select({ suspendedAt: orgs.suspendedAt }).from(orgs).where(eq(orgs.id, orgId)).get();
      if (o?.suspendedAt) throw new HttpError(403, "This organisation is suspended. Its owners can ask the administrator why.");
      if (!ALLOWED[m.role].includes(action)) throw new HttpError(403, "Your role in this organisation doesn't allow that");
      return { orgId, personId, role: m.role } as Scope;
    },

    // ---- the organisation: members, invitations, its name (the "Roles" table of webapp.md)

    /** Where someone signed in can edit a published timetable, or null. Never an error: most who open a link aren't members. */
    editorPath(personId: string | undefined, orgId: string, timetableId: string): string | null {
      if (!personId) return null;
      const m = db.select({ role: memberships.role }).from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.personId, personId))).get();
      return m && ALLOWED[m.role].includes("edit") ? `/o/${orgId}/t/${timetableId}` : null;
    },

    getOrg(s: Scope) {
      const o = db.select({ id: orgs.id, name: orgs.name, createdAt: orgs.createdAt }).from(orgs).where(eq(orgs.id, s.orgId)).get()!;
      return { ...o, role: s.role };
    },

    listMembers(s: Scope) {
      const members = db
        .select({ personId: people.id, name: people.name, email: people.email, role: memberships.role, since: memberships.createdAt })
        .from(memberships)
        .innerJoin(people, eq(people.id, memberships.personId))
        .where(eq(memberships.orgId, s.orgId))
        .orderBy(asc(people.name))
        .all();
      // Who is invited is the owners' business.
      const invited = s.role === "owner" ? db.select({ id: invitations.id, email: invitations.email, role: invitations.role, createdAt: invitations.createdAt, expiresAt: invitations.expiresAt }).from(invitations).where(eq(invitations.orgId, s.orgId)).orderBy(asc(invitations.email)).all() : [];
      return { members, invited };
    },

    /** Invites an email with a role; a person who is already a member is refused, and inviting again renews the invitation. */
    invite(s: Scope, email: string, role: Role) {
      const clean = email.trim().toLowerCase();
      return db.transaction((tx) => {
        const member = tx.select().from(memberships).innerJoin(people, eq(people.id, memberships.personId)).where(and(eq(memberships.orgId, s.orgId), eq(people.email, clean))).get();
        if (member) throw new HttpError(409, "That person is already a member");
        tx.delete(invitations).where(and(eq(invitations.orgId, s.orgId), eq(invitations.email, clean))).run();
        const id = randomUUID();
        tx.insert(invitations).values({ id, orgId: s.orgId, email: clean, role, invitedBy: s.personId, expiresAt: new Date(Date.now() + INVITATION_DAYS * 86400e3) }).run();
        tx.insert(audit).values({ orgId: s.orgId, personId: s.personId, action: "invitation.create", target: id }).run();
        const org = tx.select({ name: orgs.name }).from(orgs).where(eq(orgs.id, s.orgId)).get()!;
        const by = tx.select({ name: people.name }).from(people).where(eq(people.id, s.personId)).get()!;
        return { id, orgName: org.name, byName: by.name };
      }, IMMEDIATE);
    },

    revokeInvitation(s: Scope, id: string) {
      const r = db.delete(invitations).where(and(eq(invitations.id, id), eq(invitations.orgId, s.orgId))).run();
      if (!r.changes) throw new HttpError(404, "No such invitation");
      log(s.orgId, s.personId, "invitation.revoke", id);
    },

    /** Changes a member's role. An organisation always keeps at least one owner. */
    setRole(s: Scope, personId: string, role: Role) {
      db.transaction((tx) => {
        const m = tx.select().from(memberships).where(and(eq(memberships.orgId, s.orgId), eq(memberships.personId, personId))).get();
        if (!m) throw new HttpError(404, "No such member");
        if (m.role === "owner" && role !== "owner") lastOwnerCheck(tx, s.orgId);
        tx.update(memberships).set({ role }).where(and(eq(memberships.orgId, s.orgId), eq(memberships.personId, personId))).run();
        tx.insert(audit).values({ orgId: s.orgId, personId: s.personId, action: `member.role.${role}`, target: personId }).run();
      }, IMMEDIATE);
    },

    /** Removes a member: an owner may remove anyone, and anyone may leave. The last owner can do neither. */
    removeMember(s: Scope, personId: string) {
      if (s.role !== "owner" && personId !== s.personId) throw new HttpError(403, "Your role in this organisation doesn't allow that");
      db.transaction((tx) => {
        const m = tx.select().from(memberships).where(and(eq(memberships.orgId, s.orgId), eq(memberships.personId, personId))).get();
        if (!m) throw new HttpError(404, "No such member");
        if (m.role === "owner") lastOwnerCheck(tx, s.orgId);
        tx.delete(memberships).where(and(eq(memberships.orgId, s.orgId), eq(memberships.personId, personId))).run();
        tx.insert(audit).values({ orgId: s.orgId, personId: s.personId, action: "member.remove", target: personId }).run();
      }, IMMEDIATE);
    },

    renameOrg(s: Scope, name: string) {
      db.update(orgs).set({ name }).where(eq(orgs.id, s.orgId)).run();
      log(s.orgId, s.personId, "org.rename", s.orgId);
    },

    // The logo is part of printing timetables, so whoever may edit them may set it.
    setLogo(s: Scope, logo: Buffer | null) {
      const version = logo ? randomBytes(6).toString("hex") : null;
      db.update(orgs).set({ logo, logoVersion: version }).where(eq(orgs.id, s.orgId)).run();
      log(s.orgId, s.personId, logo ? "org.logo" : "org.logo.remove", s.orgId);
      return version;
    },

    logoVersion(s: Scope) {
      return db.select({ v: orgs.logoVersion }).from(orgs).where(eq(orgs.id, s.orgId)).get()!.v;
    },

    getLogo(s: Scope) {
      const o = db.select({ logo: orgs.logo }).from(orgs).where(eq(orgs.id, s.orgId)).get();
      if (!o?.logo) throw new HttpError(404, "There is no logo");
      return o.logo;
    },

    /** Deletes the organisation and everything in it (the database's cascades: timetables, revisions, pupils, jobs and their
     * files, members, invitations). The audit log keeps ids only. */
    deleteOrg(s: Scope) {
      db.delete(orgs).where(eq(orgs.id, s.orgId)).run();
      log(null, s.personId, "org.delete", s.orgId);
    },

    // ---- platform administration: organisations and how much they use, never their timetables

    createOrg(adminPersonId: string, name: string) {
      const id = randomUUID();
      db.transaction((tx) => {
        tx.insert(orgs).values({ id, name }).run();
        tx.insert(memberships).values({ orgId: id, personId: adminPersonId, role: "owner" }).run();
        tx.insert(audit).values({ orgId: id, personId: adminPersonId, action: "org.create" }).run();
      }, IMMEDIATE);
      return id;
    },

    listOrgsForAdmin() {
      return db
        .select({
          id: orgs.id,
          name: orgs.name,
          createdAt: orgs.createdAt,
          suspendedAt: orgs.suspendedAt,
          members: sql<number>`(select count(*) from ${memberships} where ${memberships.orgId} = ${orgs.id})`,
          timetables: sql<number>`(select count(*) from ${timetables} where ${timetables.orgId} = ${orgs.id})`,
          jobs: sql<number>`(select count(*) from ${jobs} where ${jobs.orgId} = ${orgs.id})`,
        })
        .from(orgs)
        .orderBy(asc(orgs.name))
        .all();
    },

    suspendOrg(adminPersonId: string, orgId: string, suspended: boolean) {
      const r = db.update(orgs).set({ suspendedAt: suspended ? new Date() : null }).where(eq(orgs.id, orgId)).run();
      if (!r.changes) throw new HttpError(404, "No such organisation");
      log(orgId, adminPersonId, suspended ? "org.suspend" : "org.unsuspend", orgId);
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

    createTimetable(s: Scope, name: string, source: string, model: FetModel, how: object, kept: { print?: PrintSettings | null; calendar?: Calendar | null } = {}) {
      const id = randomUUID();
      db.transaction((tx) => {
        tx.insert(timetables).values({ id, orgId: s.orgId, name, headRevision: 1, source, summary: summarize(model), createdBy: s.personId, print: kept.print ?? null, calendar: kept.calendar ?? null }).run();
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
        .select({ number: revisions.number, createdAt: revisions.createdAt, model: revisions.model, pupils: revisions.pupils, authorId: revisions.authorId })
        .from(revisions)
        .where(and(eq(revisions.timetableId, t.id), eq(revisions.number, n)))
        .get();
      if (!r) throw new HttpError(404, "No such revision");
      return { timetable: t, number: r.number, createdAt: r.createdAt, model: r.model as FetModel, pupils: (r.pupils ?? {}) as PupilsData };
    },

    /**
     * A new revision from the newest one: `make` gets the newest model and gives the next, or throws to refuse. In one transaction, so
     * edits made at the same time are put in order and each applies to the one before.
     */
    addRevision(s: Scope, id: string, make: (model: FetModel, number: number, pupils: PupilsData) => { model: FetModel; edit: object; pupils?: PupilsData }) {
      return db.transaction((tx) => {
        const t = tx.select().from(timetables).where(and(eq(timetables.id, id), eq(timetables.orgId, s.orgId))).get();
        if (!t) throw new HttpError(404, "No such timetable");
        const head = tx.select({ model: revisions.model, pupils: revisions.pupils }).from(revisions).where(and(eq(revisions.timetableId, id), eq(revisions.number, t.headRevision))).get();
        const before = (head!.pupils ?? {}) as PupilsData;
        const next = make(head!.model as FetModel, t.headRevision, structuredClone(before));
        // An edit that doesn't set the pupils carries them over, following a renamed year or class and dropping what is gone.
        const e = next.edit as { op?: string; what?: string; name?: string; newName?: string };
        const rename = e.op === "rename" && e.what === "students" ? { from: e.name!, to: e.newName! } : undefined;
        const pupils = next.pupils ?? followEdit(before, next.model, rename);
        const number = t.headRevision + 1;
        tx.insert(revisions).values({ timetableId: id, number, authorId: s.personId, model: next.model, edit: next.edit, pupils: Object.keys(pupils).length ? pupils : null }).run();
        tx.update(timetables).set({ headRevision: number, summary: summarize(next.model), updatedAt: new Date() }).where(eq(timetables.id, id)).run();
        return number;
      }, IMMEDIATE);
    },

    // ---- pupils: names here, ids and classes in each revision (src/pupils/derive.ts)

    listPupils(s: Scope, timetableId: string) {
      const t = this.getTimetable(s, timetableId);
      return db.select({ id: pupils.id, name: pupils.name, code: pupils.code }).from(pupils).where(and(eq(pupils.timetableId, t.id), eq(pupils.orgId, s.orgId))).all();
    },

    /** Sets one year's pupils as a new revision. Pupils without an id are new; their names are stored, and ids given to them. A
     * pupil left out of the list stays in the database until removed with removePupil, as older revisions still name them. */
    setYearPupils(s: Scope, timetableId: string, year: string, list: { id?: string; name: string; code: string; classes: string[] }[]) {
      const t = this.getTimetable(s, timetableId);
      // In addRevision's transaction, so that the names and the revision are saved together or not at all.
      return this.addRevision(s, t.id, (model, _n, data) => {
        const known = new Set(db.select({ id: pupils.id }).from(pupils).where(and(eq(pupils.timetableId, t.id), eq(pupils.orgId, s.orgId))).all().map((p) => p.id));
        const withIds = list.map((p) => {
          if (p.id && !known.has(p.id)) throw new HttpError(422, "A pupil in the list is not one of this timetable's");
          const id = p.id ?? randomUUID();
          if (p.id) db.update(pupils).set({ name: p.name, code: p.code }).where(eq(pupils.id, id)).run();
          else db.insert(pupils).values({ id, orgId: s.orgId, timetableId: t.id, name: p.name, code: p.code }).run();
          return { id, classes: p.classes };
        });
        const m = structuredClone(model);
        try {
          setYearPupilsIn(m, data, year, withIds);
        } catch (e) {
          if (e instanceof PupilsRefused) throw new HttpError(422, e.message);
          throw e;
        }
        const back = readFet(writeFet(m));
        if (!back.ok) throw new HttpError(422, back.error);
        return { model: back.model, edit: { op: "pupils", year, pupils: withIds.length }, pupils: followEdit(data, back.model) };
      });
    },

    /** Removes a pupil's name for good. Their id may stay in older revisions, with no name. Refused while the newest revision
     * still has them in a class. */
    removePupil(s: Scope, timetableId: string, pupilId: string) {
      const head = this.getRevision(s, timetableId);
      for (const yp of Object.values(head.pupils)) if (yp.pupils.some((p) => p.id === pupilId)) throw new HttpError(409, "Take the pupil out of their year first");
      db.delete(pupils).where(and(eq(pupils.id, pupilId), eq(pupils.orgId, s.orgId), eq(pupils.timetableId, head.timetable.id))).run();
      log(s.orgId, s.personId, "pupil.remove", pupilId);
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

    setPrint(s: Scope, id: string, print: PrintSettings) {
      this.getTimetable(s, id);
      db.update(timetables).set({ print }).where(and(eq(timetables.id, id), eq(timetables.orgId, s.orgId))).run();
      log(s.orgId, s.personId, "timetable.print", id);
    },

    deleteTimetable(s: Scope, id: string) {
      this.getTimetable(s, id);
      db.delete(timetables).where(and(eq(timetables.id, id), eq(timetables.orgId, s.orgId))).run();
      log(s.orgId, s.personId, "timetable.delete", id);
    },

    // ---- dates (src/calendar/calendar.ts)

    /** Sets the terms, holidays, weekdays and lesson times, or takes them away with null. `version` is the one the change was made
     * from: refused if someone else has changed them since. */
    setCalendar(s: Scope, id: string, version: number, calendar: Calendar | null) {
      return db.transaction((tx) => {
        const head = this.getRevision(s, id);
        if (head.timetable.calendarVersion !== version) throw new HttpError(409, "Someone else changed the dates while you had them open. Choose Undo changes to see theirs, then make yours again.");
        const problem = calendar && calendarProblem(calendar, head.model);
        if (problem) throw new HttpError(422, problem);
        tx.update(timetables).set({ calendar, calendarVersion: version + 1 }).where(and(eq(timetables.id, id), eq(timetables.orgId, s.orgId))).run();
        tx.insert(audit).values({ orgId: s.orgId, personId: s.personId, action: calendar ? "calendar.set" : "calendar.remove", target: id }).run();
        return version + 1;
      }, IMMEDIATE);
    },

    // ---- generation jobs

    /** Queues a generation of the timetable's latest revision. Refused while this timetable already has one waiting or running,
     * or while the organisation has `maxActive` of them. */
    startJob(s: Scope, timetableId: string, settings: { timeLimitSeconds: number; fileName?: string; engine?: EngineId; series?: Series; output?: OutputSettings }, seeds: number[], maxActive = Infinity) {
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
        .select({
          id: jobs.id,
          revision: jobs.revision,
          state: jobs.state,
          outcome: jobs.outcome,
          progress: jobs.progress,
          settings: jobs.settings,
          // FET's total of soft conflicts, for the list of a series (src/engine/series.ts), without reading back the whole result.
          softTotal: sql<string | null>`json_extract(${jobs.result}, '$.softConflicts.total')`,
          softBroken: sql<number | null>`json_extract(${jobs.result}, '$.softConflicts.broken')`,
          createdAt: jobs.createdAt,
          startedAt: jobs.startedAt,
          finishedAt: jobs.finishedAt,
        })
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

    /** The data a generation's timetable was made from: its revision, with the teachers the app chose (src/engine/choosing.ts). */
    getJobModel(s: Scope, jobId: string) {
      const j = this.getJob(s, jobId);
      const r = this.getRevision(s, j.timetableId, j.revision);
      return { ...r, model: withChosen(r.model, j.result) };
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
      return { ...f, data: unpack(f.data) };
    },

    /** Every file of a generation, with its bytes, for one download. */
    jobFilesWithData(s: Scope, jobId: string) {
      const j = this.getJob(s, jobId);
      const files = db.select({ path: jobFiles.path, data: jobFiles.data }).from(jobFiles).where(eq(jobFiles.jobId, jobId)).orderBy(asc(jobFiles.path)).all();
      return { job: j, files: files.map((f) => ({ path: f.path, data: unpack(f.data) })) };
    },

    // ---- following a timetable live (docs/design/webapp.md, "Editing together")

    /** What the app follows while a timetable is open: its newest revision, who made it, and its generations' states. */
    liveState(s: Scope, timetableId: string) {
      const t = this.getTimetable(s, timetableId);
      const head = db
        .select({ number: revisions.number, edit: revisions.edit, authorId: revisions.authorId, author: people.name })
        .from(revisions)
        .leftJoin(people, eq(people.id, revisions.authorId))
        .where(and(eq(revisions.timetableId, t.id), eq(revisions.number, t.headRevision)))
        .get()!;
      const js = db.select({ id: jobs.id, state: jobs.state, outcome: jobs.outcome, progress: jobs.progress }).from(jobs).where(and(eq(jobs.timetableId, t.id), eq(jobs.orgId, s.orgId))).orderBy(desc(jobs.createdAt)).limit(20).all();
      return { head, jobs: js, publishedLink: t.publishedLink, calendarVersion: t.calendarVersion };
    },

    // ---- publishing: one generation of a timetable shown to anyone with its link

    publish(s: Scope, timetableId: string, jobId: string) {
      const t = this.getTimetable(s, timetableId);
      const j = this.getJob(s, jobId);
      const placements = (j.result as { placements?: unknown[] } | null)?.placements ?? [];
      if (j.timetableId !== t.id) throw new HttpError(404, "No such job");
      if (!placements.length) throw new HttpError(422, "That generation has no timetable to publish");
      const link = randomBytes(18).toString("base64url");
      db.update(timetables).set({ publishedJobId: j.id, publishedLink: link, publishedAt: new Date(), feedKey: t.feedKey ?? randomBytes(18).toString("base64url") }).where(eq(timetables.id, t.id)).run();
      log(s.orgId, s.personId, "timetable.publish", t.id);
      return link;
    },

    unpublish(s: Scope, timetableId: string) {
      const t = this.getTimetable(s, timetableId);
      db.update(timetables).set({ publishedJobId: null, publishedLink: null, publishedAt: null, feedKey: null }).where(eq(timetables.id, t.id)).run();
      log(s.orgId, s.personId, "timetable.unpublish", t.id);
    },

    /** A published timetable, by its link or its feeds' key alone: no sign-in. Only what /p/LINK shows leaves here; a suspended organisation's
     * links show nothing. */
    getPublished(by: { link: string } | { feedKey: string }) {
      const t = db.select().from(timetables).where("link" in by ? eq(timetables.publishedLink, by.link) : eq(timetables.feedKey, by.feedKey)).get();
      if (!t || !t.publishedJobId) throw new HttpError(404, "This link doesn't show a timetable, or no longer does");
      const o = db.select({ name: orgs.name, suspendedAt: orgs.suspendedAt, logoVersion: orgs.logoVersion }).from(orgs).where(eq(orgs.id, t.orgId)).get();
      const j = db.select({ revision: jobs.revision, result: jobs.result, finishedAt: jobs.finishedAt }).from(jobs).where(and(eq(jobs.id, t.publishedJobId), eq(jobs.orgId, t.orgId))).get();
      if (!o || o.suspendedAt || !j) throw new HttpError(404, "This link doesn't show a timetable, or no longer does");
      const r = db.select({ model: revisions.model }).from(revisions).where(and(eq(revisions.timetableId, t.id), eq(revisions.number, j.revision))).get()!;
      return { id: t.id, orgId: t.orgId, feedKey: t.feedKey, org: o.name, name: t.name, publishedAt: t.publishedAt!, calendar: t.calendar, print: t.print, logo: t.print?.logo === false ? null : o.logoVersion, madeAt: j.finishedAt, model: withChosen(r.model as FetModel, j.result), placements: (j.result as { placements: unknown[] }).placements };
    },

    /** The logo a published timetable prints with, if it does. */
    getPublishedLogo(link: string) {
      const row = db.select({ logo: orgs.logo, print: timetables.print, suspendedAt: orgs.suspendedAt }).from(timetables).innerJoin(orgs, eq(orgs.id, timetables.orgId)).where(eq(timetables.publishedLink, link)).get();
      if (!row?.logo || row.suspendedAt || row.print?.logo === false) throw new HttpError(404, "There is no logo");
      return row.logo;
    },

    countJobsAhead(createdAt: Date) {
      return db.select({ n: sql<number>`count(*)` }).from(jobs).where(and(eq(jobs.state, "queued"), sql`${jobs.createdAt} < ${createdAt.getTime()}`)).get()?.n ?? 0;
    },
  };
}

function withChosen(m: FetModel, result: unknown): FetModel {
  const teachers = (result as { teachers?: { id: number; teacher: string | null }[] } | null)?.teachers;
  return teachers ? give(m, teachers) : m;
}

export type Data = ReturnType<typeof makeData>;

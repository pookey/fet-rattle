// The app's calls to its API. Types are shared with the server where they describe the same data.
import type { Calendar } from "../../src/calendar/calendar";
import type { EngineId } from "../../src/engine/engines";
import type { Series } from "../../src/engine/series";
import type { OutputSettings } from "../../src/engine/fetoutput";
import type { Activity, FetModel, Summary } from "../../src/translator/model";
import type { PrintSettings } from "../../src/print/settings";
import type { Finding, Placement, SoftConflicts } from "../../src/translator/results";

export type { Activity, FetModel, Finding, Placement, Summary };

export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown, raw?: BodyInit, rawType?: string): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (raw !== undefined) {
    payload = raw;
    headers["Content-Type"] = rawType ?? "application/octet-stream";
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch("/api/v1" + url, { method, headers, body: payload, credentials: "same-origin" });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, json?.error ?? res.statusText, json);
  return json as T;
}

export const api = {
  get: <T>(url: string) => call<T>("GET", url),
  post: <T>(url: string, body?: unknown) => call<T>("POST", url, body ?? {}),
  patch: <T>(url: string, body: unknown) => call<T>("PATCH", url, body),
  put: <T>(url: string, body: unknown) => call<T>("PUT", url, body),
  del: <T>(url: string, body?: unknown) => call<T>("DELETE", url, body),
  upload: <T>(url: string, file: Blob) => call<T>("POST", url, undefined, file),
  putFile: <T>(url: string, file: Blob) => call<T>("PUT", url, undefined, file),
};

export type Role = "owner" | "editor" | "viewer";

export interface Me {
  person: { id: string; email: string; name: string };
  orgs: { id: string; name: string; role: Role }[];
  /** A platform administrator: may make and suspend organisations, but sees only what their own memberships show. */
  admin: boolean;
}

export interface AppConfig {
  devSignIn: boolean;
  emailSignIn: boolean;
  providers: { id: string; name: string }[];
  sourceUrl: string;
  maxTimeLimitSeconds: number;
  /** The most timetables one series may have, and how many of its best keep all of FET's files (src/server/config.ts). */
  maxSeries?: number;
  seriesKeepFiles?: number;
  /** The engines this installation offers (src/engine/available.ts). */
  engines?: EngineId[];
}


export interface TimetableListItem {
  id: string;
  name: string;
  headRevision: number;
  source: string;
  /** Null for timetables imported before the list showed counts. */
  summary: Summary | null;
  createdAt: string;
  updatedAt: string;
}

export interface TimetableInfo extends TimetableListItem {
  summary: Summary;
  role: "owner" | "editor" | "viewer";
  /** Shown to anyone with /p/LINK; null when not published. */
  publishedLink: string | null;
  publishedJobId: string | null;
  publishedAt: string | null;
  /** How its pages print; null until someone saved that. */
  print: PrintSettings | null;
  /** The version of the organisation's logo; null for none. */
  logo: string | null;
  /** Terms, holidays, weekdays and lesson times; null until they are set (src/calendar/calendar.ts). */
  calendar: Calendar | null;
  calendarVersion: number;
  /** Lessons with a list of possible teachers, one of whom the app chooses, and how many have no teacher yet. */
  choices: { total: number; without: number };
}

export interface Message {
  title: string;
  text: string;
}

export interface ExampleFile {
  path: string;
  group: string;
  name: string;
  size: number;
}

export type JobState = "queued" | "running" | "finished" | "failed" | "stopped";

export interface JobResult {
  outcome: string;
  folder?: string;
  placements: Placement[];
  softConflicts: SoftConflicts | null;
  seedsBefore: number[] | null;
  seedsAfter: number[] | null;
  /** FET's logs/difficult_activities.txt, after "Impossible" or a time-out. */
  difficult?: { suspect: number | null; chain: number[] } | null;
  errors?: string[];
  warnings?: string[];
  /** What the check beside FET found; none if FET made a timetable or refused the data. */
  finding?: Finding;
  /** The teachers the app chose for this timetable, and after how many goes (src/engine/choosing.ts). */
  teachers?: { id: number; teacher: string | null }[];
  goes?: number;
  /** Only the files the app needs were kept of FET's files (src/worker/main.ts, trimSeries), with why if it was the disk. */
  trimmed?: boolean;
  trimmedForSpace?: string;
}

export interface Job {
  id: string;
  revision: number;
  state: JobState;
  outcome: string | null;
  progress: { placed: number; total: number; at: number; proved?: boolean; finding?: Finding; go?: { number: number; of: number } } | null;
  /** restarts: how many times it started over after its worker stopped (src/worker/main.ts, requeue). */
  /** series: which of several timetables generated one after another this is (src/engine/series.ts). */
  settings: { timeLimitSeconds: number; engine?: EngineId; restarts?: number; series?: Series; output?: OutputSettings; chooseTeachers?: boolean };
  /** FET's total of soft conflicts; in the list of jobs only. */
  softTotal?: string | null;
  softBroken?: number | null;
  seeds?: number[];
  log?: string;
  error?: string | null;
  result?: JobResult | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  queuePosition?: number | null;
}

export interface FieldInfo {
  name: string;
  kind: string;
  tag: string;
  default?: number | boolean;
  min?: number | string | null;
  max?: number | string | null;
  optional?: boolean;
}

export interface ConstraintTypeInfo {
  name: string;
  label: string;
  longLabel: string;
  category: string;
  space: boolean;
  modes: string[];
  anyWeight: boolean;
  fields: FieldInfo[];
  /** What FET's dialog to add one starts with: a number, a truth, or a limit such as "hours"; by field, in the other modes and in
   * mornings and afternoons. */
  starts: Record<string, { other: number | string | boolean | null; halves: number | string | boolean | null }>;
}

export interface Revision {
  number: number;
  createdAt: string;
  author: string | null;
  edit: { op: string; [k: string]: unknown };
}

export interface SectionDiff {
  section: string;
  added: string[];
  removed: string[];
  changed: string[];
}

/** A year's pupils as one revision has them (src/pupils/derive.ts), with names from the database; null for a removed pupil. */
export interface PupilRow {
  id: string;
  name: string | null;
  code: string;
  classes: string[];
  subgroup: string;
}

export interface PupilsResponse {
  revision: number;
  years: { year: string; subgroups: string[]; pupils: PupilRow[] }[];
}

export interface Members {
  members: { personId: string; name: string; email: string; role: Role; since: string }[];
  /** Shown to owners only. */
  invited: { id: string; email: string; role: Role; createdAt: string; expiresAt: string }[];
}

export interface AdminOrg {
  id: string;
  name: string;
  createdAt: string;
  suspendedAt: string | null;
  members: number;
  timetables: number;
  jobs: number;
}

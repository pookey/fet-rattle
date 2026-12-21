// The app's calls to its API. Types are shared with the server where they describe the same data.
import type { FetModel } from "../../src/translator/model";
import type { Placement, SoftConflicts } from "../../src/translator/results";

export type { FetModel, Placement };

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
  del: <T>(url: string) => call<T>("DELETE", url),
  upload: <T>(url: string, file: Blob) => call<T>("POST", url, undefined, file),
};

export interface Me {
  person: { id: string; email: string; name: string };
  orgs: { id: string; name: string; role: "owner" | "editor" | "viewer" }[];
}

export interface AppConfig {
  devSignIn: boolean;
  sourceUrl: string;
  maxTimeLimitSeconds: number;
}

export interface Summary {
  mode: string;
  days: number;
  hours: number;
  subjects: number;
  teachers: number;
  studentsSets: number;
  years: number;
  activities: number;
  rooms: number;
  buildings: number;
  timeConstraints: number;
  spaceConstraints: number;
}

export interface TimetableListItem {
  id: string;
  name: string;
  headRevision: number;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface TimetableInfo extends TimetableListItem {
  summary: Summary;
  role: "owner" | "editor" | "viewer";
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
}

export interface Job {
  id: string;
  revision: number;
  state: JobState;
  outcome: string | null;
  progress: { placed: number; total: number; at: number } | null;
  settings: { timeLimitSeconds: number };
  seeds?: number[];
  log?: string;
  error?: string | null;
  result?: JobResult | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  queuePosition?: number | null;
}

export interface ConstraintTypeInfo {
  name: string;
  label: string;
  longLabel: string;
  category: string;
  space: boolean;
}

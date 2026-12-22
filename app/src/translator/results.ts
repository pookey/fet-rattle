// FET's result files back into the app: the place of each activity (`*_activities.xml`), and the seeds and soft conflicts.
// Written by TimetableExport::writeTimetableDataFile and friends (src/interface/timetableexport.cpp).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel } from "./model.js";
import { toInt } from "./numbers.js";
import { parseXml, type XmlElement } from "./xml.js";

export interface Placement {
  activityId: number;
  /** Indexes into the model's days and hours, or null if the activity has no place (a timetable that is not complete). */
  day: number | null;
  hour: number | null;
  /** The room's name, or "" for none. */
  room: string;
  /** The real rooms of a virtual room, if any. */
  realRooms: string[];
}

/** What the check for impossible timetables found (src/engine/possible.ts). */
export interface Finding {
  outcome: "impossible" | "unknown" | "unsupported" | "failed";
  /** For impossible: the rules that clash, in words, and the activities they clash for. */
  rules?: { part: "time" | "space"; index: number; type: string; text: string }[];
  activities?: number[];
  /** Every rule and activity listed is needed for the clash. */
  smallest?: boolean;
  /** For unsupported and failed. */
  why?: string;
}

function textOf(e: XmlElement): string {
  return e.items.filter((x): x is string => typeof x === "string").join("");
}

/** Reads `<name>_activities.xml`. Names are turned into indexes with the model the timetable was made from. */
export function readActivitiesXml(text: string, model: Pick<FetModel, "days" | "hours">): Placement[] {
  const root = parseXml(text.startsWith("\ufeff") ? text.slice(1) : text);
  if (root.name !== "Activities_Timetable") throw new Error("Not a FET activities timetable file");
  const out: Placement[] = [];
  for (const a of root.items) {
    if (typeof a === "string" || a.name !== "Activity") continue;
    const p: Placement = { activityId: -1, day: null, hour: null, room: "", realRooms: [] };
    for (const f of a.items) {
      if (typeof f === "string") continue;
      const t = textOf(f);
      if (f.name === "Id") p.activityId = toInt(t);
      else if (f.name === "Day") p.day = t === "" ? null : indexOrThrow(model.days, t, "day");
      else if (f.name === "Hour") p.hour = t === "" ? null : indexOrThrow(model.hours, t, "hour");
      else if (f.name === "Room") p.room = t;
      else if (f.name === "Real_Room") p.realRooms.push(t);
    }
    out.push(p);
  }
  return out;
}

function indexOrThrow(names: { name: string }[], t: string, what: string): number {
  const i = names.findIndex((n) => n.name === t);
  if (i < 0) throw new Error(`The result names a ${what} that the timetable doesn't have: ${t}`);
  return i;
}

/** The six seed components FET prints in `*_random_seed_before.txt` and `*_random_seed_after.txt`. */
export function readSeeds(text: string): number[] | null {
  const m = /s10=(\d+), s11=(\d+), s12=(\d+),\s*s20=(\d+), s21=(\d+), s22=(\d+)/.exec(text);
  return m ? m.slice(1).map(Number) : null;
}

export interface SoftConflicts {
  broken: number;
  total: string;
  list: string[];
}

/** `*_soft_conflicts.txt`: the counts and the list, in FET's order. */
export function readSoftConflicts(text: string): SoftConflicts | null {
  const broken = /Number of broken soft constraints: (\d+)/.exec(text);
  const total = /Total soft conflicts: ([0-9.]+)/.exec(text);
  if (!broken || !total) return null;
  const start = text.indexOf("Soft conflicts list (in descending order):");
  const end = text.lastIndexOf("End of file.");
  const list =
    start < 0
      ? []
      : text
          .slice(start, end < 0 ? undefined : end)
          .split("\n")
          .slice(1)
          .map((l) => l.trim())
          .filter((l) => l !== "");
  return { broken: Number(broken[1]), total: total[1], list };
}

/** What FET says about the activities it could not place, in `logs/difficult_activities.txt` (src/cl/fetcl.cpp, after
 * "Impossible" or "Time exceeded"). `suspect` is the activity after the most it placed in the initial order, which FET names
 * on a time-out as the one that "might cause problems"; `chain` the placed activities that led to the inconsistency, in order,
 * the last ones most likely the difficult ones. */
export interface Difficult {
  suspect: number | null;
  chain: number[];
}

export function readDifficult(text: string): Difficult {
  const t = text.replace(/^\uFEFF/, "");
  const sep = t.indexOf("----------");
  const head = sep >= 0 ? t.slice(0, sep) : "";
  const body = sep >= 0 ? t.slice(sep) : t;
  const s = /(?:^|\n)Id: (\d+) \(/.exec(head);
  const chain: number[] = [];
  for (const m of body.matchAll(/(?:^|\n)No: \d+, Id: (\d+) \(/g)) chain.push(Number(m[1]));
  return { suspect: s ? Number(s[1]) : null, chain };
}

/** The messages of `logs/errors.txt` or `logs/warnings.txt`: each dialog FET would have shown, written as "Title:", "Message:"
 * (one or more lines), then its buttons (src/cl/messageboxescl.cpp). */
export function readFetMessages(text: string): string[] {
  const out: string[] = [];
  const lines = text.replace(/^\uFEFF/, "").split("\n");
  let cur: string[] | null = null;
  for (const l of lines) {
    if (l.startsWith("Message: ")) {
      cur = [l.slice(9)];
    } else if (cur && (/^Button \d+ text:/.test(l) || l.startsWith("Default button:") || l.startsWith("Title: ") || l.startsWith("Pressing "))) {
      out.push(cur.join("\n").trim());
      cur = null;
    } else if (cur) cur.push(l);
  }
  if (cur) out.push(cur.join("\n").trim());
  return out.filter((m) => m !== "");
}

// FET's result files back into the app: the place of each activity (`*_activities.xml`), and the seeds and soft conflicts.
// Written by TimetableExport::writeTimetableDataFile and friends (src/interface/timetableexport.cpp).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel } from "./model.js";
import { toInt } from "./numbers.js";
import { before, captures, COMMA, DIFFICULT_ID, DIFFICULT_NO, END_OF_FILE, MSG_BUTTONS, MSG_DEFAULT, MSG_MESSAGE, MSG_PRESSING, MSG_TITLE, pattern, SOFT_BROKEN, SOFT_LIST, SOFT_TOTAL, variants } from "../engine/fetlang.js";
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

/** `*_soft_conflicts.txt`: the counts and the list, in FET's order (TimetableExport::writeConflictsTxt), in English or in the
 * language FET wrote it in (fetlang.ts). */
export function readSoftConflicts(text: string, lang?: string): SoftConflicts | null {
  const broken = new RegExp(pattern(SOFT_BROKEN, lang, ["(\\d+)"])).exec(text);
  const total = new RegExp(pattern(SOFT_TOTAL, lang, ["([0-9.]+)"])).exec(text);
  if (!broken || !total) return null;
  const head = new RegExp(pattern(SOFT_LIST, lang)).exec(text);
  const start = head ? head.index : -1;
  const end = Math.max(...variants(END_OF_FILE, lang).map((v) => text.lastIndexOf(v)));
  const list =
    start < 0
      ? []
      : text
          .slice(start, end < 0 ? undefined : end)
          .split("\n")
          .slice(1)
          .map((l) => l.trim())
          .filter((l) => l !== "");
  return { broken: Number(captures(broken, 1)[0]), total: captures(total, 1)[0], list };
}

/** What FET says about the activities it could not place, in `logs/difficult_activities.txt` (src/cl/fetcl.cpp, after
 * "Impossible" or "Time exceeded"). `suspect` is the activity after the most it placed in the initial order, which FET names
 * on a time-out as the one that "might cause problems"; `chain` the placed activities that led to the inconsistency, in order,
 * the last ones most likely the difficult ones. */
export interface Difficult {
  suspect: number | null;
  chain: number[];
}

export function readDifficult(text: string, lang?: string): Difficult {
  const t = text.replace(/^\uFEFF/, "");
  const sep = t.indexOf("----------");
  const head = sep >= 0 ? t.slice(0, sep) : "";
  const body = sep >= 0 ? t.slice(sep) : t;
  // "Id: %1 (%2)" up to the id, and "No: %1, Id: %1 (%2)" with FET's comma (translatedCommaSpace).
  const id = `${before(DIFFICULT_ID, lang)}(\\d+)`;
  const s = new RegExp(`(?:^|\\n)${id}`).exec(head);
  const chain: number[] = [];
  const no = pattern(DIFFICULT_NO, lang, ["\\d+"]);
  for (const m of body.matchAll(new RegExp(`(?:^|\\n)${no}${pattern(COMMA, lang)} ${id}`, "g"))) chain.push(Number(captures(m, 1)[0]));
  return { suspect: s ? Number(captures(s, 1)[0]) : null, chain };
}

/** The messages of `logs/errors.txt` or `logs/warnings.txt`: each dialog FET would have shown, written as "Title:", "Message:"
 * (one or more lines), then its buttons (src/cl/messageboxescl.cpp). */
export function readFetMessages(text: string, lang?: string): string[] {
  const out: string[] = [];
  const lines = text.replace(/^\uFEFF/, "").split("\n");
  const message = new RegExp(`^${before(MSG_MESSAGE, lang)}`);
  const ends = new RegExp(`^(?:${[...MSG_BUTTONS, MSG_DEFAULT, MSG_TITLE, MSG_PRESSING].map((x) => before(x, lang)).join("|")})`);
  let cur: string[] | null = null;
  for (const l of lines) {
    const m = message.exec(l);
    if (m) {
      cur = [l.slice(m[0].length)];
    } else if (cur && ends.test(l)) {
      out.push(cur.join("\n").trim());
      cur = null;
    } else if (cur) cur.push(l);
  }
  if (cur) out.push(cur.join("\n").trim());
  return out.filter((m) => m !== "");
}

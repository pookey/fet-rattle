// A teacher's, students set's or room's lessons as an iCalendar feed (RFC 5545), which Google Calendar, Outlook and Apple's
// Calendar subscribe to and fetch again by themselves. Every lesson of every school week is an event of its own, at the moment it
// starts: a rule such as "every second Tuesday" can't say which weeks are A and B around the holidays.
// It says no more than the published link does. Used by the server (feed) and in the browser (feedPath).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Placement } from "../translator/results.js";
import { lessonsOf, type PrintModel, type WeekView } from "../print/week.js";
import { addDays, fitCalendar, schoolWeeks, timesOf, type Calendar, type DatedModel } from "./calendar.js";

export type FeedModel = PrintModel & DatedModel;

export function isTimeZone(zone: string): boolean {
  // Only names, such as "Europe/London": an offset such as "+01:00" would be wrong for half the year.
  if (!/^[A-Za-z]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export type FeedNeed = "terms" | "weekdays" | "timeZone";

/** What a timetable still needs before anyone can subscribe to its lessons; the first two are needed for any dates at all. Without
 * a time zone nobody else's calendar could tell when 08:30 is. `c` must fit the timetable (fitCalendar). Empty when it is ready;
 * null in block planning, which has no dates. */
export function feedNeeds(c: Calendar | null | undefined, mode?: DatedModel["mode"]): FeedNeed[] | null {
  if (mode === "Block_Planning") return null;
  const has = { terms: !!c?.terms.length, weekdays: !!c?.days.some((d) => d.weekday !== null), timeZone: !!c?.timeZone };
  return (["terms", "weekdays", "timeZone"] as const).filter((x) => !has[x]);
}

export const feedReady = (c: Calendar | null | undefined): c is Calendar & { timeZone: string } => feedNeeds(c)?.length === 0;

/** "its terms, weekdays for its days, and the school's time zone" */
export function needsText(needs: FeedNeed[]): string {
  const words = needs.map((n) => ({ terms: "its terms", weekdays: "weekdays for its days", timeZone: "the school's time zone" })[n]);
  return words.length < 3 ? words.join(" and ") : `${words.slice(0, -1).join(", ")}, and ${words.at(-1)}`;
}

// ---- addresses: the name is in base64url, since a name can hold anything, such as a slash

const VIEWS: WeekView[] = ["teachers", "students", "rooms"];

export function feedPath(key: string, view: WeekView, of: string): string {
  const bytes = String.fromCharCode(...new TextEncoder().encode(of));
  return `/api/v1/feed/${key}/${view}-${btoa(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}.ics`;
}

/** What the last part of an address names, or null. */
export function readFeedName(file: string): { view: WeekView; of: string } | null {
  const [, view, code] = /^([a-z]+)-([A-Za-z0-9_-]+)\.ics$/.exec(file) ?? [];
  if (!VIEWS.includes(view as WeekView)) return null;
  try {
    const bytes = Uint8Array.from(atob(code.replaceAll("-", "+").replaceAll("_", "/")), (x) => x.charCodeAt(0));
    return { view: view as WeekView, of: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return null;
  }
}

// ---- times

/** Turns a date and time where the school is into the moment it happens. */
export function clockIn(zone: string): (date: string, time: string) => Date {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  const offset = (ms: number) => {
    const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  };
  const known = new Map<string, Date>();
  return (date, time) => {
    const key = `${date}T${time}`;
    let at = known.get(key);
    if (!at) {
      const local = Date.parse(`${key}:00Z`);
      const first = offset(local);
      const second = offset(local - first);
      // A time that the clocks skip counts from before they change, as RFC 5545 has it (3.3.5).
      at = new Date(local - (offset(local - second) === second ? second : Math.min(first, second)));
      known.set(key, at);
    }
    return at;
  };
}

// ---- the file

const text = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/[\\;,]/g, "\\$&").replaceAll("\n", "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, "");

/** Lines end in CRLF and hold at most 75 bytes; a longer one carries on after a space, never within a character. */
function fold(line: string): string {
  let out = "";
  let room = 75;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (n > room) {
      out += "\r\n ";
      room = 74;
    }
    out += ch;
    room -= n;
  }
  return out + "\r\n";
}

export interface FeedSource {
  /** The same for one timetable always, so that a lesson that moves replaces itself in people's calendars. */
  id: string;
  school: string;
  timetable: string;
  model: FeedModel;
  placements: Placement[];
  calendar: Calendar | null;
  /** Show FET's long names, where there are any. */
  long: boolean;
}

/** The feed. A name that the timetable no longer has gives an empty calendar, so that old lessons go from people's calendars. */
export function feed(s: FeedSource, view: WeekView, of: string, now = new Date()): string {
  const m = s.model;
  const called = (list: { name: string; longName?: string }[] | undefined) => {
    const names = new Map(s.long ? (list ?? []).map((x) => [x.name, x.longName]) : []);
    return (n: string) => names.get(n) || n;
  };
  const [subject, teacher, students, room] = [called(m.subjects), called(m.teachers), called(m.studentsSets), called(m.rooms)];
  const who = { teachers: teacher, students, rooms: room }[view](of);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Timetabler//Derived from FET//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${text(`${who} (${s.school})`)}`,
    `X-WR-CALDESC:${text(`Lessons of ${who} from ${s.timetable}`)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT4H",
    "X-PUBLISHED-TTL:PT4H",
  ];
  const calendar = s.calendar && fitCalendar(s.calendar, m).calendar;
  if (feedReady(calendar)) {
    const at = clockIn(calendar.timeZone);
    lines.push(`X-WR-TIMEZONE:${calendar.timeZone}`);
    const byDay = new Map<number, ReturnType<typeof lessonsOf>>();
    for (const l of lessonsOf(m, s.placements, view, of)) if (l.day !== null) byDay.set(l.day, [...(byDay.get(l.day) ?? []), l]);
    for (const w of schoolWeeks(calendar, m)) {
      for (const d of w.days) {
        if (d.closed !== null) continue;
        for (const { activity: a, hour, room: where } of byDay.get(d.day) ?? []) {
          const span = Math.max(1, Math.min(a.duration, m.hours.length - hour!));
          const times = timesOf(calendar, d.bell, hour!, span);
          const classes = a.students.map(students).join(", ");
          const title = [subject(a.subject), view === "students" ? "" : classes].filter(Boolean).join(", ");
          const about = [a.teachers.length ? `Teachers: ${a.teachers.map(teacher).join(", ")}` : "", classes ? `Students: ${classes}` : ""].filter(Boolean).join("\n");
          lines.push("BEGIN:VEVENT", `UID:${a.id}-${w.start}@${s.id}`, `DTSTAMP:${stamp(now)}`);
          if (times) lines.push(`DTSTART:${stamp(at(d.date, times.start))}`, `DTEND:${stamp(at(d.date, times.end))}`, `SUMMARY:${text(title)}`);
          // An hour without times still has its lesson, on the day, with the hour's name.
          else lines.push(`DTSTART;VALUE=DATE:${d.date.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${addDays(d.date, 1).replaceAll("-", "")}`, `SUMMARY:${text(`${m.hours[hour!].longName || m.hours[hour!].name}: ${title}`)}`, "TRANSP:TRANSPARENT");
          if (where) lines.push(`LOCATION:${text(room(where))}`);
          if (about) lines.push(`DESCRIPTION:${text(about)}`);
          lines.push("END:VEVENT");
        }
      }
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("");
}

// Real dates for a timetable. FET plans one repeating week and knows nothing of dates (its days and hours are only names), so the
// app keeps a calendar beside the FET data: the terms, the dates the school is closed, which weekday each of FET's days is, and when
// each lesson starts and ends. From these it works out which of FET's days falls on a date. FET never sees any of it.
// Asked for on FET's forum, "Planning per year, days per date" (docs/status/term-dates.md). Used by the server and in the browser.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Mode, NamePair } from "../translator/model.js";

/** Dates are "2027-01-05" and times "08:30" throughout: they belong to the school's own place. Only feed.ts turns them into moments. */
export interface Term {
  name: string;
  start: string;
  /** The last day, included. */
  end: string;
  /** For a timetable of several weeks (week A and week B): which one this term starts with, or null to carry on from before. */
  firstWeek: number | null;
}

export interface Closed {
  name: string;
  start: string;
  end: string;
}

/** What one of FET's days is. Kept by name as well as place, so that a day added or removed later doesn't shift the others. */
export interface DayRule {
  name: string;
  /** Of the repeating weeks: 0 is the only week, or week A. */
  week: number;
  /** 0 Sunday to 6 Saturday; null when the day is on no weekday. */
  weekday: number | null;
  /** Which of the lists of lesson times it follows. */
  bell: number;
}

export interface Bell {
  name: string;
  /** By FET's hours; "" when not given. */
  hours: { name: string; start: string; end: string }[];
}

export interface Calendar {
  terms: Term[];
  closed: Closed[];
  days: DayRule[];
  bells: Bell[];
  /** Where the school is, such as "Europe/London". Only calendar feeds need it (feed.ts); older calendars have none. */
  timeZone?: string;
}

/** As much of a timetable as its dates need, which a published link has too. */
export interface DatedModel {
  mode?: Mode;
  daysPerTerm?: number;
  days: NamePair[];
  hours: NamePair[];
  realDays?: NamePair[] | null;
  realHours?: NamePair[] | null;
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MAX_WEEKS = 60;
const MAX_SPAN_DAYS = 3 * 366;

// ---- dates

const DAY_MS = 86400e3;
const toMs = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
export const addDays = (iso: string, n: number) => new Date(toMs(iso) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY_MS);
export const weekdayOf = (iso: string) => new Date(toMs(iso)).getUTCDay();
export const isDate = (s: string) => /^20\d\d-\d\d-\d\d$/.test(s) && !Number.isNaN(toMs(s)) && new Date(toMs(s)).toISOString().slice(0, 10) === s;
const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** A date as people read it. The default is the browser's own language. */
export function showDate(iso: string, how: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }, locale?: string) {
  return new Date(toMs(iso)).toLocaleDateString(locale, { ...how, timeZone: "UTC" });
}

/** Today where the reader is. */
export function today(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export const weekLetter = (week: number) => (week < 26 ? String.fromCharCode(65 + week) : String(week + 1));

/** Which of FET's terms a day belongs to, in FET's Terms mode, where the days run through the first term, then the second, and so on
 * (DaysForm::help in src/interface/daysform.cpp). In the other modes every term has the same days. */
const termOfDay = (m: DatedModel, day: number) => (m.mode === "Terms" && m.daysPerTerm ? Math.floor(day / m.daysPerTerm) : null);

/** In block planning FET's days are teachers and its hours are slots of the whole week (DaysForm::help, HoursForm::help), so there is
 * nothing to put on a date. */
export const datesSupported = (m: DatedModel) => m.mode !== "Block_Planning";

// ---- a first guess, from the names of the days and hours

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const LANGUAGES = ["en", "fr", "es", "pt", "it", "ro", "de", "nl", "da", "sv", "fi", "pl", "cs", "sk", "hu", "hr", "sr", "bg", "el", "ru", "uk", "tr", "ar", "fa", "he", "ca", "eu", "gl", "lt", "id", "vi", "sq", "mk"];
let tables: { long: string; short: string }[][] | null = null;
/** The names of the seven weekdays in the languages FET is most used in. */
const weekdayNames = () =>
  (tables ??= LANGUAGES.map((l) =>
    WEEKDAYS.map((_, i) => {
      const d = new Date(Date.UTC(2023, 0, 1 + i)); // 1 January 2023 was a Sunday
      const f = (weekday: "long" | "short") => plain(d.toLocaleDateString(l, { weekday, timeZone: "UTC" })).replace(/\.$/, "");
      return { long: f("long"), short: f("short") };
    }),
  ));

function weekdayIn(table: { long: string; short: string }[], text: string): number | null {
  const words = plain(text).split(/[^\p{L}-]+/u).filter(Boolean);
  const whole = table.findIndex((w) => plain(text).includes(w.long));
  if (whole >= 0) return whole;
  const part = table.findIndex((w) => words.includes(w.short));
  return part >= 0 ? part : null;
}

/** Which weekday each day is: by its name in the language that fits the most days, else by its place, from Monday. */
export function guessDays(m: DatedModel): DayRule[] {
  const halves = m.mode === "Mornings_Afternoons";
  const texts = m.days.map((d, i) => {
    const real = halves ? m.realDays?.[i >> 1] : undefined;
    return [d.longName, d.name, real?.longName ?? "", real?.name ?? ""];
  });
  let best: (number | null)[] = [];
  let most = 0;
  for (const t of weekdayNames()) {
    const got = texts.map((list) => list.reduce<number | null>((w, x) => w ?? weekdayIn(t, x), null));
    const n = got.filter((x) => x !== null).length;
    if (n > most) [best, most] = [got, n];
  }
  if (most === 0) {
    const block = m.mode === "Terms" && m.daysPerTerm ? m.daysPerTerm : m.days.length;
    const perWeek = halves ? Math.min(7, block >> 1) : block <= 7 ? block : ([5, 6, 7].find((n) => block % n === 0) ?? 0);
    best = m.days.map((_, i) => (perWeek ? (((halves ? i >> 1 : i % block) % perWeek) + 1) % 7 : null));
  }
  // The second Monday of a term is in week B, whichever order the days are in.
  const seen = new Map<string, number>();
  return m.days.map((d, i) => {
    const bell = halves ? i % 2 : 0;
    const key = `${termOfDay(m, i)}:${best[i]}:${bell}`;
    const week = best[i] === null ? 0 : Math.min(seen.get(key) ?? 0, MAX_WEEKS - 1);
    seen.set(key, week + 1);
    return { name: d.name, week, weekday: best[i], bell };
  });
}

/**
 * For days named by week and place, such as A1, B1, C1, D1, A2, B2, C2, D2 (or A1, A2, B1, B2): weeks of as many days as share a number
 * or a letter, from Monday. Only to suggest: such names also fit a cycle that carries on over the weekends, which isn't supported yet.
 */
export function suggestDays(m: DatedModel): DayRule[] | null {
  if (m.mode !== "Official") return null;
  const parts = m.days.map((d) => /^(\D+?)\s*(\d+)$/.exec(d.name.trim()));
  for (const part of [2, 1]) {
    const key = parts.map((p) => p?.[part]);
    const size = key.findIndex((k) => k !== key[0]);
    if (key.includes(undefined) || size < 2 || size > 7 || m.days.length % size || m.days.length / size > MAX_WEEKS) continue;
    const even = key.every((k, i) => k === key[i - (i % size)]) && new Set(key).size === m.days.length / size;
    if (even) return m.days.map((d, i) => ({ name: d.name, week: Math.floor(i / size), weekday: ((i % size) + 1) % 7, bell: 0 }));
  }
  return null;
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** Lesson times from the names of the hours, such as "08:30" or "8.30 - 9.20"; an end that isn't named is the next hour's start. */
export function guessHours(names: NamePair[]): Bell["hours"] {
  let before = -1;
  const found = names.map((n) => {
    const times = [...`${n.longName} ${n.longName ? "" : n.name}`.matchAll(/(?<!\d)(\d{1,2})[:.hH](\d{2})(?!\d)/g)].map((x) => Number(x[1]) * 60 + Number(x[2])).filter((x) => x < 1440);
    return times.slice(0, 2).map((t) => {
      // "1:00" after "12:00" is in the afternoon.
      const at = t < before && t + 720 < 1440 && t + 720 >= before ? t + 720 : t;
      before = at;
      return at;
    });
  });
  if (found.some((f, i) => i > 0 && f.length && found[i - 1].length && f[0] <= found[i - 1][0])) return names.map((n) => ({ name: n.name, start: "", end: "" }));
  return names.map((n, i) => {
    const [start, end] = found[i];
    if (start === undefined) return { name: n.name, start: "", end: "" };
    const next = found[i + 1]?.[0];
    const last = found[i - 1]?.[0];
    const to = end ?? next ?? (last !== undefined ? start + (start - last) : undefined);
    return { name: n.name, start: clock(start), end: to !== undefined && to > start && to < 1440 ? clock(to) : "" };
  });
}

/** What the Dates page starts with: nothing planned yet, and the days and times guessed from their names. */
export function startingCalendar(m: DatedModel): Calendar {
  const n = m.hours.length;
  const bells =
    m.mode === "Mornings_Afternoons"
      ? ["Mornings", "Afternoons"].map((name, half) => ({ name, hours: guessHours(m.realHours?.length === 2 * n ? m.realHours.slice(half * n, (half + 1) * n) : m.hours).map((h, i) => ({ ...h, name: m.hours[i].name })) }))
      : [{ name: "Lesson times", hours: guessHours(m.hours) }];
  return { terms: [], closed: [], days: guessDays(m), bells };
}

/** Matches kept entries to the names the timetable has now. A name found is itself, wherever it moved; one not found is taken as
 * renamed when the entry in its place has gone too and the count is the same. Otherwise null: not known, rather than a wrong date. */
function match<T extends { name: string }>(kept: T[], now: NamePair[]): (T | null)[] {
  const byName = new Map(kept.map((k) => [k.name, k]));
  const names = new Set(now.map((n) => n.name));
  return now.map((n, i) => byName.get(n.name) ?? (kept.length === now.length && !names.has(kept[i].name) ? kept[i] : null));
}

/** The calendar with its days and hours as the timetable has them now, and the names of those it doesn't know. */
export function fitCalendar(c: Calendar, m: DatedModel): { calendar: Calendar; unknown: string[] } {
  const days = match(c.days, m.days);
  const hours = c.bells.map((b) => match(b.hours, m.hours));
  const unknown = [...m.days.filter((_, i) => !days[i]), ...m.hours.filter((_, i) => hours.some((h) => !h[i]))].map((x) => x.name);
  return {
    calendar: {
      ...c,
      days: m.days.map((d, i) => ({ ...(days[i] ?? { week: 0, weekday: null, bell: 0 }), name: d.name })),
      bells: c.bells.map((b, k) => ({ ...b, hours: m.hours.map((h, i) => ({ ...(hours[k][i] ?? { start: "", end: "" }), name: h.name })) })),
    },
    unknown,
  };
}

// ---- checking

/** Why a calendar can't be kept for this timetable, or null. */
export function calendarProblem(c: Calendar, m: DatedModel): string | null {
  if (!datesSupported(m)) return "Dates are not supported yet in block planning, where FET's days are teachers rather than days";
  for (const [list, what] of [[c.terms, "term"], [c.closed, "holiday"]] as const) {
    for (const x of list) {
      if (!x.name.trim()) return `Every ${what} needs a name`;
      if (!isDate(x.start) || !isDate(x.end)) return `"${x.name}" needs a first and a last day`;
      if (x.end < x.start) return `"${x.name}" ends before it starts`;
    }
  }
  const terms = [...c.terms].sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < terms.length; i++) if (terms[i].start <= terms[i - 1].end) return `"${terms[i - 1].name}" and "${terms[i].name}" overlap`;
  if (terms.length && daysBetween(terms[0].start, terms[terms.length - 1].end) > MAX_SPAN_DAYS) return "The terms can cover three years at most";
  if (c.days.length !== m.days.length || c.days.some((d, i) => d.name !== m.days[i].name)) return "The timetable's days have changed. Open the dates again.";
  if (!c.bells.length) return "There must be one list of lesson times";
  const weeks = weeksIn(c);
  for (const t of c.terms) if (t.firstWeek !== null && t.firstWeek >= weeks) return `"${t.name}" starts with week ${weekLetter(t.firstWeek)}, which the timetable doesn't have`;
  const taken = new Map<string, string>();
  for (const [i, d] of c.days.entries()) {
    if (d.bell >= c.bells.length) return `"${d.name}" follows lesson times that aren't there`;
    if (d.weekday === null) continue;
    const key = `${termOfDay(m, i)}:${d.week}:${d.weekday}:${d.bell}`;
    const other = taken.get(key);
    if (other !== undefined) return `"${other}" and "${d.name}" are both ${WEEKDAYS[d.weekday]}${weeks > 1 ? ` of week ${weekLetter(d.week)}` : ""}`;
    taken.set(key, d.name);
  }
  for (const b of c.bells) {
    const at = c.bells.length > 1 ? ` in "${b.name}"` : "";
    if (!b.name.trim()) return "Every list of lesson times needs a name";
    if (b.hours.length !== m.hours.length || b.hours.some((h, i) => h.name !== m.hours[i].name)) return "The timetable's hours have changed. Open the dates again.";
    let last: { name: string; end: string } | null = null;
    for (const h of b.hours) {
      if (!h.start && !h.end) continue;
      if (!isTime(h.start) || !isTime(h.end)) return `"${h.name}" needs both a start and an end${at}`;
      if (h.end <= h.start) return `"${h.name}" ends before it starts${at}`;
      if (last && h.start < last.end) return `"${h.name}" starts before "${last.name}" ends${at}`;
      last = h;
    }
  }
  return null;
}

/** How many weeks the timetable goes through before it repeats. */
export const weeksIn = (c: Calendar) => Math.max(1, ...c.days.filter((d) => d.weekday !== null).map((d) => d.week + 1));

// ---- which day is when

export interface DatedDay {
  /** Its place among FET's days. */
  day: number;
  date: string;
  /** Why there are no lessons: a holiday's name, or that the date is in no term. Null on a school day. */
  closed: string | null;
  bell: number;
}

export interface DatedWeek {
  /** The first date of the week. */
  start: string;
  /** 0, or which of the repeating weeks it is. */
  week: number;
  /** The term of its first school day, and how many school weeks into the term it is, from 1. */
  term: number;
  number: number;
  days: DatedDay[];
}

export const OUT_OF_TERM = "Not in term";

/**
 * Every week with at least one school day, in order. Weeks A and B take turns over these weeks only, so a holiday week isn't
 * counted; a term with a first week of its own starts again from there. `c` must fit `m` (fitCalendar).
 */
export function schoolWeeks(c: Calendar, m: DatedModel): DatedWeek[] {
  const terms = c.terms.filter((t) => isDate(t.start) && isDate(t.end) && t.start <= t.end).sort((a, b) => a.start.localeCompare(b.start));
  const first = c.days.find((d) => d.weekday !== null)?.weekday;
  if (!terms.length || first === undefined || first === null || !datesSupported(m)) return [];
  const last = terms[terms.length - 1].end;
  if (daysBetween(terms[0].start, last) > MAX_SPAN_DAYS) return [];
  const cycle = weeksIn(c);
  const termOf = (date: string) => terms.findIndex((t) => t.start <= date && date <= t.end);
  const closedOn = (date: string) => c.closed.find((x) => x.start <= date && date <= x.end)?.name ?? null;
  const taught = new Set(c.days.map((d) => d.weekday));
  const out: DatedWeek[] = [];
  // The week begins on the weekday of FET's first day, such as Sunday in much of the Middle East.
  let start = addDays(terms[0].start, -((weekdayOf(terms[0].start) - first + 7) % 7));
  let next = 0;
  let lastTerm = -1;
  for (; start <= last; start = addDays(start, 7)) {
    const open = Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => taught.has(weekdayOf(d)) && termOf(d) >= 0 && closedOn(d) === null);
    if (!open.length) continue;
    const before = out[out.length - 1];
    const term = termOf(open[0]);
    const starting = [...new Set(open.map(termOf))].filter((t) => t > lastTerm).map((t) => terms[t].firstWeek).filter((w) => w !== null);
    if (starting.length) next = starting[0]!;
    lastTerm = termOf(open[open.length - 1]);
    const week = next % cycle;
    next = week + 1;
    const days: DatedDay[] = [];
    for (const [i, d] of c.days.entries()) {
      if (d.weekday === null || d.week !== week) continue;
      const date = addDays(start, (d.weekday - first + 7) % 7);
      const t = termOf(date);
      const own = termOfDay(m, i);
      if (own !== null && own !== (t >= 0 ? t : term)) continue;
      days.push({ day: i, date, closed: closedOn(date) ?? (t < 0 ? OUT_OF_TERM : null), bell: d.bell });
    }
    days.sort((a, b) => a.date.localeCompare(b.date) || a.day - b.day);
    out.push({ start, week, term, number: before?.term === term ? before.number + 1 : 1, days });
  }
  return out;
}

/** The week to open on: the one with this date, else the next one with school, else the last. Null when there are none. */
export function weekFor(weeks: DatedWeek[], date: string): { at: number; when: "now" | "later" | "over" } | null {
  if (!weeks.length) return null;
  const at = weeks.findIndex((w) => date < addDays(w.start, 7));
  if (at < 0) return { at: weeks.length - 1, when: "over" };
  return { at, when: weeks[at].start <= date ? "now" : "later" };
}

/** When a lesson of `span` hours from `hour` starts and ends, or null when the times aren't given. */
export function timesOf(c: Calendar, bell: number, hour: number, span = 1): { start: string; end: string } | null {
  const h = c.bells[bell]?.hours;
  const start = h?.[hour]?.start;
  const end = h?.[hour + span - 1]?.end;
  return start && end ? { start, end } : null;
}

/** How many school days each term has, by weekday, for seeing which days the holidays take. */
export function countDays(c: Calendar, m: DatedModel): { term: Term; weeks: number; byWeekday: number[]; total: number }[] {
  const terms = [...c.terms].sort((a, b) => a.start.localeCompare(b.start));
  const out = terms.map((term) => ({ term, weeks: 0, byWeekday: [0, 0, 0, 0, 0, 0, 0], total: 0 }));
  for (const w of schoolWeeks(c, m)) {
    const dates = new Set(w.days.filter((d) => d.closed === null).map((d) => d.date));
    const here = new Set<number>();
    for (const d of dates) {
      const t = terms.findIndex((x) => x.start <= d && d <= x.end);
      out[t].byWeekday[weekdayOf(d)]++;
      out[t].total++;
      here.add(t);
    }
    for (const t of here) out[t].weeks++;
  }
  return out;
}

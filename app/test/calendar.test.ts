// Real dates (src/calendar/calendar.ts): which of FET's days falls on which date, and what the server keeps.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { calendarProblem, countDays, fitCalendar, guessDays, guessHours, isDate, schoolWeeks, startingCalendar, suggestDays, timesOf, weekFor, type Calendar, type DatedModel } from "../src/calendar/calendar.js";
import { openDb } from "../src/db/client.js";
import { makeApp } from "../src/server/app.js";
import { config } from "../src/server/config.js";
import { makeData } from "../src/server/data.js";

const named = (...names: string[]) => names.map((name) => ({ name, longName: "" }));
const FIVE = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const model = (days: string[], more: Partial<DatedModel> = {}): DatedModel => ({ mode: "Official", days: named(...days), hours: named("08:30", "09:30", "10:30"), ...more });
const term = (name: string, start: string, end: string, firstWeek: number | null = null) => ({ name, start, end, firstWeek });
const closed = (name: string, start: string, end = start) => ({ name, start, end });
const cal = (m: DatedModel, more: Partial<Calendar>): Calendar => ({ ...startingCalendar(m), ...more });
/** "2027-01-04 Monday" for each lesson day, "2027-01-04 (reason)" for each closed one. */
const lines = (c: Calendar, m: DatedModel) => schoolWeeks(c, m).map((w) => `${w.week}/${w.term}/${w.number}: ` + w.days.map((d) => `${d.date.slice(5)} ${d.closed === null ? m.days[d.day].name : `(${d.closed})`}`).join(", "));

describe("guessing", () => {
  const weekdays = (m: DatedModel) => guessDays(m).map((d) => `${d.week}${d.weekday ?? "-"}${d.bell}`).join(" ");
  it("reads weekdays from names, in several languages", () => {
    expect(weekdays(model(FIVE))).toBe("010 020 030 040 050");
    expect(weekdays(model(["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"]))).toBe("010 020 030 040 050 060");
    expect(weekdays(model(["Mo", "Di", "Mi", "Do", "Fr"]))).toBe("010 020 030 040 050");
    expect(weekdays(model(["Sun", "Mon", "Tue", "Wed", "Thu"]))).toBe("000 010 020 030 040");
    expect(weekdays({ ...model([]), days: [{ name: "D1", longName: "Sábado" }, { name: "D2", longName: "Domingo" }] })).toBe("060 000");
  });
  it("suggests weeks for days named by letter and number, and only suggests", () => {
    const got = (days: string[], more = {}) => suggestDays(model(days, more))?.map((d) => `${d.name}:${d.week}${d.weekday}`).join(" ") ?? null;
    const eight = ["A1", "B1", "C1", "D1", "A2", "B2", "C2", "D2"];
    expect(got(eight)).toBe("A1:01 B1:02 C1:03 D1:04 A2:11 B2:12 C2:13 D2:14");
    expect(got(["A1", "A2", "A3", "B1", "B2", "B3"])).toBe("A1:01 A2:02 A3:03 B1:11 B2:12 B3:13");
    expect(startingCalendar(model(eight)).days.every((d) => d.weekday === null)).toBe(true);
    for (const no of [["A1", "B1", "C1", "A2", "B2"], ["A1", "B1", "A2", "C1"], ["A1", "B1", "A2", "B2", "A1x"], ["A1", "B1", "A2", "B2", "A1", "B1"], ["D1", "D2", "D3"], ["A1", "B2"], FIVE]) expect(got(no), no.join()).toBeNull();
    expect(got(eight, { mode: "Mornings_Afternoons" })).toBeNull();
  });
  it("goes by place when the names say nothing", () => {
    expect(weekdays(model(["D1", "D2", "D3"]))).toBe("010 020 030");
    expect(weekdays(model(Array.from({ length: 10 }, (_, i) => `D${i}`)))).toBe("010 020 030 040 050 110 120 130 140 150");
    expect(weekdays(model(Array.from({ length: 11 }, (_, i) => `D${i}`)))).toBe(Array(11).fill("0-0").join(" "));
  });
  it("sees two weeks, in either order", () => {
    expect(weekdays(model(["Mon A", "Tue A", "Mon B", "Tue B"]))).toBe("010 020 110 120");
    expect(weekdays(model(["Mon A", "Mon B", "Tue A", "Tue B"]))).toBe("010 110 020 120");
  });
  it("puts mornings and afternoons on one weekday, with their own times", () => {
    const m = model(["a", "b", "c", "d"], { mode: "Mornings_Afternoons", realDays: named("Monday", "Tuesday"), hours: named("H1", "H2"), realHours: named("8:00", "9:00", "13:00", "14:00") });
    expect(weekdays(m)).toBe("010 011 020 021");
    expect(startingCalendar(m).bells.map((b) => b.hours.map((h) => `${h.name} ${h.start}-${h.end}`))).toEqual([["H1 08:00-09:00", "H2 09:00-10:00"], ["H1 13:00-14:00", "H2 14:00-15:00"]]);
  });
  it("repeats the weekdays in each of FET's terms", () => {
    expect(weekdays(model(["D1", "D2", "D3", "D4"], { mode: "Terms", daysPerTerm: 2 }))).toBe("010 020 010 020");
  });
  it("reads lesson times from the hours' names", () => {
    const t = (...n: string[]) => guessHours(named(...n)).map((h) => `${h.start}-${h.end}`);
    expect(t("08:30", "09:30", "10:45")).toEqual(["08:30-09:30", "09:30-10:45", "10:45-12:00"]);
    expect(t("8.30 - 9.20", "9.25 - 10.15")).toEqual(["08:30-09:20", "09:25-10:15"]);
    expect(t("11:00", "12:00", "1:00")).toEqual(["11:00-12:00", "12:00-13:00", "13:00-14:00"]);
    expect(t("Period 1", "Period 2")).toEqual(["-", "-"]);
  });
});

describe("weeks of a term", () => {
  it("puts one repeating week on the dates, and marks what is closed or out of term", () => {
    const m = model(FIVE);
    // 5 January 2027 is a Tuesday.
    const c = cal(m, { terms: [term("Spring", "2027-01-05", "2027-01-20")], closed: [closed("Training day", "2027-01-15")] });
    expect(lines(c, m)).toEqual([
      "0/0/1: 01-04 (Not in term), 01-05 Tuesday, 01-06 Wednesday, 01-07 Thursday, 01-08 Friday",
      "0/0/2: 01-11 Monday, 01-12 Tuesday, 01-13 Wednesday, 01-14 Thursday, 01-15 (Training day)",
      "0/0/3: 01-18 Monday, 01-19 Tuesday, 01-20 Wednesday, 01-21 (Not in term), 01-22 (Not in term)",
    ]);
    expect(countDays(c, m)).toEqual([{ term: c.terms[0], weeks: 3, byWeekday: [0, 2, 3, 3, 2, 1, 0], total: 11 }]);
  });
  it("lets weeks A and B take turns, over a holiday week and between terms, unless a term says which it starts with", () => {
    const m = model(["Mon A", "Mon B"]);
    const terms = [term("One", "2027-01-04", "2027-01-31"), term("Two", "2027-02-08", "2027-02-21")];
    const holiday = [closed("Holiday", "2027-01-11", "2027-01-17")];
    expect(lines(cal(m, { terms, closed: holiday }), m)).toEqual(["0/0/1: 01-04 Mon A", "1/0/2: 01-18 Mon B", "0/0/3: 01-25 Mon A", "1/1/1: 02-08 Mon B", "0/1/2: 02-15 Mon A"]);
    expect(lines(cal(m, { terms: [terms[0], { ...terms[1], firstWeek: 0 }], closed: holiday }), m).slice(3)).toEqual(["0/1/1: 02-08 Mon A", "1/1/2: 02-15 Mon B"]);
  });
  it("starts the week on FET's first day", () => {
    const m = model(["Sunday", "Monday", "Thursday"]);
    expect(lines(cal(m, { terms: [term("T", "2027-01-03", "2027-01-10")] }), m)).toEqual(["0/0/1: 01-03 Sunday, 01-04 Monday, 01-07 Thursday", "0/0/2: 01-10 Sunday, 01-11 (Not in term), 01-14 (Not in term)"]);
  });
  it("gives each of FET's terms its own days", () => {
    const m = model(["Mon 1", "Tue 1", "Mon 2", "Tue 2"], { mode: "Terms", daysPerTerm: 2 });
    const c = cal(m, { terms: [term("Two", "2027-01-11", "2027-01-17"), term("One", "2027-01-04", "2027-01-10")] });
    expect(lines(c, m)).toEqual(["0/0/1: 01-04 Mon 1, 01-05 Tue 1", "0/1/1: 01-11 Mon 2, 01-12 Tue 2"]);
  });
  it("crosses a leap day and a change of clocks without losing a day", () => {
    const m = model(FIVE);
    const all = schoolWeeks(cal(m, { terms: [term("T", "2028-02-01", "2028-04-28")] }), m).flatMap((w) => w.days.map((d) => d.date));
    expect(all).toContain("2028-02-29");
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(65);
  });
  it("opens on this week, or the next with school, or the last", () => {
    const m = model(FIVE);
    const weeks = schoolWeeks(cal(m, { terms: [term("T", "2027-01-04", "2027-01-29")], closed: [closed("H", "2027-01-11", "2027-01-15")] }), m);
    expect(weekFor(weeks, "2026-12-23")).toEqual({ at: 0, when: "later" });
    expect(weekFor(weeks, "2027-01-10")).toEqual({ at: 0, when: "now" });
    expect(weekFor(weeks, "2027-01-12")).toEqual({ at: 1, when: "later" });
    expect(weekFor(weeks, "2027-02-01")).toEqual({ at: 2, when: "over" });
    expect(weekFor([], "2027-02-01")).toBeNull();
  });
  it("gives a long lesson the start of its first hour and the end of its last", () => {
    const c = startingCalendar(model(FIVE));
    expect(timesOf(c, 0, 0, 2)).toEqual({ start: "08:30", end: "10:30" });
    expect(timesOf(c, 0, 2, 2)).toBeNull();
  });
});

describe("a timetable whose days change", () => {
  const m = model(FIVE);
  const c = startingCalendar(m);
  const after = (...days: string[]) => {
    const f = fitCalendar(c, model(days));
    return [f.calendar.days.map((d) => d.weekday), f.unknown];
  };
  it("keeps the others right when one is removed or added, and follows a new name", () => {
    expect(after("Monday", "Wednesday", "Thursday", "Friday")).toEqual([[1, 3, 4, 5], []]);
    expect(after("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Extra")).toEqual([[1, 2, 3, 4, 5, null], ["Extra"]]);
    expect(after("Monday", "Tue", "Wednesday", "Thursday", "Friday")).toEqual([[1, 2, 3, 4, 5], []]);
    expect(after("Monday", "Wednesday", "Thursday", "Friday", "Extra")).toEqual([[1, 3, 4, 5, null], ["Extra"]]);
  });
});

describe("what is refused", () => {
  const m = model(FIVE);
  const good = cal(m, { terms: [term("One", "2027-01-04", "2027-01-31"), term("Two", "2027-02-08", "2027-02-21")] });
  const why = (f: (c: Calendar) => void, on = m) => {
    const c = structuredClone(good);
    f(c);
    return calendarProblem(c, on);
  };
  it("takes a good one", () => expect(why(() => {})).toBeNull());
  it.each<[string, (c: Calendar) => void, string]>([
    ["terms that overlap", (c) => (c.terms[1].start = "2027-01-31"), `"One" and "Two" overlap`],
    ["a term backwards", (c) => (c.terms[1].end = "2027-02-01"), `"Two" ends before it starts`],
    ["a date that isn't one", (c) => (c.terms[1].end = "2027-02-30"), `"Two" needs a first and a last day`],
    ["a holiday with no name", (c) => c.closed.push(closed(" ", "2027-01-05")), "Every holiday needs a name"],
    ["two days on one weekday", (c) => (c.days[1].weekday = 1), `"Monday" and "Tuesday" are both Monday`],
    ["a week the timetable hasn't", (c) => (c.terms[0].firstWeek = 1), `"One" starts with week B, which the timetable doesn't have`],
    ["lessons out of order", (c) => (c.bells[0].hours[1].start = "09:00"), `"09:30" starts before "08:30" ends`],
    ["half a time", (c) => (c.bells[0].hours[1].end = ""), `"09:30" needs both a start and an end`],
    ["a missing day", (c) => c.days.pop(), "The timetable's days have changed. Open the dates again."],
    ["missing lesson times", (c) => (c.days[0].bell = 1), `"Monday" follows lesson times that aren't there`],
    ["too long a span", (c) => (c.terms[1].end = "2031-01-01"), "The terms can cover three years at most"],
  ])("%s", (_, f, message) => expect(why(f)).toBe(message));
  it("block planning", () => expect(why(() => {}, { ...m, mode: "Block_Planning" })).toContain("not supported yet"));
  it("knows a date from a string", () => expect(["2028-02-29", "2027-02-29", "2027-1-1", "abc", "2027-13-01"].map(isDate)).toEqual([true, false, false, false, false]));
});

describe("the server", () => {
  config.devSignIn = true;
  const data = makeData(openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle")));
  const app = makeApp(data);
  it("keeps the dates beside the timetable, out of the .fet file, and stops one person overwriting another", async () => {
    const cookie = `fet_session=${data.signInDev("dates@example.org", "Dates").token}`;
    const call = (method: string, url: string, body?: unknown) => app.request("/api/v1" + url, { method, headers: { Cookie: cookie, Origin: "http://localhost", Host: "localhost", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const org = (await (await call("GET", "/me")).json()).orgs[0].id;
    const { id } = await (await call("POST", `/orgs/${org}/timetables/new`, { name: "Made up", days: FIVE, hours: ["08:30", "09:30", "10:30"] })).json();
    const base = `/orgs/${org}/timetables/${id}`;
    const fet = await (await call("GET", `${base}/fet`)).text();
    const calendar = cal(model(FIVE), { terms: [term("Two", "2027-02-08", "2027-02-21"), term("One", "2027-01-04", "2027-01-31")] });
    expect((await call("PUT", `${base}/calendar`, { version: 0, calendar })).status).toBe(200);
    const info = await (await call("GET", base)).json();
    expect(info.calendar.terms.map((t: { name: string }) => t.name)).toEqual(["One", "Two"]);
    expect([info.calendarVersion, info.headRevision]).toEqual([1, 1]);
    expect(await (await call("GET", `${base}/fet`)).text()).toBe(fet);
    expect((await call("PUT", `${base}/calendar`, { version: 0, calendar: null })).status).toBe(409);
    const bad = await call("PUT", `${base}/calendar`, { version: 1, calendar: { ...calendar, terms: [term("X", "2027-02-01", "2027-01-01")] } });
    expect([bad.status, (await bad.json()).error]).toEqual([422, `"X" ends before it starts`]);
    const copy = await (await call("POST", `${base}/copy`, { name: "Copy" })).json();
    expect((await (await call("GET", `/orgs/${org}/timetables/${copy.id}`)).json()).calendar.terms).toHaveLength(2);
    expect((await call("PUT", `${base}/calendar`, { version: 1, calendar: null })).status).toBe(200);
    expect((await (await call("GET", base)).json()).calendar).toBeNull();
  });
});

// Calendar feeds (src/calendar/feed.ts): the file itself, the moments of its lessons, and who can fetch it.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { and, eq } from "drizzle-orm";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { startingCalendar, type Calendar } from "../src/calendar/calendar.js";
import { clockIn, feed, feedNeeds, feedPath, feedReady, isTimeZone, needsText, readFeedName, type FeedModel, type FeedSource } from "../src/calendar/feed.js";
import { openDb } from "../src/db/client.js";
import { jobs, memberships, timetables } from "../src/db/schema.js";
import type { Placement } from "../src/translator/results.js";
import { makeApp } from "../src/server/app.js";
import { config } from "../src/server/config.js";
import { makeData } from "../src/server/data.js";

const named = (...names: string[]) => names.map((name) => ({ name, longName: "" }));
const term = (start: string, end: string) => ({ name: "Term", start, end, firstWeek: null });
const activity = (id: number, subject: string, duration = 1, students = ["Y7"]) => ({ id, subject, teachers: ["Ann"], students, duration });
const at = (activityId: number, day: number | null, hour: number | null, room = ""): Placement => ({ activityId, day, hour, room, realRooms: [] }) as Placement;
const MODEL: FeedModel = {
  mode: "Official",
  days: named("Monday A", "Tuesday A", "Monday B", "Tuesday B"),
  hours: named("08:30", "09:30", "10:45"),
  studentsSets: [{ name: "Y7", below: ["7a"] }, { name: "7a", below: [] }, { name: "Y8", below: [] }],
  teachers: [{ name: "Ann", longName: "Ann Example" }, { name: "Bo" }],
  rooms: [{ name: "R1" }],
  subjects: [{ name: "Ma", longName: "Maths" }],
  activities: [activity(1, "Ma"), activity(2, "Art; clay, etc\\", 2), activity(3, "PE", 1, ["Y8"]), activity(4, "Lost")],
};
const calendar = (more: Partial<Calendar> = {}): Calendar => ({ ...startingCalendar(MODEL), terms: [term("2027-03-15", "2027-04-13")], closed: [{ name: "Break", start: "2027-03-22", end: "2027-03-26" }], timeZone: "Europe/London", ...more });
const source = (more: Partial<FeedSource> = {}): FeedSource => ({ id: "tt", school: "Made-up school", timetable: "Spring", model: MODEL, placements: [at(1, 0, 0, "R1"), at(2, 3, 1), at(3, 2, 0), at(4, null, null)], calendar: calendar(), long: false, ...more });
const NOW = new Date("2027-01-01T12:00:00Z");
const unfold = (ics: string) => ics.replaceAll("\r\n ", "");
const events = (ics: string) =>
  unfold(ics)
    .split("BEGIN:VEVENT\r\n")
    .slice(1)
    .map((e) => Object.fromEntries(e.split("\r\nEND:VEVENT")[0].split("\r\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)])));
const starts = (ics: string) => events(ics).map((e) => `${e.DTSTART} ${e.SUMMARY}`);

describe("the moments of lessons", () => {
  it("follow the clocks where the school is, on both sides of a change", () => {
    const show = (zone: string, date: string, time = "08:30") => clockIn(zone)(date, time).toISOString().slice(0, 16);
    expect(show("Europe/London", "2027-03-26")).toBe("2027-03-26T08:30");
    expect(show("Europe/London", "2027-03-29")).toBe("2027-03-29T07:30");
    expect(show("America/New_York", "2027-03-15")).toBe("2027-03-15T12:30");
    expect(show("Pacific/Auckland", "2027-02-01")).toBe("2027-01-31T19:30");
    expect(show("Asia/Kathmandu", "2027-02-01")).toBe("2027-02-01T02:45");
    // 01:30 doesn't exist in London on 28 March 2027: an hour and a half after midnight, the clocks show 02:30.
    expect(show("Europe/London", "2027-03-28", "01:30")).toBe("2027-03-28T01:30");
  });
  it("read back as the same time there, all year, in places of every kind", () => {
    for (const zone of ["Europe/London", "America/St_Johns", "Australia/Lord_Howe", "Pacific/Kiritimati", "Pacific/Pago_Pago", "Africa/Casablanca", "Asia/Tehran", "America/Santiago"]) {
      const moment = clockIn(zone);
      const f = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" });
      for (let day = Date.UTC(2027, 0, 1); day < Date.UTC(2028, 0, 1); day += 86400e3) {
        const date = new Date(day).toISOString().slice(0, 10);
        for (const time of ["07:00", "12:10", "23:45"]) expect(f.format(moment(date, time)), zone).toBe(`${date} ${time}`);
      }
    }
  });
  it("need a place, not an offset", () => expect(["Europe/London", "UTC", "+01:00", "Nowhere/Else", ""].map(isTimeZone)).toEqual([true, true, false, false, false]));
});

describe("a feed", () => {
  it("has every lesson of every school week, by date, and none in the holidays", () => {
    // Weeks A, (break), B, A, B, A: the term ends on a Tuesday. London's clocks change on 28 March.
    expect(starts(feed(source(), "teachers", "Ann", NOW))).toEqual([
      "20270315T083000Z Ma\\, Y7",
      "20270329T073000Z PE\\, Y8",
      "20270330T083000Z Art\\; clay\\, etc\\\\\\, Y7",
      "20270405T073000Z Ma\\, Y7",
      "20270412T073000Z PE\\, Y8",
      "20270413T083000Z Art\\; clay\\, etc\\\\\\, Y7",
    ]);
  });
  it("leaves out a closed day within a school week, and the days after the term's last", () => {
    // Monday 5 April is closed, Tuesday isn't; the term now ends on Monday 12 April, so Tuesday 13 April isn't in it.
    const c = calendar({ terms: [term("2027-03-15", "2027-04-12")], closed: [{ name: "Break", start: "2027-03-22", end: "2027-03-26" }, { name: "Easter", start: "2027-04-05", end: "2027-04-05" }] });
    expect(starts(feed(source({ calendar: c }), "teachers", "Ann", NOW)).map((x) => x.slice(0, 8))).toEqual(["20270315", "20270329", "20270330", "20270412"]);
  });
  it("isn't offered without terms or a time zone", () => expect([null, calendar({ terms: [] }), calendar({ timeZone: undefined }), calendar()].map(feedReady)).toEqual([false, false, false, true]));
  it("says what is missing", () => {
    expect([null, calendar({ terms: [] }), calendar({ timeZone: undefined }), calendar()].map((c) => feedNeeds(c))).toEqual([["terms", "weekdays", "timeZone"], ["terms"], ["timeZone"], []]);
    const undated = calendar({ days: calendar().days.map((d) => ({ ...d, weekday: null })) });
    expect([feedNeeds(undated), feedReady(undated)]).toEqual([["weekdays"], false]);
    expect(needsText(["terms", "weekdays", "timeZone"])).toBe("its terms, weekdays for its days, and the school's time zone");
    expect(needsText(["weekdays", "timeZone"])).toBe("weekdays for its days and the school's time zone");
    expect(feedNeeds(null, "Block_Planning")).toBeNull();
  });
  it("says where, with whom, and until when", () => {
    const [ma, , art] = events(feed(source(), "teachers", "Ann", NOW));
    expect(ma).toEqual({ UID: "1-2027-03-15@tt", DTSTAMP: "20270101T120000Z", DTSTART: "20270315T083000Z", DTEND: "20270315T093000Z", SUMMARY: "Ma\\, Y7", LOCATION: "R1", DESCRIPTION: "Teachers: Ann\\nStudents: Y7" });
    expect(art.DTEND).toBe("20270330T110000Z"); // two hours: 09:30 to the end of the last hour, 12:00
  });
  it("is one person's, class's or room's", () => {
    const of = (view: "teachers" | "students" | "rooms", name: string) => new Set(events(feed(source(), view, name, NOW)).map((e) => e.SUMMARY));
    expect(of("students", "7a")).toEqual(new Set(["Ma", "Art\\; clay\\, etc\\\\"]));
    expect(of("rooms", "R1")).toEqual(new Set(["Ma\\, Y7"]));
    expect(of("teachers", "Bo")).toEqual(new Set());
    expect(feed(source(), "teachers", "Gone", NOW)).toContain("END:VCALENDAR");
  });
  it("uses long names only when the printed pages do", () => {
    expect(feed(source(), "teachers", "Ann", NOW)).not.toContain("Maths");
    const long = feed(source({ long: true }), "teachers", "Ann", NOW);
    expect(long).toContain("SUMMARY:Maths\\, Y7");
    expect(long).toContain("X-WR-CALNAME:Ann Example (Made-up school)");
  });
  it("puts a lesson without times on its day, with the hour's name", () => {
    const c = calendar();
    c.bells[0].hours[0] = { name: "08:30", start: "", end: "" };
    const e = events(feed(source({ calendar: c }), "rooms", "R1", NOW))[0];
    expect(e).toMatchObject({ "DTSTART;VALUE=DATE": "20270315", "DTEND;VALUE=DATE": "20270316", SUMMARY: "08:30: Ma\\, Y7" });
  });
  it("has one event for each lesson, each with its own name, that stays when the lesson moves", () => {
    const ids = events(feed(source(), "teachers", "Ann", NOW)).map((e) => e.UID);
    expect(new Set(ids).size).toBe(ids.length);
    const moved = events(feed(source({ placements: [at(1, 1, 2), at(2, 3, 1), at(3, 2, 0)] }), "teachers", "Ann", NOW)).map((e) => e.UID);
    expect(new Set(moved)).toEqual(new Set(ids));
  });
  it("is empty without dates or a time zone", () => {
    for (const c of [null, calendar({ terms: [] }), calendar({ timeZone: undefined })]) expect(events(feed(source({ calendar: c }), "teachers", "Ann", NOW))).toEqual([]);
  });
  it("keeps every line within 75 bytes, whole characters and CRLF", () => {
    const subject = "Übung – 数学 🎨 ".repeat(20) + "\r\nEND:VCALENDAR\u0007";
    const ics = feed(source({ model: { ...MODEL, activities: [activity(1, subject)] } }), "teachers", "Ann", NOW);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    for (const l of ics.split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(ics.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    expect(ics).not.toContain("\uFFFD");
    expect(unfold(ics).match(/^END:VCALENDAR/gm)).toHaveLength(1);
    expect(unfold(ics)).toContain("SUMMARY:" + "Übung – 数学 🎨 ".repeat(20) + "\\nEND:VCALENDAR \\, Y7");
  });
  it("has an address for any name", () => {
    for (const of of ["Ann", "R/1 ?#", "Ünal Ş., 数学 🎨", "a".repeat(300)]) {
      const p = feedPath("KEY", "rooms", of);
      expect(p).toMatch(/^\/api\/v1\/feed\/KEY\/rooms-[A-Za-z0-9_-]+\.ics$/);
      expect(readFeedName(p.split("/").pop()!)).toEqual({ view: "rooms", of });
    }
    for (const bad of ["pupils-QQ.ics", "rooms-_w.ics", "rooms-QQ", "rooms-.ics"]) expect(readFeedName(bad)).toBeNull();
  });
});

describe("the server", () => {
  config.devSignIn = true;
  const db = openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle"));
  const data = makeData(db);
  const app = makeApp(data);
  const get = (url: string) => app.request(url);

  it("gives feeds to anyone with their address, follows a newer generation, and stops with publishing", async () => {
    const cookie = `fet_session=${data.signInDev("feed@example.org", "Feed").token}`;
    const call = async (method: string, url: string, body?: unknown) => (await app.request("/api/v1" + url, { method, headers: { Cookie: cookie, Origin: "http://localhost", Host: "localhost", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
    const org = (await call("GET", "/me")).orgs[0].id;
    const { id } = await call("POST", `/orgs/${org}/timetables/new`, { name: "Made up", days: ["Monday", "Tuesday"], hours: ["08:30", "09:30"] });
    const base = `/orgs/${org}/timetables/${id}`;
    const edit = async (e: object) => call("POST", `${base}/edits`, { base: (await call("GET", base)).headRevision, edit: e });
    await edit({ op: "add", what: "teacher", name: "Ann" });
    await edit({ op: "add", what: "subject", name: "Maths" });
    const added = await edit({ op: "addActivity", activity: { teachers: ["Ann"], subject: "Maths", students: [], tags: [], duration: 1, active: true, comments: "Not for the public" } });
    expect(added.error).toBeUndefined();
    const finish = async (hour: number) => {
      const job = (await call("POST", `${base}/jobs`, { timeLimitSeconds: 10 })).id as string;
      db.update(jobs).set({ state: "finished", outcome: "solved", result: { placements: [{ activityId: 1, day: 0, hour, room: "", realRooms: [] }] } }).where(eq(jobs.id, job)).run();
      return job;
    };
    const publish = async (job: string) => (await call("POST", `${base}/publish`, { job })).link as string;
    const link = await publish(await finish(0));
    const seen = async (l: string) => (await get(`/api/v1/p/${l}`)).json();
    expect((await seen(link)).feed).toBeNull();
    // Only its editors are told where to give what is missing.
    const editor = async (token: string) => (await (await app.request(`/api/v1/p/${link}`, { headers: { Cookie: `fet_session=${token}` } })).json()).editor;
    expect((await seen(link)).editor).toBeNull();
    expect(await editor(cookie.split("=")[1])).toBe(`/o/${org}/t/${id}`);
    const other = data.signInDev("feed-other@example.org", "Other");
    expect(await editor(other.token)).toBeNull();
    const personId = data.personForToken(other.token)!.id;
    db.insert(memberships).values({ orgId: org, personId, role: "viewer" }).run();
    expect(await editor(other.token)).toBeNull();
    db.update(memberships).set({ role: "editor" }).where(and(eq(memberships.orgId, org), eq(memberships.personId, personId))).run();
    expect(await editor(other.token)).toBe(`/o/${org}/t/${id}`);

    const shape = { mode: "Official" as const, days: named("Monday", "Tuesday"), hours: named("08:30", "09:30") };
    const dates = { ...startingCalendar(shape), terms: [term("2027-01-04", "2027-01-17")] };
    expect((await call("PUT", `${base}/calendar`, { version: 0, calendar: { ...dates, timeZone: "Mars/Base" } })).error).toBeTruthy();
    expect((await call("PUT", `${base}/calendar`, { version: 0, calendar: { ...dates, timeZone: "Europe/Paris" } })).version).toBe(1);
    const key = (await seen(link)).feed as string;
    const url = feedPath(key, "teachers", "Ann");
    const r = await get(url);
    expect([r.status, r.headers.get("content-type"), r.headers.get("x-robots-tag")]).toEqual([200, "text/calendar; charset=utf-8", "noindex"]);
    const ics = await r.text();
    expect(starts(ics)).toEqual(["20270104T073000Z Maths", "20270111T073000Z Maths"]);
    for (const secret of ["Not for the public", id, key, link]) expect(unfold(ics)).not.toContain(secret);

    // Weekdays that no longer fit the timetable's days don't count.
    const kept = { ...dates, timeZone: "Europe/Paris" };
    db.update(timetables).set({ calendar: { ...kept, days: [...kept.days, { name: "Gone", week: 0, weekday: 3, bell: 0 }].map((d, i) => (i < 2 ? { ...d, name: `Old ${i}` } : d)) } }).run();
    expect((await seen(link)).feed).toBeNull();
    db.update(timetables).set({ calendar: kept }).run();

    const again = await publish(await finish(1));
    expect(again).not.toBe(link);
    expect((await seen(again)).feed).toBe(key);
    expect(starts(await (await get(url)).text())[0]).toBe("20270104T083000Z Maths");

    for (const bad of [`/api/v1/feed/${link}/teachers-QW5u.ics`, `/api/v1/feed/${key}/pupils-QW5u.ics`, `/api/v1/p/${key}`]) expect((await get(bad)).status).toBe(404);
    config.admins = ["admin-feed@example.org"];
    const admin = `fet_session=${data.signInDev("admin-feed@example.org", "Admin").token}`;
    const suspend = (suspended: boolean) => app.request(`/api/v1/admin/orgs/${org}/suspend`, { method: "POST", headers: { Cookie: admin, Origin: "http://localhost", Host: "localhost", "Content-Type": "application/json" }, body: JSON.stringify({ suspended }) });
    await suspend(true);
    expect((await get(url)).status).toBe(404);
    await suspend(false);
    expect((await get(url)).status).toBe(200);
    await call("DELETE", `${base}/publish`);
    expect((await get(url)).status).toBe(404);
    const after = (await seen(await publish(await finish(0)))).feed;
    expect(after).not.toBe(key);

    // A generation that chose a lesson's teacher (src/engine/choosing.ts): the link and the feed show that teacher, and not who else could.
    await edit({ op: "add", what: "teacher", name: "Bob" });
    expect((await edit({ op: "teacherOptions", ids: [1], options: ["Ann", "Bob"] })).error).toBeUndefined();
    const chose = await finish(0);
    const placements = [{ activityId: 1, day: 0, hour: 0, room: "", realRooms: [] }];
    db.update(jobs).set({ result: { placements, teachers: [{ id: 1, teacher: "Bob" }] } }).where(eq(jobs.id, chose)).run();
    const shown = await seen(await publish(chose));
    expect(shown.model.activities[0].teachers).toEqual(["Bob"]);
    expect(JSON.stringify(shown)).not.toContain("Possible teachers");
    const lessonsOf = async (name: string) => starts(await (await get(feedPath(shown.feed, "teachers", name))).text()).length;
    expect([await lessonsOf("Bob"), await lessonsOf("Ann")]).toEqual([2, 0]);
    expect(db.select().from(timetables).all()).toHaveLength(1);
  });
});

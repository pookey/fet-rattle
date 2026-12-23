// FET's CSV export (src/translator/csv.ts) on a small file, each choice of separator, quotes and heading, and the download route.
// scripts/csv-check.ts compares the files with FET's own on every example.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { exportCsv } from "../src/translator/csv.js";
import { readFet } from "../src/translator/read.js";
import path from "node:path";
import { openDb } from "../src/db/client.js";
import { makeApp } from "../src/server/app.js";
import { config } from "../src/server/config.js";
import { makeData } from "../src/server/data.js";

config.devSignIn = true;
const data = makeData(openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle")));
const app = makeApp(data);

const act = (id: number, group: number, d: number, total: number, extra = "", active = true) =>
  `<Activity><Teacher>T "one"</Teacher>${extra}<Subject>Maths</Subject><Students>Y7 A</Students><Duration>${d}</Duration><Total_Duration>${total}</Total_Duration><Id>${id}</Id><Activity_Group_Id>${group}</Activity_Group_Id><Active>${active}</Active><Comments>line one
line two</Comments></Activity>`;
const minDays = (ids: number[], days: number, weight: number, consecutive: boolean, half = false) => {
  const t = half ? "ConstraintMinHalfDaysBetweenActivities" : "ConstraintMinDaysBetweenActivities";
  return `<${t}><Weight_Percentage>${weight}</Weight_Percentage><Consecutive_If_Same_Day>${consecutive}</Consecutive_If_Same_Day><Number_of_Activities>${ids.length}</Number_of_Activities>${ids.map((i) => `<Activity_Id>${i}</Activity_Id>`).join("")}<MinDays>${days}</MinDays><Active>true</Active><Comments></Comments></${t}>`;
};
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>2</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour></Hours_List>
<Subjects_List><Subject><Name>Maths</Name><Comments>a "b"</Comments></Subject></Subjects_List>
<Activity_Tags_List><Activity_Tag><Name>Lab</Name><Printable>true</Printable></Activity_Tag><Activity_Tag><Name>Hidden</Name><Printable>false</Printable></Activity_Tag></Activity_Tags_List>
<Teachers_List><Teacher><Name>T "one"</Name></Teacher><Teacher><Name>U</Name></Teacher></Teachers_List>
<Students_List><Year><Name>Y7</Name><Number_of_Students>30</Number_of_Students><Group><Name>Y7 A</Name><Number_of_Students>15</Number_of_Students><Subgroup><Name>Y7 A1</Name><Number_of_Students>7</Number_of_Students></Subgroup></Group></Year></Students_List>
<Activities_List>${act(1, 1, 1, 3)}${act(2, 1, 2, 3, "<Activity_Tag>Lab</Activity_Tag><Activity_Tag>Hidden</Activity_Tag>")}${act(3, 0, 1, 1, "<Teacher>U</Teacher>", false)}</Activities_List>
<Buildings_List><Building><Name>Main</Name></Building></Buildings_List>
<Rooms_List><Room><Name>R1</Name><Building>Main</Building><Capacity>30</Capacity><Virtual>false</Virtual></Room><Room><Name>V</Name><Building></Building><Capacity>60</Capacity><Virtual>true</Virtual><Number_of_Sets_of_Real_Rooms>1</Number_of_Sets_of_Real_Rooms><Set_of_Real_Rooms><Number_of_Real_Rooms>1</Number_of_Real_Rooms><Real_Room>R1</Real_Room></Set_of_Real_Rooms></Room></Rooms_List>
<Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime>
${minDays([1, 2], 1, 95, false, true)}${minDays([1, 2], 1, 90, true)}${minDays([2, 3], 1, 100, true)}
<ConstraintTeacherNotAvailableTimes><Weight_Percentage>100</Weight_Percentage><Teacher>U</Teacher><Number_of_Not_Available_Times>1</Number_of_Not_Available_Times><Not_Available_Time><Day>Mon</Day><Hour>1</Hour></Not_Available_Time><Active>false</Active><Comments>away</Comments></ConstraintTeacherNotAvailableTimes>
<ConstraintActivitiesPreferredTimeSlots><Weight_Percentage>80.5</Weight_Percentage><Teacher_Name>U</Teacher_Name><Students_Name></Students_Name><Subject_Name></Subject_Name><Activity_Tag_Name></Activity_Tag_Name><Number_of_Preferred_Time_Slots>2</Number_of_Preferred_Time_Slots><Preferred_Time_Slot><Preferred_Day>Mon</Preferred_Day><Preferred_Hour>1</Preferred_Hour></Preferred_Time_Slot><Preferred_Time_Slot><Preferred_Day>Tue</Preferred_Day><Preferred_Hour>1</Preferred_Hour></Preferred_Time_Slot><Active>true</Active><Comments>mornings
only</Comments></ConstraintActivitiesPreferredTimeSlots></Time_Constraints_List>
<Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List></fet>`;

const model = (() => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  return r.model;
})();
const BOM = "\uFEFF";
const placements = [
  { activityId: 2, day: 1, hour: 0, room: "V", realRooms: ["R1"] },
  { activityId: 1, day: 0, hour: 1, room: "R1", realRooms: [] },
  { activityId: 3, day: 0, hour: 0, room: "", realRooms: [] },
];

describe("FET's CSV files", () => {
  const f = exportCsv(model, placements);
  it("write names and comments, doubling quotes and putting new lines on one line", () => {
    expect(f["subjects.csv"]).toBe(`${BOM}"Subject","Comments"\n"Maths","a ""b"""\n`);
    expect(f["activity_tags.csv"]).toBe(`${BOM}"Activity Tag","Comments"\n"Lab",""\n"Hidden",""\n`);
    expect(f["rooms_and_buildings.csv"]).toBe(`${BOM}"Room","Room Capacity","Building","Comments"\n"R1",30,"Main",""\n"V",60,"",""\n`);
  });
  it("list each year, group and subgroup with the ones above it", () => {
    expect(f["students.csv"].split("\n").slice(1, 4)).toEqual(['"Y7",30,,,,,""', '"Y7",30,"Y7 A",15,,,""', '"Y7",30,"Y7 A",15,"Y7 A1",7,""']);
  });
  it("give a split activity its durations and the strongest min days constraint over all of it, inactive activities too", () => {
    const lines = f["activities.csv"].split("\n");
    // The min days one wins over the min half days one despite its smaller weight; the one over activities 2 and 3 isn't whole.
    expect(lines[1]).toBe('"Y7 A","Maths","T ""one""","|Lab+Hidden",3,"1+2",1,90,1,"line one line two"');
    expect(lines[2]).toBe('"Y7 A","Maths","T ""one""+U","",1,"",,,,"line one line two"');
    expect(lines.length).toBe(4);
  });
  it("sum the active activities' durations by students, subject and teachers", () => {
    expect(f["statistics_activities.csv"]).toBe(`${BOM}"Students Sets","Subject","Teachers","Total Duration"\n"Y7 A","Maths","T ""one""","3"\n`);
  });
  it("give each teacher's unavailable weights, from not available times (active or not) and preferred time slots", () => {
    expect(f["teacher_not_available.csv"].split("\n")).toEqual([
      `${BOM}"Teacher Name","Hour","Mon","Tue","Comments"`,
      '"T ""one""","1",,,""',
      '"T ""one""","2",,,""',
      '"U","1",100,,"away mornings only"',
      '"U","2",80.5,80.5,""',
      "",
    ]);
  });
  it("give each hour of each placed active activity, printable tags only, a virtual room as its real rooms", () => {
    expect(f["timetable.csv"].split("\n").slice(1)).toEqual([
      '"1","Mon","2","Y7 A","Maths","T ""one""","","R1","line one line two"',
      '"2","Tue","1","Y7 A","Maths","T ""one""","Lab","R1","line one line two"',
      '"2","Tue","2","Y7 A","Maths","T ""one""","Lab","R1","line one line two"',
      "",
    ]);
    expect(exportCsv(model, null)["timetable.csv"]).toBe(`${BOM}"Activity Id","Day","Hour","Students Sets","Subject","Teachers","Activity Tags","Room","Comments"\n`);
  });
  it("on a tie of weight and days take the constraint with consecutive if on the same day, else keep the first", () => {
    const md = (consecutive: boolean, comments: string) => ({ type: "MinDaysBetweenActivities", weight: 90, active: true, comments, values: { ConsecutiveIfSameDay: consecutive, ActivityIds: [1, 2], MinDays: 2 } });
    const line = (cs: ReturnType<typeof md>[]) => exportCsv({ ...model, timeConstraints: cs }, null)["activities.csv"].split("\n")[1];
    expect(line([md(false, "a"), md(true, "b")])).toContain(",2,90,1,");
    expect(line([md(false, "a"), md(false, "b"), md(true, "c")])).toContain(",2,90,1,");
  });
  it("list the timetable in the order of the activities, and leave inactive preferred time slots out", () => {
    const m = { ...model, activities: [model.activities[1], model.activities[0], model.activities[2]] };
    m.timeConstraints = [...model.timeConstraints, { type: "ActivitiesPreferredTimeSlots", weight: 50, active: false, comments: "", values: { Teacher: 'T "one"', Students: "", Subject: "", ActivityTag: "", Duration: -1, Slots: [] } }];
    const g = exportCsv(m, placements);
    expect(g["timetable.csv"].split("\n").slice(1, 4).map((l) => l.slice(0, 4))).toEqual(['"2",', '"2",', '"1",']);
    expect(g["teacher_not_available.csv"].split("\n")[1]).toBe('"T ""one""","1",,,""');
  });
  it("follow FET's choices of separator, quotes and heading", () => {
    const g = exportCsv(model, placements, { fieldSeparator: ";", textQuote: "'", head: false });
    expect(g["subjects.csv"]).toBe(`${BOM}'Maths';'a ""b""'\n`);
    // FET writes the statistics heading's end of line even without the heading, and doubles double quotes whatever the quotes.
    expect(g["statistics_activities.csv"]).toBe(`${BOM}\n'Y7 A';'Maths';'T ""one""';'3'\n`);
    const h = exportCsv(model, null, { fieldSeparator: "|", textQuote: "", head: false });
    expect(h["timetable.csv"]).toBe("");
    expect(h["rooms_and_buildings.csv"]).toBe(`${BOM}R1|30|Main|\nV|60||\n`);
  });
});

describe("downloading the CSV files", () => {
  it("gives a zip of the data, and says when there is no timetable to include", async () => {
    const cookie = `fet_session=${data.signInDev("csv@example.org", "Cee Ess").token}`;
    const call = (method: string, url: string, body?: string) =>
      app.request("/api/v1" + url, { method, headers: { Cookie: cookie, Origin: "http://localhost", Host: "localhost", "Content-Type": "application/octet-stream" }, body });
    const org = (await (await call("GET", "/me")).json()).orgs[0].id;
    const tt = (await (await call("POST", `/orgs/${org}/timetables?name=${encodeURIComponent("Made up 2026")}.fet`, FET)).json()).id;
    const r = await call("GET", `/orgs/${org}/timetables/${tt}/csv?sep=semicolon&quote=none&head=0`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("Made_up_2026-csv.zip");
    const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
    expect(Object.keys(files)).toEqual(exportedNames("Made_up_2026"));
    expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(files["Made_up_2026_subjects.csv"])).toBe(`${BOM}Maths;a ""b""\n`);
    expect((await call("GET", `/orgs/${org}/timetables/${tt}/csv?job=latest`)).status).toBe(422);
    expect((await call("GET", `/orgs/${org}/timetables/${tt}/csv?sep=tab`)).status).toBe(400);
  });
});

const exportedNames = (b: string) =>
  ["activity_tags", "rooms_and_buildings", "subjects", "teachers", "students", "activities", "statistics_activities", "teacher_not_available"].map((n) => `${b}_${n}.csv`);

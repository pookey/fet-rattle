// FET's CSV import (src/edit/importcsv.ts): line splitting, FET's guess from its own heading, the checks of readFields with FET's
// messages, each kind of import, and the edit with its preview through the API. scripts/csv-import-check.ts round-trips every
// example through FET's export and this import.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyEdit, type Edit } from "../src/edit/index.js";
import { type CsvImport, detect, importCsv, type ImportResult, splitLine } from "../src/edit/importcsv.js";
import { openDb } from "../src/db/client.js";
import { makeApp } from "../src/server/app.js";
import { config } from "../src/server/config.js";
import { makeData } from "../src/server/data.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";

const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>2</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour></Hours_List>
<Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activity_Tags_List></Activity_Tags_List>
<Teachers_List><Teacher><Name>Ann</Name></Teacher><Teacher><Name>Bob</Name></Teacher></Teachers_List>
<Students_List><Year><Name>Y7</Name><Number_of_Students>30</Number_of_Students><Group><Name>Y7 A</Name><Number_of_Students>15</Number_of_Students></Group></Year></Students_List>
<Activities_List><Activity><Teacher>Ann</Teacher><Subject>Maths</Subject><Students>Y7</Students><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>5</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active><Comments></Comments></Activity></Activities_List>
<Buildings_List></Buildings_List><Rooms_List></Rooms_List>
<Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime>
<ConstraintTeacherNotAvailableTimes><Weight_Percentage>100</Weight_Percentage><Teacher>Bob</Teacher><Number_of_Not_Available_Times>1</Number_of_Not_Available_Times><Not_Available_Time><Day>Mon</Day><Hour>1</Hour></Not_Available_Time><Active>true</Active><Comments></Comments></ConstraintTeacherNotAvailableTimes>
</Time_Constraints_List><Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List></fet>`;

const fresh = (): FetModel => {
  const r = readFet(Buffer.from(FET));
  if (!r.ok) throw new Error(r.error);
  return r.model;
};
const run = (m: FetModel, imp: Partial<CsvImport> & Pick<CsvImport, "kind" | "text">): ImportResult => {
  const r = importCsv(m, { separator: ",", quote: '"', head: true, fields: {}, ...imp });
  if (typeof r === "string") throw new Error(r);
  return r;
};

describe("splitting a line (Import::readFields)", () => {
  it("reads quoted fields with doubled quotes and a trailing separator", () => {
    expect(splitLine('"a ""b""",c,', '"', ",")).toEqual(['a "b"', "c", ""]);
    expect(splitLine("a;b", "", ";")).toEqual(["a", "b"]);
    expect(splitLine("a,b", "", "")).toEqual(["a,b"]);
    expect(splitLine('"x,y",z', '"', ",")).toEqual(["x,y", "z"]);
  });
  it("warns as FET does about a lone quote and an unclosed field", () => {
    const w: string[] = [];
    expect(splitLine('"a"b",c', '"', ",", (k) => w.push(k))).toEqual(["ab", "c"]);
    expect(splitLine('"abc', '"', ",", (k) => w.push(k))).toEqual(["abc"]);
    expect(w).toEqual(["separator", "closing"]);
  });
});

describe("FET's guess from the first line (getFileSeparatorFieldsAndHead)", () => {
  it("knows its own headings, with or without quotes", () => {
    const d = detect("rooms", '"Room","Room Capacity","Building","Comments"\n');
    expect(typeof d !== "string" && d.known).toEqual({ separator: ",", quote: '"', head: true, fields: { building: { column: 2 }, room: { column: 0 }, roomCapacity: { column: 1 }, comments: { column: 3 } } });
    const e = detect("teachers", "\uFEFFTeacher,Comments\r\n");
    expect(typeof e !== "string" && e.known?.quote).toBe("");
  });
  it("offers the characters of the first line otherwise, and refuses an empty first line", () => {
    const d = detect("subjects", "Name;Notes 'x'\n");
    expect(typeof d !== "string" && d).toMatchObject({ known: null, separators: [";", " ", "'"] });
    expect(detect("subjects", "\nMaths")).toBe("The first line of the file is empty. Please fix this.");
  });
});

describe("the simple imports", () => {
  it("adds new subjects in order with their comments, and gives FET's warnings", () => {
    const m = fresh();
    const r = run(m, { kind: "subjects", text: 'Subject,Comments\nMaths,old\nArt,"a, b"\n,empty\nArt,again\nArt,again\n', fields: { subject: { column: 0 }, comments: { column: 1 } } });
    expect(m.subjects.map((s) => [s.name, s.comments])).toEqual([["Maths", ""], ["Art", "a, b"]]);
    expect(r.warnings).toEqual([
      "Skipped line 4: Field 'Subject' is empty.",
      "   Line 4 is: ,empty",
      "Skipped line 6: Data was already in a previous line.",
      "   Line 6 is: Art,again",
    ]);
    expect(r.dataWarnings).toEqual(["Maths is already in FET data."]);
    expect(r.notes).toEqual(["1 subjects added. Please check subjects form."]);
  });
  it("skips a line with another number of fields, and a teacher with no name", () => {
    const m = fresh();
    const r = run(m, { kind: "teachers", text: "a,b\nCat,x\nDee\n,y\n", fields: { teacher: { column: 0 }, comments: "skip" } });
    expect(m.teachers.map((t) => t.name)).toEqual(["Ann", "Bob", "Cat"]);
    expect(r.warnings).toEqual(["Skipped line 3: FET expected 2 fields but found 1 fields.", "   Line 3 is: Dee", "Skipped line 4: Field 'Teacher' is empty.", "   Line 4 is: ,y"]);
  });
  it("adds buildings first, then real rooms with their capacity, or one capacity for all", () => {
    const m = fresh();
    run(m, { kind: "rooms", text: "R1,Main,20\nR2,,x\nR3,East,\n", head: false, fields: { room: { column: 0 }, building: { column: 1 }, roomCapacity: { column: 2 } } });
    expect(m.buildings.map((b) => b.name)).toEqual(["Main"]);
    expect(m.rooms.map((r) => [r.name, r.building, r.capacity])).toEqual([["R1", "Main", 20]]);
    const n = fresh();
    run(n, { kind: "rooms", text: "R1\nR2\n", head: false, fields: { room: { column: 0 }, roomCapacity: { value: "25" } } });
    expect(n.rooms.map((r) => r.capacity)).toEqual([25, 25]);
  });
  it("refuses choices FET's dialog doesn't allow", () => {
    expect(importCsv(fresh(), { kind: "subjects", text: "a\n", separator: ",", quote: "", head: false, fields: { subject: { value: "x" } } })).toBe("'Subject' must come from a column");
    expect(importCsv(fresh(), { kind: "rooms", text: "a\n", separator: ",", quote: "", head: false, fields: {} })).toBe("Please choose where 'Room Capacity' comes from");
    expect(importCsv(fresh(), { kind: "teachers", text: "a\n", separator: ",", quote: "", head: false, fields: { teacher: { column: 3 } } })).toBe("There is no column 4 in the first line");
  });
});

describe("years, groups and subgroups", () => {
  it("adds to an existing year, shares a group of another year, and warns about names taken", () => {
    const m = fresh();
    const r = run(m, {
      kind: "students",
      text: "Y7,30,Y7 B,10,Y7 B1,5\nY8,25,Y7 A,,,\nY8,25,Y8,1,,\n",
      head: false,
      fields: { year: { column: 0 }, yearStudents: { column: 1 }, group: { column: 2 }, groupStudents: { column: 3 }, subgroup: { column: 4 }, subgroupStudents: { column: 5 } },
    });
    expect(m.years).toEqual(["Y7", "Y8"]);
    const set = (n: string) => m.studentsSets.find((s) => s.name === n)!;
    expect(set("Y7").below).toEqual(["Y7 A", "Y7 B"]);
    expect(set("Y8").below).toEqual(["Y7 A"]);
    expect(set("Y7 B").below).toEqual(["Y7 B1"]);
    expect([set("Y8").number, set("Y7 B").number, set("Y7 B1").number]).toEqual([25, 10, 5]);
    expect(r.warnings).toContain("Problem in line 3: Group name Y8 is taken for a year - please consider another name!");
    expect(r.dataWarnings).toEqual(["Year Y7 is already in FET data.", "Group name Y7 A is already in FET data (in the same or in another year)."]);
    expect(r.notes).toEqual(["1 years added. Please check years form.", "2 groups added. Please check groups form.", "1 subgroups added. Please check subgroups form."]);
  });
});

describe("activities", () => {
  const fields = { students: { column: 0 }, subject: { column: 1 }, teachers: { column: 2 }, activityTags: { column: 3 }, totalDuration: { column: 4 }, splitDuration: { column: 5 }, minDays: { column: 6 }, minDaysWeight: { column: 7 }, minDaysConsecutive: { column: 8 }, comments: { column: 9 } } as const;
  it("adds new names, single and split activities with min days, from ids past the largest", () => {
    const m = fresh();
    const r = run(m, {
      kind: "activities",
      text: '"Students Sets","Subject","Teachers","Activity Tags","Total Duration","Split Duration","Min Days","Weight","Consecutive","Comments"\n"Y7","Art","Cat+Ann","Lab",2,"",,,,"c"\n"Y7 A","Maths|Art","Ann|Bob","",3,"1+2",1,90.5,yes,""\n"Y7","Art","Ann","",1,"",,,,""\n',
      fields,
    });
    expect(m.teachers.map((t) => t.name)).toEqual(["Ann", "Bob", "Cat"]);
    expect(m.subjects.map((t) => t.name)).toEqual(["Maths", "Art"]);
    expect(m.activityTags.map((t) => t.name)).toEqual(["Lab"]);
    const a = m.activities.slice(1).map((x) => [x.id, x.groupId, x.subject, x.teachers, x.tags, x.duration, x.totalDuration, x.comments]);
    expect(a).toEqual([
      [6, 6, "Art", ["Cat", "Ann"], ["Lab"], 1, 2, "c"],
      [7, 6, "Art", ["Cat", "Ann"], ["Lab"], 1, 2, "c"],
      [8, 8, "Maths", ["Ann"], [], 1, 3, ""],
      [9, 8, "Art", ["Bob"], [], 2, 3, ""],
      [10, 0, "Art", ["Ann"], [], 1, 1, ""],
    ]);
    expect(m.timeConstraints.slice(2).map((c) => [c.type, c.weight, c.values])).toEqual([["MinDaysBetweenActivities", 90.5, { ConsecutiveIfSameDay: true, ActivityIds: [8, 9], MinDays: 1 }]]);
    expect(r.dataWarnings).toEqual(["Teacher Cat will be added.", "Subject Art will be added.", "Activity Tag Lab will be added."]);
    expect(r.notes).toEqual([
      "3 container activities (5 total activities) added. Please check activities form.",
      "Notes:",
      "1 teachers added. Please check teachers form.",
      "1 subjects added. Please check subjects form.",
      "1 activity tags added. Please check activity tags form.",
    ]);
  });
  it("skips lines whose durations don't agree, and refuses unknown students sets", () => {
    const n = fresh();
    const s = run(n, { kind: "activities", text: "a,b,c,d,e,f,g,h,i,j\nY7,Maths,Ann,,3,1+1,1,95,no,\nY7,Maths,Ann,,2,,1,101,no,\nY7,Maths,Ann,,2,,1,95,maybe,\n", fields });
    expect(s.warnings).toEqual([
      "Skipped line 2: Fields 'Split Duration' and 'Total Duration' do not have the same value.",
      "   Line 2 is: Y7,Maths,Ann,,3,1+1,1,95,no,",
      "Skipped line 3: Field 'Min Days Weight' contains an invalid number (double) value.",
      "   Line 3 is: Y7,Maths,Ann,,2,,1,101,no,",
      "Skipped line 4: Field 'Min Days Consecutive' contains an unknown value.",
      "   Line 4 is: Y7,Maths,Ann,,2,,1,95,maybe,",
    ]);
    const u = importCsv(fresh(), { kind: "activities", text: "a,b,c,d,e,f,g,h,i,j\nY9+Y7,Maths,Ann,,1,,,,,\n", separator: ",", quote: "", head: true, fields });
    expect(u).toMatch(/^FET can't import activities, because FET needs to know the structure of the students sets/);
    expect(u).toContain("Students set Y9 doesn't exist. You must add (or import) years, groups and subgroups first.");
  });
});

describe("teachers' not available times", () => {
  it("replaces them, with preferred times for weights below 100", () => {
    const m = fresh();
    const r = run(m, { kind: "teacherNotAvailable", text: '"Teacher Name","Hour","Mon","Tue","Comments"\n"Ann","1",100,50,"x"\n"Ann","2",,50,""\n"Bob","1",,,""\n"Bob","2",,,""\n' });
    const c = m.timeConstraints.slice(1);
    expect(c.map((x) => [x.type, x.weight, x.values])).toEqual([
      ["TeacherNotAvailableTimes", 100, { Teacher: "Ann", Slots: [{ day: 0, hour: 0 }] }],
      ["ActivitiesPreferredTimeSlots", 50, { Teacher: "Ann", Students: "", Subject: "", ActivityTag: "", Duration: 1, Slots: [{ day: 0, hour: 0 }, { day: 0, hour: 1 }] }],
    ]);
    // FET joins each line's comment with a space, an empty one too.
    expect(c[0].comments).toBe("x ");
    expect(r.notes[0]).toBe("There were removed 1 'teacher - not available' constraints.");
    expect(r.warnings).toEqual([
      "From the current FET data will be deleted 1 constraints 'teacher - not available'.",
      "From the current FET data will be deleted 0 constraints 'activities - preferred times', which (constraints) have only the teacher specified (while the other parameters: subject, activity tag, students set, and duration, are not specified in these constraints).",
      "In the FET data there will be 1 new constraints 'teacher - not available', added from the CSV file.",
      "1 teachers will get 'activities - preferred times' constraints from the CSV file.",
    ]);
  });
});

describe("FET's smaller rules", () => {
  const fields = { students: { column: 0 }, subject: { column: 1 }, teachers: { column: 2 }, activityTags: { column: 3 }, totalDuration: { column: 4 }, splitDuration: { column: 5 }, minDays: { column: 6 }, minDaysWeight: { column: 7 }, minDaysConsecutive: { column: 8 }, comments: { column: 9 } } as const;
  it("takes its heading with one more character, such as a trailing comma", () => {
    const d = detect("teachers", "Teacher,Comments,\n");
    expect(typeof d !== "string" && d.known?.head).toBe(true);
  });
  it("gives an empty weight 95 and reads 't' as true", () => {
    const m = fresh();
    run(m, { kind: "activities", text: "a,b,c,d,e,f,g,h,i,j\nY7,Maths,Ann,,2,,2,,t,\n", fields });
    expect(m.timeConstraints.at(-1)!.weight).toBe(95);
    expect(m.timeConstraints.at(-1)!.values.ConsecutiveIfSameDay).toBe(true);
  });
  it("makes an unknown 'consecutive' value given for every line true, with FET's warning", () => {
    const m = fresh();
    const r = run(m, { kind: "activities", text: "a,b,c,d,e,f,g,h,i,j\nY7,Maths,Ann,,2,,1,95,,\n", fields: { ...fields, minDaysConsecutive: { value: "maybe" } } });
    expect(m.timeConstraints.at(-1)!.values.ConsecutiveIfSameDay).toBe(true);
    expect(r.notes[2]).toBe("Warning: found tags for the 'consecutive' field of min days which are not a valid Boolean value (1, 0, yes, no, y, n, true, false, t, f) - making them true");
  });
  it("adds a building only once, also when it is there already", () => {
    const m = fresh();
    run(m, { kind: "rooms", text: "R1,Main\n", head: false, fields: { room: { column: 0 }, building: { column: 1 }, roomCapacity: { value: "5" } } });
    run(m, { kind: "rooms", text: "R2,Main\n", head: false, fields: { room: { column: 0 }, building: { column: 1 }, roomCapacity: { value: "5" } } });
    expect(m.buildings.map((b) => b.name)).toEqual(["Main"]);
  });
  it("passes over a group whose name is a subgroup's", () => {
    const m = fresh();
    run(m, { kind: "students", text: "Y7,0,Y7 A,0,S1,0\nY8,0,S1,0,,\n", head: false, fields: { year: { column: 0 }, yearStudents: { column: 1 }, group: { column: 2 }, groupStudents: { column: 3 }, subgroup: { column: 4 }, subgroupStudents: { column: 5 } } });
    expect(m.studentsSets.find((s) => s.name === "Y8")!.below).toEqual([]);
    expect(m.studentsSets.filter((s) => s.name === "S1").map((s) => s.level)).toEqual([2]);
  });
  it("reads a teacher's comments from column hours + 3, and keeps inactive preferred times", () => {
    const m = fresh();
    m.hours.push({ name: "3", longName: "" });
    m.timeConstraints.push({ type: "ActivitiesPreferredTimeSlots", weight: 50, active: false, comments: "", values: { Teacher: "Ann", Students: "", Subject: "", ActivityTag: "", Duration: 0, Slots: [] } });
    run(m, { kind: "teacherNotAvailable", text: '"Teacher Name","Hour","Mon","Tue","Comments"\n"Ann","1",100,,"x"\n' });
    expect(m.timeConstraints.filter((c) => c.type === "ActivitiesPreferredTimeSlots").length).toBe(1);
    expect(m.timeConstraints.find((c) => c.type === "TeacherNotAvailableTimes" && c.values.Teacher === "Ann")!.comments).toBe("");
  });
});

describe("the edit and its preview", () => {
  config.devSignIn = true;
  const data = makeData(openDb(":memory:", path.resolve(import.meta.dirname, "../drizzle")));
  const app = makeApp(data);
  it("refuses a file that adds nothing, and keeps the history without the file's text", async () => {
    const edit: Edit = { op: "importCsv", kind: "subjects", file: "s.csv", text: '"Subject","Comments"\n"Maths",""\n', separator: ",", quote: '"', head: true, fields: { subject: { column: 0 }, comments: { column: 1 } } };
    const a = applyEdit(fresh(), edit);
    expect(a.ok ? "" : a.refusal).toBe("Nothing was imported.\n0 subjects added. Please check subjects form.");
    const b = applyEdit(fresh(), { ...edit, text: edit.op === "importCsv" ? edit.text + '"Art",""\n' : "" });
    expect(b.ok && b.model.subjects.map((s) => s.name)).toEqual(["Maths", "Art"]);

    const cookie = `fet_session=${data.signInDev("import@example.org", "Eye Em").token}`;
    const call = (method: string, url: string, body?: string, type = "application/json") =>
      app.request("/api/v1" + url, { method, headers: { Cookie: cookie, Origin: "http://localhost", Host: "localhost", "Content-Type": type }, body });
    const org = (await (await call("GET", "/me")).json()).orgs[0].id;
    const tt = (await (await call("POST", `/orgs/${org}/timetables?name=t.fet`, FET, "application/octet-stream")).json()).id;
    const good = { ...edit, text: edit.text + '"Art",""\n' };
    const p = (await (await call("POST", `/orgs/${org}/timetables/${tt}/edits/preview`, JSON.stringify({ edit: good }))).json()) as { takes: { imported: ImportResult } };
    expect(p.takes.imported.notes).toEqual(["1 subjects added. Please check subjects form."]);
    expect((await call("POST", `/orgs/${org}/timetables/${tt}/edits`, JSON.stringify({ edit: good }))).status).toBe(201);
    const revs = (await (await call("GET", `/orgs/${org}/timetables/${tt}/revisions`)).json()) as { edit: Record<string, unknown> }[];
    const last = revs.find((r) => r.edit.op === "importCsv")!;
    expect(last.edit.text).toBeUndefined();
    expect(last.edit.lines).toBe(3);
  });
});

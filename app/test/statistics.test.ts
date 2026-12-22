// FET's statistics (src/translator/statistics.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { emptyModel, type Activity, type StudentsSet } from "../src/translator/model.js";
import { studentsStats, subjectStats, teacherStats } from "../src/translator/statistics.js";

const set = (name: string, level: 0 | 1 | 2, below: string[] = []): StudentsSet => ({ name, level, below, longName: "", code: "", comments: "", number: 0, categories: [], permanent: false, separator: " " });
let id = 0;
const act = (students: string[], duration: number, more: Partial<Activity> = {}): Activity => ({ id: ++id, groupId: 0, teachers: ["T"], subject: "M", tags: [], students, duration, totalDuration: duration, number: null, active: true, comments: "", ...more });

// Year Y with groups G1 (S1, S2) and G2 (S1, S3): S1 is one subgroup in both groups, as FET allows.
const m = emptyModel();
m.years = ["Y"];
m.studentsSets = [set("Y", 0, ["G1", "G2"]), set("G1", 1, ["S1", "S2"]), set("S1", 2), set("S2", 2), set("G2", 1, ["S1", "S3"]), set("S3", 2)];
m.teachers = [{ name: "T", longName: "", code: "", comments: "", behavior: "", target: 5, qualified: [] }, { name: "U", longName: "", code: "", comments: "", behavior: "", target: 0, qualified: [] }];
m.subjects = [{ name: "M", longName: "", code: "", comments: "" }, { name: "E", longName: "", code: "", comments: "" }];
m.activities = [act(["Y"], 1), act(["G1"], 2), act(["G2"], 1), act(["S3"], 1), act(["S1"], 3, { active: false }), act(["S2"], 2, { subject: "E", teachers: ["T", "U"] })];

describe("FET's statistics", () => {
  it("counts students as StudentsStatisticsForm's four phases do, a shared subgroup bringing each group's lessons to the other", () => {
    expect(studentsStats(m).map((s) => [s.name, s.level, s.activities, s.hours])).toEqual([
      ["Y", 0, 5, 7],
      ["G1", 1, 4, 6],
      ["S1", 2, 3, 4],
      ["S2", 2, 3, 5],
      ["G2", 1, 4, 5],
      ["S3", 2, 3, 3],
    ]);
  });

  it("counts teachers' and subjects' active lessons and hours, with each teacher's target", () => {
    expect(teacherStats(m)).toEqual([
      { name: "T", activities: 5, hours: 7, target: 5 },
      { name: "U", activities: 1, hours: 2, target: 0 },
    ]);
    expect(subjectStats(m)).toEqual([
      { name: "M", activities: 4, hours: 5 },
      { name: "E", activities: 1, hours: 2 },
    ]);
  });
});

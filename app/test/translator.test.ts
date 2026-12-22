// Unit tests of the translator on small made-up files. The full checks against FET itself are scripts/w1-check.ts.
import { describe, expect, it } from "vitest";
import { contextOf, longDescription, shortDescription } from "../src/translator/describe.js";
import { fetNumber, toDouble, toInt } from "../src/translator/numbers.js";
import { readFet } from "../src/translator/read.js";
import { readActivitiesXml, readSeeds } from "../src/translator/results.js";
import { writeFet } from "../src/translator/write.js";

const el = (tag: string, ...inside: (string | number)[]) => `<${tag}>${inside.join("")}</${tag}>`;

/** A small made-up timetable, written by hand the way FET writes it. */
function sample(constraints = "", version = "7.14.1") {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="${version}">` +
    el("Mode", "Official") + el("Institution_Name", "Made-up school") + el("Comments", "") +
    el("Days_List", el("Number_of_Days", 2), el("Day", el("Name", "Mon")), el("Day", el("Name", "Tue"))) +
    el("Hours_List", el("Number_of_Hours", 3), ...[1, 2, 3].map((h) => el("Hour", el("Name", `P${h}`)))) +
    el("Subjects_List", el("Subject", el("Name", "Maths")), el("Subject", el("Name", "Art &amp; Design"))) +
    el("Teachers_List", el("Teacher", el("Name", "T1"), el("Qualified_Subjects", el("Qualified_Subject", "Maths")))) +
    el("Students_List", el("Year", el("Name", "Y7"), el("Number_of_Students", 30), el("Group", el("Name", "Y7a"), el("Subgroup", el("Name", "Y7a1")))),
      el("Year", el("Name", "Y8"), el("Group", el("Name", "Y7a")))) +
    el("Activities_List",
      el("Activity", el("Teacher", "T1"), el("Subject", "Maths"), el("Students", "Y7"), el("Duration", 1), el("Total_Duration", 2), el("Id", 1), el("Activity_Group_Id", 1), el("Active", "true"), el("Comments", "")),
      el("Activity", el("Teacher", "T1"), el("Subject", "Maths"), el("Students", "Y7"), el("Duration", 1), el("Total_Duration", 2), el("Id", 2), el("Activity_Group_Id", 1), el("Active", "true"), el("Comments", ""))) +
    el("Rooms_List", el("Room", el("Name", "R1"), el("Capacity", 30))) +
    el("Time_Constraints_List", el("ConstraintBasicCompulsoryTime", el("Weight_Percentage", 100)), constraints) +
    el("Space_Constraints_List", el("ConstraintBasicCompulsorySpace", el("Weight_Percentage", 100))) +
    "</fet>\n";
}

describe("numbers", () => {
  it("formats like CustomFETString::number", () => {
    expect(fetNumber(100)).toBe("100");
    expect(fetNumber(55.5)).toBe("55.5");
    expect(fetNumber(0.0078125)).toBe("0.007813");
    expect(fetNumber(-0.0000001)).toBe("0");
    expect(fetNumber(1e300).length).toBe(301);
  });
  it("reads whole numbers like QString::toInt", () => {
    expect(toInt(" 42\n")).toBe(42);
    expect(toInt("5.0")).toBe(0);
    expect(toInt("1,000")).toBe(0);
    expect(toInt("99999999999")).toBe(0);
  });
  it("reads weights like customFETStrToDouble", () => {
    expect(toDouble("1,000")).toBe(1000);
    expect(toDouble("1,5")).toBe(0);
    expect(toDouble(".5")).toBe(0.5);
    expect(toDouble("inf")).toBeNull();
    expect(toDouble("1e999")).toBeNull();
  });
});

describe("reading and writing", () => {
  it("reads a file and writes it as FET does", () => {
    const r = readFet(sample());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.model.subjects.map((s) => s.name)).toEqual(["Maths", "Art & Design"]);
    // A group in two years is one set.
    expect(r.model.studentsSets.map((s) => s.name)).toEqual(["Y7", "Y7a", "Y7a1", "Y8"]);
    expect(r.model.studentsSets.find((s) => s.name === "Y8")!.below).toEqual(["Y7a"]);
    const out = writeFet(r.model);
    expect(out.startsWith('\ufeff<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1">\n  <Mode>Official</Mode>\n')).toBe(true);
    expect(out).toContain("<Name>Art &amp; Design</Name>");
    expect(out.split("<Year>").length - 1).toBe(2);
    expect(out.split("<Name>Y7a</Name>").length - 1).toBe(2);
    // Writing what was written and read gives the same again.
    const again = readFet(out);
    expect(again.ok && writeFet(again.model)).toBe(out);
  });

  it("says that a file is newer than FET only if it is", () => {
    for (const [version, newer] of [["7.14.0", false], ["7.14.1", false], ["7.14.2", true], ["7.15.0", true], ["8.0.0", true]] as const) {
      const r = readFet(sample("", version));
      expect(r.messages.some((m) => m.text.includes(`Your FET version: 7.14.1, file version: ${version}`)), version).toBe(newer);
    }
  });

  it("refuses what FET refuses, with FET's message and position", () => {
    const r = readFet(sample().replace(el("Id", 2), el("Id", 1)));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(/^Could not read file - XML parse error at line \d+, column \d+:\nId is incorrect \(already existing\)$/);
  });

  it("refuses a document type declaration, so no entity can be declared", () => {
    const r = readFet(sample().replace("<fet", '<!DOCTYPE fet [<!ENTITY x "y">]>\n<fet'));
    expect(r.ok).toBe(false);
  });

  it("gives FET's notes on old files and unknown tags", () => {
    const r = readFet(sample("<Mystery/>", "5.10.0"));
    expect(r.ok).toBe(true);
    expect(r.messages.map((m) => m.title)).toEqual(["FET information", "FET information"]);
    expect(r.messages[1].text).toContain("Mystery");
  });

  it("drops a duplicate constraint and says so, as addTimeConstraint does", () => {
    const md = el("ConstraintMinDaysBetweenActivities", el("Weight_Percentage", 95), el("Consecutive_If_Same_Day", "true"), el("Number_of_Activities", 2), el("Activity_Id", 1), el("Activity_Id", 2), el("MinDays", 1));
    const r = readFet(sample(md + md));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.model.timeConstraints.map((c) => c.type)).toEqual(["BasicCompulsoryTime", "MinDaysBetweenActivities"]);
    expect(r.messages.at(-1)!.text).toMatch(/not added - must be a duplicate$/);
    const ctx = contextOf(r.model);
    expect(shortDescription(ctx, r.model.timeConstraints[1])).toBe("Min days between activities, WP:95%, NA:2, Id:1, Id:2, mD:1, CSD:yes");
    expect(longDescription(ctx, r.model.timeConstraints[1])).toContain("Weight (percentage)=95%");
  });
});

describe("results", () => {
  it("reads the place of each activity", () => {
    const xml = '\ufeff<?xml version="1.0" encoding="UTF-8"?>\n<Activities_Timetable>\n  <Activity>\n    <Id>1</Id>\n    <Day>Tue</Day>\n    <Hour>P2</Hour>\n    <Room>R1</Room>\n  </Activity>\n  <Activity>\n    <Id>2</Id>\n    <Day></Day>\n    <Hour></Hour>\n    <Room></Room>\n  </Activity>\n</Activities_Timetable>\n';
    const days = [{ name: "Mon", longName: "" }, { name: "Tue", longName: "" }];
    const hours = [1, 2, 3].map((h) => ({ name: `P${h}`, longName: "" }));
    expect(readActivitiesXml(xml, { days, hours })).toEqual([
      { activityId: 1, day: 1, hour: 1, room: "R1", realRooms: [] },
      { activityId: 2, day: null, hour: null, room: "", realRooms: [] },
    ]);
    expect(readSeeds("s10=1, s11=2, s12=3,\n\ts20=4, s21=5, s22=6.")).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

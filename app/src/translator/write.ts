// Writes a .fet file as FET 7.14.1's Rules::write does, byte for byte (src/engine/rules.cpp; tools/schema/model.py, Rules.write).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel, FieldValue, NamePair, Slot, StudentsSet } from "./model.js";
import { fetWeight } from "./numbers.js";
import { TYPES, type FieldDef } from "./schema.js";

function protect(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/>/g, "&gt;").replace(/</g, "&lt;").replace(/'/g, "&apos;");
}

export function writeFet(m: FetModel): string {
  const out: string[] = ['\ufeff<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1">\n'];
  const pad = (depth: number) => "  ".repeat(depth);
  const line = (depth: number, tag: string, value: string | number | boolean) => {
    const v = value === true ? "true" : value === false ? "false" : protect(String(value));
    out.push(`${pad(depth)}<${tag}>${v}</${tag}>\n`);
  };
  const mark = (depth: number, tag: string) => out.push(`${pad(depth)}<${tag}>\n`);
  const names = (depth: number, d: { name: string; longName: string; code: string }) => {
    line(depth, "Name", d.name);
    line(depth, "Long_Name", d.longName);
    line(depth, "Code", d.code);
  };
  const times = (tag: string, count: string, item: string, rows: NamePair[]) => {
    mark(1, tag);
    line(2, count, rows.length);
    for (const r of rows) {
      mark(2, item);
      line(3, "Name", r.name);
      line(3, "Long_Name", r.longName);
      mark(2, "/" + item);
    }
    mark(1, "/" + tag);
  };
  const ma = m.mode === "Mornings_Afternoons";
  line(1, "Mode", m.mode);
  line(1, "Institution_Name", m.institution);
  line(1, "Comments", m.comments);
  if (m.mode === "Terms") {
    line(1, "Number_of_Terms", m.terms);
    line(1, "Number_of_Days_Per_Term", m.daysPerTerm);
  }
  times("Days_List", "Number_of_Days", "Day", m.days);
  if (ma) times("Real_Days_List", "Number_of_Real_Days", "Real_Day", m.realDays ?? []);
  times("Hours_List", "Number_of_Hours", "Hour", m.hours);
  if (ma) times("Real_Hours_List", "Number_of_Real_Hours", "Real_Hour", m.realHours ?? []);

  const items = <T extends { name: string; longName: string; code: string; comments: string }>(tag: string, item: string, rows: T[], middle?: (d: T) => void) => {
    mark(1, tag);
    for (const d of rows) {
      mark(2, item);
      names(3, d);
      if (middle) middle(d);
      line(3, "Comments", d.comments);
      mark(2, "/" + item);
    }
    mark(1, "/" + tag);
  };

  items("Subjects_List", "Subject", m.subjects);
  items("Activity_Tags_List", "Activity_Tag", m.activityTags, (d) => line(3, "Printable", d.printable));
  items("Teachers_List", "Teacher", m.teachers, (d) => {
    if (ma) line(3, "Mornings_Afternoons_Behavior", d.behavior);
    line(3, "Target_Number_of_Hours", d.target);
    mark(3, "Qualified_Subjects");
    for (const s of d.qualified) line(4, "Qualified_Subject", s);
    mark(3, "/Qualified_Subjects");
  });

  const sets = new Map(m.studentsSets.map((s) => [s.name, s]));
  const students = (s: StudentsSet) => {
    const level = s.level;
    const tag = ["Year", "Group", "Subgroup"][level];
    mark(2 + level, tag);
    names(3 + level, s);
    line(3 + level, "Number_of_Students", s.number);
    line(3 + level, "Comments", s.comments);
    if (level === 0) {
      out.push("      <!-- The information regarding categories, divisions of each category, and separator is only used in the divide year automatically by categories dialog. -->\n");
      line(3, "Number_of_Categories", s.categories.length);
      for (const c of s.categories) {
        mark(3, "Category");
        line(4, "Number_of_Divisions", c.length);
        for (const d of c) line(4, "Division", d);
        mark(3, "/Category");
      }
      line(3, "First_Category_Is_Permanent", s.permanent);
      line(3, "Separator", s.separator);
    }
    for (const b of s.below) students(sets.get(b)!);
    mark(2 + level, "/" + tag);
  };
  mark(1, "Students_List");
  for (const y of m.years) students(sets.get(y)!);
  mark(1, "/Students_List");

  mark(1, "Activities_List");
  for (const a of m.activities) {
    mark(2, "Activity");
    for (const t of a.teachers) line(3, "Teacher", t);
    line(3, "Subject", a.subject);
    for (const t of a.tags) line(3, "Activity_Tag", t);
    for (const t of a.students) line(3, "Students", t);
    line(3, "Duration", a.duration);
    line(3, "Total_Duration", a.totalDuration);
    line(3, "Id", a.id);
    line(3, "Activity_Group_Id", a.groupId);
    if (a.number !== null) line(3, "Number_of_Students", a.number);
    line(3, "Active", a.active);
    line(3, "Comments", a.comments);
    mark(2, "/Activity");
  }
  mark(1, "/Activities_List");

  items("Buildings_List", "Building", m.buildings);
  items("Rooms_List", "Room", m.rooms, (d) => {
    line(3, "Building", d.building);
    line(3, "Capacity", d.capacity);
    line(3, "Virtual", d.virtual);
    if (d.virtual) {
      line(3, "Number_of_Sets_of_Real_Rooms", d.sets.length);
      for (const s of d.sets) {
        mark(3, "Set_of_Real_Rooms");
        line(4, "Number_of_Real_Rooms", s.length);
        for (const n of s) line(4, "Real_Room", n);
        mark(3, "/Set_of_Real_Rooms");
      }
    }
  });

  const dayName = (i: number) => (i >= 0 && i < m.days.length ? m.days[i].name : "");
  const hourName = (i: number) => (i >= 0 && i < m.hours.length ? m.hours[i].name : "");
  const n = m.hours.length;
  const slot = (depth: number, tag: string, s: Slot) => {
    mark(depth, tag);
    if (s.day >= 0) line(depth + 1, "Day", dayName(s.day));
    if (s.hour >= 0) line(depth + 1, "Hour", hourName(s.hour));
    mark(depth, "/" + tag);
  };
  const end = (h: number) => {
    line(3, "Interval_End_Hour", hourName(h));
    if (h >= n) out.push("      <!-- Interval_End_Hour void means the end of the day (which has no name) -->\n");
  };
  const half = (tag: string, h: number) => {
    line(3, tag, h >= n ? "Afternoon" : "Morning");
    out.push("      <!-- Morning or Afternoon -->\n");
    return h >= n ? h - n : h;
  };
  const field = (f: FieldDef, v: FieldValue) => {
    const { kind, tag } = f;
    if (kind === "Int" || kind === "ActivityId") {
      if ((v as number) >= 0 || !f.skip_negative) line(3, tag, v as number);
    } else if (kind === "Duration") line(3, tag, (v as number) >= 1 ? (v as number) : "");
    else if (kind === "Day" || kind === "Hour") {
      if ((v as number) >= 0) line(3, tag, kind === "Day" ? dayName(v as number) : hourName(v as number));
    } else if (kind === "IntervalStart") line(3, tag, hourName(v as number));
    else if (kind === "IntervalEnd") end(v as number);
    else if (kind === "RealIntervalStart") line(3, tag, hourName(half("Interval_Start_Day", v as number)));
    else if (kind === "RealIntervalEnd") end(half("Interval_End_Day", v as number));
    else if (kind === "ActivityIdSet") {
      mark(3, tag);
      line(4, "Number_of_Activities", (v as number[]).length);
      for (const i of v as number[]) line(4, "Activity_Id", i);
      mark(3, "/" + tag);
    } else if (kind === "Slot") slot(3, tag, v as Slot);
    else if (Array.isArray(v)) {
      if (kind !== "RealRooms" || v.length) line(3, f.count_tag!, v.length);
      for (const i of v) {
        if (kind === "SlotSets") {
          mark(3, tag);
          line(4, "Number_of_Selected_Time_Slots", (i as Slot[]).length);
          for (const s of i as Slot[]) slot(4, "Selected_Time_Slot", s);
          mark(3, "/" + tag);
        } else if (kind === "Slots") slot(3, tag, i as Slot);
        else line(3, tag, i as string | number);
      }
    } else line(3, tag, v as string | number | boolean);
  };
  for (const [tag, rows] of [["Time_Constraints_List", m.timeConstraints], ["Space_Constraints_List", m.spaceConstraints]] as const) {
    mark(1, tag);
    for (const c of rows) {
      mark(2, "Constraint" + c.type);
      line(3, "Weight_Percentage", fetWeight(c.weight));
      for (const f of TYPES[c.type].fields) field(f, c.values[f.name]);
      line(3, "Active", c.active);
      line(3, "Comments", c.comments);
      mark(2, "/Constraint" + c.type);
    }
    mark(1, "/" + tag);
  }
  mark(1, "Timetable_Generation_Options_List");
  for (const g of m.initialOrder) {
    mark(2, "GroupActivitiesInInitialOrder");
    line(3, "Number_of_Activities", g.ids.length);
    for (const i of g.ids) line(3, "Activity_Id", i);
    line(3, "Active", g.active);
    line(3, "Comments", g.comments);
    mark(2, "/GroupActivitiesInInitialOrder");
  }
  mark(1, "/Timetable_Generation_Options_List");
  return out.join("") + "</fet>\n";
}

// The layout of FET's CSV files as its import reads them: its fields, what each may be, how a line is split, and its guess of the
// columns from the first line (src/interface/importinterface.cpp). Shared by the import (importcsv.ts) and the upload page.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { MAX_ROOM_CAPACITY } from "./behaviours.js";

/** FET's fields (importinterface.h), in its order, which is also the order readFields checks them in. */
export const FIELDS = [
  "line",
  "year",
  "yearStudents",
  "group",
  "groupStudents",
  "subgroup",
  "subgroupStudents",
  "subject",
  "activityTag",
  "teacher",
  "building",
  "room",
  "roomCapacity",
  "activityTags",
  "students",
  "teachers",
  "totalDuration",
  "splitDuration",
  "minDays",
  "minDaysWeight",
  "minDaysConsecutive",
  "comments",
] as const;
export type Field = (typeof FIELDS)[number];

/** Import::prearrangement's names, used in FET's messages. */
export const FIELD_NAMES: Record<Field, string> = {
  line: "Line",
  year: "Year",
  yearStudents: "Number of Students per Year",
  group: "Group",
  groupStudents: "Number of Students per Group",
  subgroup: "Subgroup",
  subgroupStudents: "Number of Students per Subgroup",
  subject: "Subject",
  activityTag: "Activity Tag",
  teacher: "Teacher",
  building: "Building",
  room: "Room Name",
  roomCapacity: "Room Capacity",
  activityTags: "Activity Tags",
  students: "Students Sets",
  teachers: "Teachers",
  totalDuration: "Total Duration",
  splitDuration: "Split Duration",
  minDays: "Min Days",
  minDaysWeight: "Min Days Weight",
  minDaysConsecutive: "Min Days Consecutive",
  comments: "Comments",
};

export type CsvKind = "activityTags" | "rooms" | "subjects" | "teachers" | "students" | "activities" | "teacherNotAvailable";

/** The fields each import asks about (Import::importCSV...: those set to IMPORT_DEFAULT_ITEM). */
export const KIND_FIELDS: Record<Exclude<CsvKind, "teacherNotAvailable">, Field[]> = {
  activityTags: ["activityTag", "comments"],
  rooms: ["building", "room", "roomCapacity", "comments"],
  subjects: ["subject", "comments"],
  teachers: ["teacher", "comments"],
  students: ["year", "yearStudents", "group", "groupStudents", "subgroup", "subgroupStudents", "comments"],
  activities: ["activityTags", "students", "teachers", "subject", "totalDuration", "splitDuration", "minDays", "minDaysWeight", "minDaysConsecutive", "comments"],
};

/** Where a field comes from: a column of the file (from 0), a value for every line, or nothing ("skip"). */
export type Choice = { column: number } | { value: string } | "skip";

/**
 * What ChooseFieldsDialog lets each field be: "skip" (its first radio button), a column, a text, or a number (its spin box). The
 * names and numbers of students and a room's capacity can't be skipped; subject and activity tag names can only come from a column.
 */
export const FIELD_OPTIONS: Record<Field, { skip: boolean; text: boolean; number: { min: number; max: number; initial: number } | null; initialText: string }> = (() => {
  const o = {} as Record<Field, { skip: boolean; text: boolean; number: { min: number; max: number; initial: number } | null; initialText: string }>;
  for (const f of FIELDS) o[f] = { skip: true, text: true, number: null, initialText: "Please modify this text." };
  for (const f of ["year", "teacher"] as Field[]) o[f].skip = false;
  for (const f of ["yearStudents", "groupStudents", "subgroupStudents"] as Field[]) Object.assign(o[f], { skip: false, text: false, number: { min: 0, max: 30000, initial: 0 } });
  Object.assign(o.roomCapacity, { skip: false, text: false, number: { min: 0, max: MAX_ROOM_CAPACITY, initial: MAX_ROOM_CAPACITY } });
  Object.assign(o.subject, { skip: false, text: false });
  Object.assign(o.activityTag, { skip: false, text: false });
  o.room.text = false;
  for (const [f, t] of [["totalDuration", "1"], ["splitDuration", "1"], ["minDays", "1"], ["minDaysWeight", "95"], ["minDaysConsecutive", "1"]] as [Field, string][]) Object.assign(o[f], { skip: false, initialText: t });
  return o;
})();

export interface CsvImport {
  kind: CsvKind;
  text: string;
  /** One character, or "" for none (the whole line is one field). */
  separator: string;
  /** One character, or "" for none. */
  quote: string;
  /** The first line is the heading, not imported. */
  head: boolean;
  /** For each of the kind's fields; a field left out is "skip" where it may be, else an error. */
  fields: Partial<Record<Field, Choice>>;
}

/** The file's lines as QTextStream::readLine gives them: a byte order mark dropped, "\n" or "\r\n" ending each. */
export function linesOf(text: string): string[] {
  const t = text.startsWith("\uFEFF") ? text.slice(1) : text;
  if (t === "") return [];
  const lines = t.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Import::csvLine2StringList and the loop in readFields: fields separated by `sep`, a field starting with `quote` running to the
 * quote before a separator (a doubled quote is one quote). `warn` gets "separator" for a lone quote inside a quoted field and
 * "closing" for a quoted field not closed.
 */
export function splitLine(line: string, quote: string, sep: string, warn: (kind: "separator" | "closing") => void = () => {}): string[] {
  const fields: string[] = [];
  let i = 0;
  const n = line.length;
  while (i < n) {
    let tmp = "";
    let found = false;
    if (quote !== "" && line[i] === quote) {
      i++;
      while (!found && n - i > 1) {
        if (line[i] !== quote) tmp += line[i];
        else if (sep !== "" && line[i + 1] === sep) {
          found = true;
          i++;
        } else if (line[i + 1] === quote) {
          tmp += quote;
          i++;
        } else warn("separator");
        i++;
      }
      if (!found && n - i === 1) {
        if (line[i] !== quote) {
          warn("closing");
          tmp += line[i];
        }
        i++;
      }
    } else {
      while (!found && i < n) {
        if (sep === "" || line[i] !== sep) tmp += line[i];
        else found = true;
        i++;
      }
    }
    fields.push(tmp);
    if (found && i >= n) fields.push("");
  }
  return fields;
}

/** FET's headings, which Import::getFileSeparatorFieldsAndHead recognises, with or without double quotes, to skip its dialogs. */
const HEADINGS: Record<Exclude<CsvKind, "teacherNotAvailable">, [string[], Partial<Record<Field, number>>]> = {
  activityTags: [["Activity Tag", "Comments"], { activityTag: 0, comments: 1 }],
  rooms: [["Room", "Room Capacity", "Building", "Comments"], { building: 2, room: 0, roomCapacity: 1, comments: 3 }],
  teachers: [["Teacher", "Comments"], { teacher: 0, comments: 1 }],
  subjects: [["Subject", "Comments"], { subject: 0, comments: 1 }],
  students: [
    ["Year", "Number of Students per Year", "Group", "Number of Students per Group", "Subgroup", "Number of Students per Subgroup", "Comments"],
    { year: 0, yearStudents: 1, group: 2, groupStudents: 3, subgroup: 4, subgroupStudents: 5, comments: 6 },
  ],
  activities: [
    ["Students Sets", "Subject", "Teachers", "Activity Tags", "Total Duration", "Split Duration", "Min Days", "Weight", "Consecutive", "Comments"],
    { activityTags: 3, subject: 1, students: 0, teachers: 2, totalDuration: 4, splitDuration: 5, minDays: 6, minDaysWeight: 7, minDaysConsecutive: 8, comments: 9 },
  ],
};

/** The columns of FET's own export of `kind`, as a choice for each field. */
export function fetColumns(kind: Exclude<CsvKind, "teacherNotAvailable">): Partial<Record<Field, Choice>> {
  const fields: Partial<Record<Field, Choice>> = {};
  for (const [f, c] of Object.entries(HEADINGS[kind][1])) fields[f as Field] = { column: c };
  return fields;
}

export interface Detected {
  /** FET recognised its own heading: no more questions. */
  known: { separator: string; quote: string; head: true; fields: Partial<Record<Field, Choice>> } | null;
  /** The first line, and the separators and quotes FET offers for it (every character that isn't a letter or digit, in order). */
  firstLine: string;
  separators: string[];
  quotes: string[];
}

/** Import::getFileSeparatorFieldsAndHead's checks of the first line. */
export function detect(kind: CsvKind, text: string): Detected | string {
  const line = linesOf(text)[0] ?? "";
  if (line.length <= 0) return "The first line of the file is empty. Please fix this.";
  let known: Detected["known"] = null;
  if (kind !== "teacherNotAvailable") {
    const [names] = HEADINGS[kind];
    for (const quote of ['"', ""]) {
      const h = names.map((x) => quote + x + quote).join(",");
      if (line.includes(h) && line.length <= h.length + 1 && line.length >= h.length) {
        known = { separator: ",", quote, head: true, fields: fetColumns(kind) };
        break;
      }
    }
  }
  const separators: string[] = [];
  const quotes: string[] = [];
  for (const ch of line) {
    if (/[\p{L}\p{N}]/u.test(ch)) continue;
    if (!separators.includes(ch)) separators.push(ch);
    if (!quotes.includes(ch)) quotes.push(ch);
  }
  return { known, firstLine: line, separators, quotes };
}


/** What each import adds, in FET's words (Import::getFileSeparatorFieldsAndHead's importThing). */
export const IMPORT_LABELS: Record<CsvKind, string> = {
  activityTags: "activity tags",
  rooms: "buildings and rooms",
  teachers: "teachers",
  subjects: "subjects",
  students: "years, groups and subgroups",
  activities: "activities",
  teacherNotAvailable: "teachers' not available times",
};

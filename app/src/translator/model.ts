// The data of one .fet file, as the app keeps it (docs/design/model.md). Plain JSON: it is stored whole in each revision.
// Lists are in the order of the file, since order decides FET's output and its tie-breaking.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export type Mode = "Official" | "Mornings_Afternoons" | "Block_Planning" | "Terms";
export const MODES: Mode[] = ["Official", "Mornings_Afternoons", "Block_Planning", "Terms"];

export interface NamePair {
  name: string;
  longName: string;
}

export interface Entity {
  name: string;
  longName: string;
  code: string;
  comments: string;
}

export interface ActivityTag extends Entity {
  printable: boolean;
}

export interface Teacher extends Entity {
  /** Mornings-afternoons behaviour, or "" for not set. */
  behavior: string;
  target: number;
  qualified: string[];
}

export interface Room extends Entity {
  building: string;
  capacity: number;
  virtual: boolean;
  /** Sets of real rooms, for a virtual room. */
  sets: string[][];
}

export interface StudentsSet extends Entity {
  /** 0 year, 1 group, 2 subgroup. */
  level: 0 | 1 | 2;
  number: number;
  /** Names of the groups of a year or the subgroups of a group. A group can be in several years: it is one set. */
  below: string[];
  /** Only for years: the categories and their divisions, for FET's "divide year" dialog. */
  categories: string[][];
  permanent: boolean;
  separator: string;
}

export interface Activity {
  id: number;
  groupId: number;
  teachers: string[];
  subject: string;
  tags: string[];
  students: string[];
  duration: number;
  totalDuration: number;
  /** Only a given number of students; null means the sum over its students sets. */
  number: number | null;
  active: boolean;
  comments: string;
}

export interface Slot {
  day: number;
  hour: number;
}

export type FieldValue = number | boolean | string | number[] | string[] | string[][] | Slot | Slot[] | Slot[][];

export interface Constraint {
  /** The type's name in tools/schema/schema.json, such as TeacherMaxDaysPerWeek. */
  type: string;
  /** Percent. "inf" only where FET itself makes one, from an old file. */
  weight: number | "inf";
  active: boolean;
  comments: string;
  /** The type's fields, by name, as schema.json lists them. */
  values: Record<string, FieldValue>;
}

export interface InitialOrderGroup {
  ids: number[];
  active: boolean;
  comments: string;
}

export interface FetModel {
  mode: Mode;
  institution: string;
  comments: string;
  terms: number;
  daysPerTerm: number;
  days: NamePair[];
  hours: NamePair[];
  /** Only in the mornings-afternoons mode. */
  realDays: NamePair[] | null;
  realHours: NamePair[] | null;
  subjects: Entity[];
  activityTags: ActivityTag[];
  teachers: Teacher[];
  /** Every year, group and subgroup once, in the order they were first read. */
  studentsSets: StudentsSet[];
  /** Names of the years, in order. */
  years: string[];
  activities: Activity[];
  buildings: Entity[];
  rooms: Room[];
  timeConstraints: Constraint[];
  spaceConstraints: Constraint[];
  initialOrder: InitialOrderGroup[];
}

export function emptyModel(mode: Mode = "Official"): FetModel {
  return {
    mode,
    institution: "Default institution",
    comments: "Default comments",
    terms: 5,
    daysPerTerm: 5,
    days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((l, i) => ({ name: `D${i + 1}`, longName: l })),
    hours: Array.from({ length: 12 }, (_, i) => ({ name: `H${i + 1}`, longName: `${String(i + 8).padStart(2, "0")}:00` })),
    realDays: null,
    realHours: null,
    subjects: [],
    activityTags: [],
    teachers: [],
    studentsSets: [],
    years: [],
    activities: [],
    buildings: [],
    rooms: [],
    timeConstraints: [],
    spaceConstraints: [],
    initialOrder: [],
  };
}

/** A count of what a timetable holds, for lists and summaries. */
export type Summary = ReturnType<typeof summarize>;

export function summarize(m: FetModel) {
  // Activities the file itself places: FET's "data and timetable" files lock each one with a 100% preferred starting time.
  const placed = new Set<number>();
  for (const c of m.timeConstraints) if (c.type === "ActivityPreferredStartingTime" && c.active && c.weight === 100) placed.add(c.values.ActivityId as number);
  return {
    mode: m.mode,
    days: m.days.length,
    hours: m.hours.length,
    subjects: m.subjects.length,
    teachers: m.teachers.length,
    studentsSets: m.studentsSets.length,
    years: m.years.length,
    activities: m.activities.length,
    rooms: m.rooms.length,
    buildings: m.buildings.length,
    timeConstraints: m.timeConstraints.length,
    spaceConstraints: m.spaceConstraints.length,
    placedInFile: placed.size,
  };
}

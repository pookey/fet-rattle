// FET's settings for the files it writes after generating: its HTML timetables (Settings > Timetables > HTML level, and
// "Select the data to print in the timetables", src/interface/settingsdatatoprintintimetablesform.cpp), which timetables it
// writes (timetablestowriteondiskform.cpp) and its CSV files. The app passes them to fet-cl as its options
// (src/cl/fetcl.cpp, main: the loop over the arguments), whose names and defaults these are: an option FET turns on only with
// "true" is off by default, and one it turns off only with "false" is on. `npm run check:fet-output` checks this list against
// fetcl.cpp, and that fet-cl writes the same files with every default given as without any, and different ones for each change.
// The language is FET's --language (fetlang.ts): the app reads back its files in any of them. Left out: the warnings FET shows before generating, and fet-cl's own --verbose.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

import { LANGUAGE_CHOICES } from "./fetlang.js";

export type OutputValue = boolean | number | string;

export interface OutputOption {
  /** fet-cl's option, without -- and =. */
  flag: string;
  label: string;
  /** The section of the settings it is shown in. */
  group: string;
  default: OutputValue;
  /** For an option that isn't true or false: the values it takes, with FET's words for them. */
  choices?: { value: OutputValue; label: string }[];
  /** Why it can't be changed here, if it can't. */
  fixed?: string;
}

/** FET's HTML levels (settingstimetablehtmllevelform_template.ui), shortened. */
const LEVELS = [
  "Level 0: no CSS (smallest files, no CSS file)",
  "Level 1: basic CSS (a page break after each timetable, for printing)",
  "Level 2: normal CSS (the default)",
  "Level 3: advanced CSS (style or hide subjects, tags, teachers, students and rooms)",
  "Level 4: full CSS (style each subject, tag, teacher, students set and room)",
  "Level 5: JavaScript (highlights the same subject, teacher... under the mouse)",
  "Level 6: overloaded CSS (style the cell of each subject, tag, teacher or students set)",
  "Level 7: colours (level 3 with colours)",
];

const WHY_FIXED = "Always written: the app reads it back to show the timetable.";

const GENERAL: OutputOption[] = [
  {
    flag: "language",
    group: "Language",
    label: "Language of FET's timetables and other files (FET's translations; some are partly done, and the rest is in English)",
    default: "en_US",
    choices: LANGUAGE_CHOICES,
  },
  { flag: "htmllevel", group: "Style", label: "HTML level", default: 2, choices: LEVELS.map((label, value) => ({ value, label })) },
  { flag: "embedcssinhtmlhead", group: "Style", label: "Put the CSS in the head of each page, instead of one CSS file", default: false },
  { flag: "htmlusespan", group: "Style", label: "One cell for lessons longer than an hour (span)", default: true },
  { flag: "printsubjects", group: "What the timetables show", label: "Subjects", default: true },
  { flag: "printactivitytags", group: "What the timetables show", label: "Activity tags", default: true },
  { flag: "printteachers", group: "What the timetables show", label: "Teachers", default: true },
  { flag: "printstudents", group: "What the timetables show", label: "Students", default: true },
  { flag: "printrooms", group: "What the timetables show", label: "Rooms", default: true },
  { flag: "printnotavailable", group: "What the timetables show", label: "Mark the times that aren't available with -x- (otherwise ---)", default: true },
  { flag: "printbreak", group: "What the timetables show", label: "Mark the breaks with -X- (otherwise ---)", default: true },
  { flag: "printdetailedtimetables", group: "What the timetables show", label: "Detailed years and groups timetables", default: true },
  { flag: "printdetailedteachersfreeperiodstimetables", group: "What the timetables show", label: "Detailed teachers' free periods timetables", default: true },
  { flag: "printsimultaneousactivities", group: "What the timetables show", label: "Also show the activities that must start at the same time as one shown", default: false },
  { flag: "showvirtualrooms", group: "What the timetables show", label: "Show virtual rooms", default: false },
  { flag: "sortsubgroups", group: "Layout", label: "Subgroups' timetables in alphabetical order", default: false },
  { flag: "sortactivitiesbytags", group: "Layout", label: "Several activities in a cell sorted by their activity tags", default: false },
  { flag: "dividetimeaxisbydays", group: "Layout", label: "Divide the timetables with a time axis by days", default: false },
  { flag: "duplicateverticalheaders", group: "Layout", label: "Repeat the row headings on the right of each table", default: false },
];

/** --writetimetable... (timetablestowriteondiskform.cpp). */
const WRITE: [string, string][] = [
  ["writetimetableconflicts", "The soft conflicts list"],
  ["writetimetablesstatistics", "Statistics"],
  ["writetimetablesxml", "XML timetables"],
  ["writetimetablesdayshorizontal", "Days horizontal"],
  ["writetimetablesdaysvertical", "Days vertical"],
  ["writetimetablestimehorizontal", "Time horizontal"],
  ["writetimetablestimevertical", "Time vertical"],
  ["writetimetablessubgroups", "Subgroups"],
  ["writetimetablesgroups", "Groups"],
  ["writetimetablesyears", "Years"],
  ["writetimetablesteachers", "Teachers"],
  ["writetimetablesteachersfreeperiods", "Teachers' free periods"],
  ["writetimetablesbuildings", "Buildings"],
  ["writetimetablesrooms", "Rooms"],
  ["writetimetablessubjects", "Subjects"],
  ["writetimetablesactivitytags", "Activity tags"],
  ["writetimetablesactivities", "Activities"],
];
/** The files the app reads back (src/worker/main.ts, readResult): FET's soft conflicts list and its activities XML, which it
 * writes only with the XML and the activities timetables on (TimetableExport::writeSimulationResults). */
const NEEDED = new Set(["writetimetableconflicts", "writetimetablesxml", "writetimetablesactivities"]);

const CSV: OutputOption[] = [
  { flag: "firstlineisheadingcsv", group: "CSV files", label: "The first line is a heading", default: true },
  {
    flag: "quotescsv",
    group: "CSV files",
    label: "Quotes",
    default: "doublequotes",
    choices: [
      { value: "doublequotes", label: "Double quotes" },
      { value: "singlequotes", label: "Single quotes" },
      { value: "none", label: "None" },
    ],
  },
  {
    flag: "fieldseparatorcsv",
    group: "CSV files",
    label: "Between fields",
    default: "comma",
    choices: [
      { value: "comma", label: "Comma" },
      { value: "semicolon", label: "Semicolon" },
      { value: "verticalbar", label: "Vertical bar" },
    ],
  },
];

/** "Space versus new line" and "Write comments in days horizontal/vertical" (settingsdatatoprintintimetablesform). */
const SEPARATE: [string, string][] = [
  ["separatedaysnamelongnamebybreak", "Days' names and long names"],
  ["separatehoursnamelongnamebybreak", "Hours' names and long names"],
  ["separatesubjectsnamelongnamecodebybreak", "Subjects' names, long names and codes"],
  ["separateactivitytagsnamelongnamecodebybreak", "Activity tags' names, long names and codes"],
  ["separateteachersnamelongnamecodebybreak", "Teachers' names, long names and codes"],
  ["separatestudentsnamelongnamecodebybreak", "Students sets' names, long names and codes"],
  ["separatebuildingsnamelongnamecodebybreak", "Buildings' names, long names and codes"],
  ["separateroomsnamelongnamecodebybreak", "Rooms' names, long names and codes"],
];
const COMMENTS: [string, string][] = [
  ["printsubjectscomments", "Subjects"],
  ["printactivitytagscomments", "Activity tags"],
  ["printteacherscomments", "Teachers"],
  ["printsubgroupscomments", "Subgroups"],
  ["printgroupscomments", "Groups"],
  ["printyearscomments", "Years"],
  ["printbuildingscomments", "Buildings"],
  ["printroomscomments", "Rooms"],
];

/** The timetables with their own choice of what to print, in the order of FET's tabs 4 to 21. */
export const TABLES: { prefix: string; label: string }[] = [];
for (const [what, label] of [
  ["subgroups", "Subgroups"],
  ["groups", "Groups"],
  ["years", "Years"],
  ["teachers", "Teachers"],
  ["rooms", "Rooms"],
  ["buildings", "Buildings"],
  ["subjects", "Subjects"],
  ["activitytags", "Activity tags"],
  ["activities", "Activities"],
])
  for (const [axis, axisLabel] of [
    ["dayshv", "days horizontal and vertical"],
    ["timehv", "time horizontal and vertical"],
  ])
    TABLES.push({ prefix: what + axis, label: `${label} timetables, ${axisLabel}` });

/** The 25 choices of each of those (--subgroupsdayshvprintdaysnames and so on): names of days, hours, subjects, activity tags,
 * teachers, students and rooms on by default; long names, codes and legends off. */
const PER_TABLE: [string, string, boolean][] = [
  ["printdaysnames", "Days names", true],
  ["printdayslongnames", "Days long names", false],
  ["printhoursnames", "Hours names", true],
  ["printhourslongnames", "Hours long names", false],
  ["printsubjectsnames", "Subjects names", true],
  ["printsubjectslongnames", "Subjects long names", false],
  ["printsubjectscodes", "Subjects codes", false],
  ["printactivitytagsnames", "Activity tags names", true],
  ["printactivitytagslongnames", "Activity tags long names", false],
  ["printactivitytagscodes", "Activity tags codes", false],
  ["printteachersnames", "Teachers names", true],
  ["printteacherslongnames", "Teachers long names", false],
  ["printteacherscodes", "Teachers codes", false],
  ["printstudentsnames", "Students names", true],
  ["printstudentslongnames", "Students long names", false],
  ["printstudentscodes", "Students codes", false],
  ["printroomsnames", "Rooms names", true],
  ["printroomslongnames", "Rooms long names", false],
  ["printroomscodes", "Rooms codes", false],
  ["printsubjectslegend", "Subjects legend", false],
  ["printactivitytagslegend", "Activity tags legend", false],
  ["printteacherslegend", "Teachers legend", false],
  ["printstudentslegend", "Students legend", false],
  ["printroomslegend", "Rooms legend", false],
  ["printlegendcodesfirst", "Codes first in the legend", false],
];

/** Tabs 22 and 23. */
const FREE: [string, string, boolean][] = [
  ["teachersfreeperiodsprintteachersnames", "Teachers names", true],
  ["teachersfreeperiodsprintteacherslongnames", "Teachers long names", false],
  ["teachersfreeperiodsprintteacherscodes", "Teachers codes", false],
  ["teachersfreeperiodsprintdaysnames", "Days names", true],
  ["teachersfreeperiodsprintdayslongnames", "Days long names", false],
  ["teachersfreeperiodsprinthoursnames", "Hours names", true],
  ["teachersfreeperiodsprinthourslongnames", "Hours long names", false],
];
const STATISTICS: [string, string, boolean][] = [
  ["statisticsprintteachersnames", "Teachers names", true],
  ["statisticsprintteacherslongnames", "Teachers long names", false],
  ["statisticsprintteacherscodes", "Teachers codes", false],
  ["statisticsprintstudentsnames", "Students names", true],
  ["statisticsprintstudentslongnames", "Students long names", false],
  ["statisticsprintstudentscodes", "Students codes", false],
];

export const OUTPUT_OPTIONS: OutputOption[] = [
  ...GENERAL,
  ...WRITE.map(([flag, label]): OutputOption => ({ flag, label, group: "Which timetables to write", default: true, ...(NEEDED.has(flag) ? { fixed: WHY_FIXED } : {}) })),
  ...CSV,
  ...SEPARATE.map(([flag, label]): OutputOption => ({ flag, label, group: "On separate lines", default: false })),
  ...COMMENTS.map(([flag, label]): OutputOption => ({ flag, label, group: "Comments in the days timetables", default: false })),
  ...TABLES.flatMap((t) => PER_TABLE.map(([what, label, d]): OutputOption => ({ flag: t.prefix + what, label, group: t.label, default: d }))),
  ...FREE.map(([flag, label, d]): OutputOption => ({ flag, label, group: "Teachers' free periods", default: d })),
  ...STATISTICS.map(([flag, label, d]): OutputOption => ({ flag, label, group: "Statistics", default: d })),
];

const BY_FLAG = new Map(OUTPUT_OPTIONS.map((o) => [o.flag, o]));

export type OutputSettings = Record<string, OutputValue>;

/** Why these settings can't be used, or null. Only the changes from FET's defaults are kept, so each must be a known option,
 * with a value it takes, and not one the app needs as it is. */
export function outputProblem(s: OutputSettings): string | null {
  for (const [flag, value] of Object.entries(s)) {
    const o = BY_FLAG.get(flag);
    if (!o) return `There is no setting "${flag}" for FET's files`;
    const ok = o.choices ? o.choices.some((c) => c.value === value) : typeof value === "boolean";
    if (!ok) return `"${o.label}" can't be ${JSON.stringify(value)}`;
    if (o.fixed && value !== o.default) return `"${o.label}" can't be changed. ${o.fixed}`;
  }
  return null;
}

/** The settings without those left at FET's defaults. */
export function changedOutput(s: OutputSettings): OutputSettings {
  const out: OutputSettings = {};
  for (const o of OUTPUT_OPTIONS) if (o.flag in s && s[o.flag] !== o.default) out[o.flag] = s[o.flag];
  return out;
}

/** fet-cl's arguments for these settings, in the order of the list. */
export function outputArgs(s: OutputSettings): string[] {
  const args: string[] = [];
  for (const o of OUTPUT_OPTIONS) if (o.flag in s && s[o.flag] !== o.default) args.push(`--${o.flag}=${String(s[o.flag])}`);
  return args;
}

// How a timetable's pages are printed: kept with the timetable, so that everyone, and its published link, prints it alike.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export const PAPERS = { A4: [210, 297], A3: [297, 420], A5: [148, 210], Letter: [215.9, 279.4], Legal: [215.9, 355.6] } as const;
export type Paper = keyof typeof PAPERS;

export interface PrintSettings {
  /** Above every week; empty for the institution's name in the timetable, or else the organisation's. */
  school: string;
  /** Lines under the school's name, such as the term or the date it starts. */
  heading: string;
  /** At the foot of every week. */
  footer: string;
  /** Show the organisation's logo, if it has one. */
  logo: boolean;
  paper: Paper;
  orientation: "landscape" | "portrait";
  /** Weeks on one sheet. */
  perPage: 1 | 2 | 3 | 4;
  /** Under each week: each subject with who teaches it (or who is taught) and for how many periods. */
  notes: boolean;
  /** Under each title, the comments FET keeps for that teacher, students set or room. */
  comments: boolean;
  /** Names in the lessons: FET's names, or its long names where there are any. */
  names: "short" | "long";
  colours: boolean;
  /** Leave out hours at the start and end of the day in which nobody has a lesson, on every page alike. */
  trimHours: boolean;
  skipEmpty: boolean;
  rightToLeft: boolean;
}

export const PRINT_DEFAULTS: PrintSettings = {
  school: "",
  heading: "",
  footer: "",
  logo: true,
  paper: "A4",
  orientation: "landscape",
  perPage: 1,
  notes: true,
  comments: false,
  names: "short",
  colours: true,
  trimHours: true,
  skipEmpty: true,
  rightToLeft: false,
};

/** The size of a sheet in millimetres, as it is turned. */
export function sheetSize(s: Pick<PrintSettings, "paper" | "orientation">): { width: number; height: number } {
  const [short, long] = PAPERS[s.paper];
  return s.orientation === "landscape" ? { width: long, height: short } : { width: short, height: long };
}

/** How the weeks of one sheet are arranged. Two or three are stacked on an upright sheet and side by side on a wide one. */
export function sheetGrid(s: Pick<PrintSettings, "perPage" | "orientation">): { columns: number; rows: number } {
  if (s.perPage === 4) return { columns: 2, rows: 2 };
  return s.orientation === "portrait" ? { columns: 1, rows: s.perPage } : { columns: s.perPage, rows: 1 };
}

/** FET gives a new file this name for its institution, which nobody wants on paper. */
export function schoolName(s: Pick<PrintSettings, "school">, institution: string, org: string): string {
  return s.school.trim() || (institution.trim() && institution.trim() !== "Default institution" ? institution.trim() : org);
}

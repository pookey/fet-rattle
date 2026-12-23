// What changed on /about, newest first. Add a line here with every change to the page that a returning reader would want to know of.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export interface Change {
  text: string;
  /** The part of the page that it is about, without the "#". */
  to?: string;
}

export const CHANGES: { date: string; what: Change[] }[] = [
  {
    date: "2026-12-23",
    what: [
      { text: "Checked that the corrections, the additions and the nine speed patches all go on FET together", to: "pick" },
      { text: "New: a button in the Activity planning window that shares out activities among the qualified teachers", to: "teachers" },
      { text: "New: a few lines of style that make printed HTML timetables fill the page", to: "pick" },
      { text: "New: a dialog that shows when a chosen group of teachers is free, to pick from the list", to: "pick" },
      { text: "New: a list of everyday needs with the constraint for each, and a correction to one constraint's description", to: "pick" },
      { text: "New: a button that fills in dates in the window for the days of the week", to: "dates" },
      { text: "New: common questions from the forum, answered in plain words, as a page FET could use", to: "pick" },
      { text: "New: a crash in FET 7.14.1 in the Mornings-Afternoons mode, with a correction and test files", to: "two-consecutive" },
      { text: "New: a list to pick from, with patches that go on FET 7.14.1 one by one", to: "pick" },
      { text: "New: what we learned from writing FET's search in another language", to: "rattle" },
      { text: "New: this list of changes" },
      { text: "New: speed patches 6 to 9", to: "speed-6" },
      { text: "Everything measured again on a quiet server, with the seconds for each file", to: "timing" },
    ],
  },
  {
    date: "2026-12-22",
    what: [{ text: "All patches and figures moved from FET 7.14.0 to 7.14.1, on the day it came out" }, { text: "First version of this page: speed patches 1 to 5, the changed search, and the check for impossible timetables" }],
  },
];

export const day = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

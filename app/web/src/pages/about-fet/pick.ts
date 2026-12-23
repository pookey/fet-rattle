// The list on /about from which FET's developers can pick: each change or tool by itself, with what it gains, needs and risks.
// The gains of single patches come from docs/status/fet-single.md. test/about.test.ts checks the files, sizes and links.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export interface Pick {
  id: string;
  title: string;
  what: string;
  /** What it brings, measured. */
  gain: string;
  /** What it needs before it, or that it works alone. */
  needs: string;
  /** What it costs, or what to look at when reading it. */
  cost: string;
  /** The patch, from the repository's root, and its size as [lines added, lines removed]. */
  patch?: string;
  size?: [number, number];
  /** The section further down that explains it. */
  more?: string;
  /** Other files to read, from the repository's root. */
  files?: string[];
}

const SERIES = "patches/fet-7.14.1/";
const SINGLE = "patches/fet-7.14.1-single/";

export const FIXES: Pick[] = [
  {
    id: "pick-two-consecutive",
    title: "Crash with two consecutive mornings or afternoons",
    what: "In the Mornings-Afternoons mode, a teacher can get three consecutive mornings or afternoons where two is the most. FET then stops at an assert and writes no timetable.",
    gain: "With a made-up file, 29 of 200 seeds crashed, and none with the correction.",
    needs: "Works alone",
    cost: "Only files with this constraint and activities with several teachers are concerned. Those can get other timetables for the same seeds.",
    patch: "patches/fet-7.14.1-fixes/two-consecutive-mornings-afternoons.patch",
    size: [3, 0],
    files: ["patches/fet-7.14.1-fixes/two-consecutive-12-teachers.fet", "patches/fet-7.14.1-fixes/two-consecutive-6-teachers.fet"],
    more: "two-consecutive",
  },
  {
    id: "pick-tags-description",
    title: "A constraint described by another one's name",
    what: "The detailed description of \"activities max activity tags from set in selected time slots\" starts with \"Activities occupy max time slots from selection\".",
    gain: "The description names the right constraint, in the plain and the rich text.",
    needs: "Works alone",
    cost: "Only text changes. The name is a new one for the translators.",
    patch: "patches/fet-7.14.1-fixes/max-activity-tags-description.patch",
    size: [2, 2],
  },
];

export const SAME: Pick[] = [
  {
    id: "pick-checks",
    title: "Check only who has each constraint",
    what: "Works out once, before the search, which subgroups and teachers of an activity have each constraint, so that randomSwap skips the others.",
    gain: "1.11 times as fast by itself, on average.",
    needs: "Works alone",
    cost: "The condition at the top of a check's loop is repeated in a new file. If one changes, the other must too. New constraints need nothing.",
    patch: SERIES + "0001-check-only-the-subgroups-and-teachers-that-have-each-constraint.patch",
    size: [301, 59],
    more: "speed-1",
  },
  {
    id: "pick-lists",
    title: "Fewer allocations, lookups and sorting steps",
    what: "Short lists live on the stack, and impossible slots move to the end before the others are sorted.",
    gain: "1.10 times as fast by itself, on average.",
    needs: "Works alone",
    cost: "It leaves out some asserts in the innermost loops. Its small changes are spread over many places.",
    patch: SINGLE + "fewer-allocations-table-lookups-and-sorting-steps.patch",
    size: [133, 94],
    more: "speed-4",
  },
  {
    id: "pick-rooms",
    title: "Choose a room without a list for every room",
    what: "chooseRoom keeps only the best rooms found so far, and looks up conflicting activities in an array.",
    gain: "1.09 times as fast by itself, on average, and up to 1.6 where rooms take most of the time.",
    needs: "Works alone",
    cost: "It rewrites the end of chooseRoom. Files without rooms gain nothing.",
    patch: SINGLE + "choose-rooms-without-rebuilding-lists.patch",
    size: [166, 106],
    more: "speed-2",
  },
  {
    id: "pick-days",
    title: "Count hours and gaps only for changed days",
    what: "Days that lost no activity keep the hours and gaps already counted. It also makes the code 200 lines shorter, because one function now does counting that was written out in several.",
    gain: "1.06 times as fast by itself, on average.",
    needs: "Works alone",
    cost: "tchGetNHoursGaps and sbgGetNHoursGaps must be called right after getTchTimetable and getSbgTimetable, as they are now.",
    patch: SINGLE + "count-hours-and-gaps-only-for-the-days-that-changed.patch",
    size: [99, 299],
    more: "speed-3",
  },
  {
    id: "pick-loops",
    title: "Leave loops early",
    what: "Stops loops whose result can't matter any more, such as those for a limit that isn't exceeded.",
    gain: "1.03 times as fast by itself, on average.",
    needs: "Works alone",
    cost: "It leaves out the asserts that an activity isn't in a list yet. Each change is short and can be judged by itself.",
    patch: SINGLE + "shorter-loops.patch",
    size: [58, 64],
    more: "speed-5",
  },
  {
    id: "pick-random",
    title: "Random numbers without division",
    what: "MRG32k3a returns the same numbers without its two divisions.",
    gain: "Too little to measure: under 1%.",
    needs: "Works alone",
    cost: "It relies on the generator's two moduli being just below 2 to the power of 32. A comment explains the arithmetic.",
    patch: SINGLE + "random-numbers-without-division.patch",
    size: [12, 8],
    more: "speed-8",
  },
  {
    id: "pick-teachers",
    title: "Teachers in common as bits",
    what: "Compares two activities' sets of teachers as bits, where a room has a limit on activities per teacher.",
    gain: "1.5 times as fast on one exam file, and nothing measurable on most others.",
    needs: "Works alone",
    cost: "Only files with that limit gain, such as exam timetables.",
    patch: SINGLE + "teachers-in-common-as-bits.patch",
    size: [35, 5],
    more: "speed-9",
  },
  {
    id: "pick-weeks",
    title: "Each person's week as bits",
    what: "Finds the impossible and the free slots of an activity for the whole week at once.",
    gain: "Takes the series from 1.54 to 1.67 times as fast as the original.",
    needs: "Needs patches 1 to 5",
    cost: "It adds a second copy of the timetables, which must change whenever they do. All changes go through moveActivity today.",
    patch: SERIES + "0006-weeks-and-days-as-bits.patch",
    size: [267, 5],
    more: "speed-6",
  },
  {
    id: "pick-groups",
    title: "Pass by whole groups of checks",
    what: "Works out once which of eight groups of checks an activity needs, and jumps over the others.",
    gain: "Takes the series from 1.67 to 1.96 times as fast as the original.",
    needs: "Needs patches 1 to 6",
    cost: "The one that costs most to maintain: a new check inside a group is skipped unless it is added to the group's list.",
    patch: SERIES + "0007-pass-by-the-checks-that-an-activity-does-not-have.patch",
    size: [280, 13],
    more: "speed-7",
  },
  {
    id: "pick-sorting",
    title: "Cheaper sorting, and leave useless slots early",
    what: "Looks for the best slot instead of sorting, where FET uses only the best. Includes the random numbers above.",
    gain: "Takes the series from 1.96 to 2.01 times as fast as the original.",
    needs: "Needs patches 1 to 7",
    cost: "A slot is only dropped where no later check draws a random number. Our first version got one such case wrong.",
    patch: SERIES + "0008-cheaper-random-numbers-and-sorting-and-leave-useless-slots-early.patch",
    size: [112, 30],
    more: "speed-8",
  },
  {
    id: "pick-build",
    title: "A better build, with no change to the code",
    what: "Compiles with a profile from a few example files and with link-time optimisation.",
    gain: "1.17 times as fast by itself. With all nine patches, 2.42 instead of 2.07.",
    needs: "Works alone, or with any of the others",
    cost: "The build takes several minutes longer, since it generates eight timetables first. We tried it only for fet-cl on Linux.",
    more: "build",
    files: ["oracle/bench/build.sh"],
  },
];

export const OTHER: Pick[] = [
  {
    id: "pick-search-1",
    title: "Stop working out a slot that can't be chosen",
    what: "Drops a slot as soon as another one is sure to be preferred. The rule for choosing stays FET's own.",
    gain: "About 3.4 times as fast at finding a timetable, on 20 files with 3 seeds each. It solved 48 of 60 runs within 60 s, and the original 24.",
    needs: "Works alone",
    cost: "Long but simple: the same five lines after each of 131 checks. Files differ: one of the 20 got slower.",
    patch: SINGLE + "search-1-stop-evaluating-a-slot-that-cannot-be-chosen.patch",
    size: [734, 1],
    more: "search-1",
  },
  {
    id: "pick-search-2",
    title: "Learn which activities are hard to place again",
    what: "Prefers to displace activities that are easy to place again, and follows one chain of moves instead of a wide tree.",
    gain: "Both together: about 9.5 times as fast, and 54 of the 60 runs solved within 60 s.",
    needs: "Needs the one before",
    cost: "Soft constraints are broken slightly more often, 3% in our test, and a few files gain nothing. We tuned its settings on 14 files.",
    patch: SINGLE + "search-2-learn-which-activities-are-hard-to-place-again.patch",
    size: [48, 16],
    more: "search-2",
  },
  {
    id: "pick-seeds",
    title: "Idea: several seeds at once, and stop at the first timetable",
    what: "The window that generates several timetables already runs one search per thread. An option could stop them all once one succeeds.",
    gain: "Worked out, not run: the first of 2 comes in about 1/1.7 of the time, and the first of 4 in 1/2.8, with the New search.",
    needs: "Works alone. We have no patch",
    cost: "It uses more processor time in all, and needs idle processors.",
    files: ["docs/status/fet-search.md"],
  },
];

export const FEATURES: Pick[] = [
  {
    id: "pick-dates",
    title: "Fill in dates",
    what: "A button in the window for the days of the week. It asks for a first and a last date, the weekdays and the days off, and replaces the days in the list by the dates that remain.",
    gain: "A term planned by date needs no typing of dates. In the forum, the advice for this was to enter each one by hand.",
    needs: "Works alone",
    cost: "It adds one dialog and about 15 new texts to translate. Nothing in the search or in the file format changes. We tested it only on Linux.",
    patch: "patches/fet-7.14.1-features/fill-in-dates.patch",
    size: [292, 0],
    more: "dates",
    files: ["patches/fet-7.14.1-features/README.md"],
  },
  {
    id: "pick-free-periods",
    title: "When is a chosen group of teachers free?",
    what: "A dialog in the graphical program, under Timetable > View teachers. Select teachers and the duration of a meeting, and it shows when all of them are free, and otherwise who isn't. Somebody asked for it on the forum in 2017.",
    gain: "Saves searching the page of teachers' free periods by eye. It gave the same answers as that page on the 117 examples that we compared.",
    needs: "Works alone",
    cost: "Nearly all of it is three new files. Its new texts need translating, except the kinds of free period, which are the page's own. We tried it on Linux, without a screen.",
    patch: "patches/fet-7.14.1-features/common-free-periods-of-teachers.patch",
    size: [432, 0],
    files: ["patches/fet-7.14.1-features/README.md"],
  },
  {
    id: "pick-print",
    title: "Printed timetables that fill the page",
    what: "A few more lines in the stylesheet that FET writes. When someone prints the HTML timetables from a browser, each table stretches to the whole page, and the \"back to the top\" links are left out.",
    gain: "Timetables that can be read on a wall. We printed 2,536 timetable files from Chromium, made from 12 of FET's examples and a made-up school, before and after. None took more pages, and 132 took fewer.",
    needs: "Works alone",
    cost: "A timetable with comments above it or its own legend below it keeps its size, because it needs that space. Whoever took out the page breaks to print several on a page must delete these lines too. FET's own Print window doesn't change. We tried Chromium, Firefox and WebKitGTK on Linux, but not Safari.",
    patch: "patches/fet-7.14.1-features/printed-timetables-fill-the-page.patch",
    size: [6, 0],
    files: ["patches/fet-7.14.1-features/README.md"],
  },
  {
    id: "pick-share-teachers",
    title: "Share out teachers",
    what: "A button in the Activity planning window. Each activity without teachers gets one of the teachers who are qualified for its subject, chosen by when teachers and students are free and by the teachers' target hours. A window shows the result before anything changes.",
    gain: "It was asked for in the forum more than once: FET choosing between teachers. This does it before the search, with the qualified subjects and target hours that FET already has. With our test's activities opened to several teachers, FET placed everything in 17 of 25 examples, against 12 when hours were shared evenly.",
    needs: "Works alone",
    cost: "It adds about 1,100 lines in four new files and about 20 texts to translate. The result can still be impossible, since it doesn't look at every constraint. It takes under a second for most schools, and 11 seconds for the largest that we tried. Nothing in the search or in the file format changes. We tested it only on Linux.",
    patch: "patches/fet-7.14.1-features/share-out-teachers.patch",
    size: [1195, 0],
    more: "teachers",
    files: ["patches/fet-7.14.1-features/README.md"],
  },
];

export const TOOLS: Pick[] = [
  {
    id: "pick-same",
    title: "Did a change alter the search?",
    what: "Mixes every placement, room and random-number state into one hash, and compares two builds step by step. It also works on files that never finish.",
    gain: "Shows in a few minutes, over all of FET's examples, whether a clean-up of generate.cpp changed anything.",
    needs: "Python 3 on Linux",
    cost: "It adds a few lines to a copy of generate.cpp, never to the original.",
    files: ["oracle/bench/trace.py", "oracle/bench/same_search.py"],
    more: "checked",
  },
  {
    id: "pick-cases",
    title: "Test files with rare constraints",
    what: "Adds random constraints to FET's examples, mostly of types that no example uses.",
    gain: "With them, our tests ran 509 of the 535 lines that patches 1 to 5 change, instead of 489.",
    needs: "Python 3",
    cost: "About half of the files are impossible, so make more than you need.",
    files: ["oracle/bench/random_cases.py"],
  },
  {
    id: "pick-timing",
    title: "Fair timing of two builds",
    what: "Runs builds in turn on the same processor with the same seeds. A second tool compares searches that give different timetables, over many seeds.",
    gain: "On a quiet machine, the original timed against a copy of itself came out at 1.00.",
    needs: "Python 3 and Docker, on Linux or a Mac",
    cost: "The full set of measurements takes about two hours on 16 processors.",
    files: ["oracle/bench/bench.py", "oracle/bench/search_compare.py"],
    more: "timing",
  },
  {
    id: "pick-schema",
    title: "All 357 constraint types as data",
    what: "A JSON file with each type's fields, limits, modes and descriptions, made from FET's C++ source by a script.",
    gain: "Could feed documentation, checks or an import tool. Our app's constraint forms use it.",
    needs: "Nothing to read it, Python 3 to make it again",
    cost: "The script stops when it meets C++ that it doesn't recognise, so a new version of FET can need a change to it.",
    files: ["tools/schema/README.md", "tools/schema/schema.json"],
  },
  {
    id: "pick-guide",
    title: "Common questions in plain words",
    what: "Answers to the questions that come up most often on the forum, each naming the FET menu to use. One HTML page with no scripts, and the Markdown it is made from.",
    gain: "Each answer has its own address, so a reply on the forum could link to it. It covers things that FET's own list of questions doesn't, such as why a home room is ignored.",
    needs: "Nothing",
    cost: "In English only. We checked it against FET 7.14.1, so later versions need another look.",
    files: ["docs/guide/fet-questions.html", "app/src/help/questions.md"],
  },
  {
    id: "pick-needs",
    title: "Everyday needs, and the constraint for each",
    what: "A list of 68 things people ask for, such as a couple who can't work the same shift, with other ways to say them and the constraint that does it. A small search finds them from a person's own words.",
    gain: "FET's Quick search needs every word to be in a menu's name. On 62 titles from the forum that we hadn't used to tune it, this put a fitting answer first for 29, and among the first six for 51.",
    needs: "Nothing to read it. The search is about 240 lines of TypeScript, so it would need writing again in C++",
    cost: "In English only. We labelled the titles ourselves. FET's timetables were checked against 61 of the needs.",
    files: ["app/src/needs/catalog.ts", "app/src/needs/search.ts", "app/scripts/needs-check.ts"],
  },
];

export const CHECKS: Pick[] = [
  {
    id: "pick-locked",
    title: "Idea: warn about locked activities that can't work",
    what: "Before the search, refuse three or more activities of one min days constraint that are locked on the same day, and name them.",
    gain: "One of FET's own examples, EEBLJ-Diurno, runs into this and searches without end.",
    needs: "Works alone. We have no patch",
    cost: "It has to follow the rule in randomSwap, which counts real days in the Mornings-Afternoons mode.",
    more: "eeblj",
  },
  {
    id: "pick-solver",
    title: "Prove that a file is impossible, and say why",
    what: "A separate program reads a .fet file, looks for a proof that no timetable exists, and names the few constraints that clash.",
    gain: "Explained 19 of 23 files that we had made impossible. On 206 examples that FET solves, it never said impossible.",
    needs: "Python 3 and OR-Tools, beside FET",
    cost: "It is a second description of FET's rules, for about 90 constraint types, and not for the Mornings-Afternoons and Block planning modes.",
    files: ["oracle/cpsat/why.py", "docs/status/impossible.md"],
    more: "impossible",
  },
];

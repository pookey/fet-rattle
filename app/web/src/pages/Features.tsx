// What the app does, and which of FET's main features it doesn't do yet, for anyone deciding whether to use it. Kept plain about
// both: each "not yet" names the FET feature it stands for, so a FET user can tell what they would miss.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { CalendarCheck2, CircleDashed, Clock, FileUp, Hammer, LayoutGrid, Move, PencilRuler, Users } from "lucide-react";
import type { ReactNode } from "react";
import { PublicPage } from "../components/PublicPage";

const DONE: { icon: ReactNode; title: string; items: string[] }[] = [
  {
    icon: <FileUp className="size-5" />,
    title: "Your FET files",
    items: [
      "Open any .fet file from FET 7.14, or an older one FET would upgrade, with FET's own checks and messages.",
      "Start a new empty timetable, or try one of FET's examples.",
      "Download a .fet file at any time, which FET opens as it is.",
      "Download FET's CSV files for spreadsheets: the data, and a generated timetable, with FET's choice of separator and quotes.",
      "All four of FET's modes: official, mornings and afternoons, block planning, and terms.",
    ],
  },
  {
    icon: <PencilRuler className="size-5" />,
    title: "Editing",
    items: [
      "Days and hours: rename, add or take away, with constraints repaired as FET repairs them.",
      "Subjects, activity tags, teachers (with their subjects and target hours), years, groups and subgroups, rooms and buildings, virtual rooms.",
      "Dividing a year into groups and subgroups by categories, such as classes and languages, as FET's \"Divide year\" dialog does.",
      "Activities, including lessons split across the week with a minimum number of days between them.",
      "Every one of FET's time and space constraints, with a sentence explaining each kind.",
      "FET's generation order (group activities in the initial order): which activities to place first.",
      "FET's tools to spread split lessons over the week and to remove redundant min days constraints, showing first what they change.",
      "When FET wouldn't allow a change, the app refuses it with FET's own message.",
      "A guide that shows a new timetable what to add, in order.",
      "Statistics, as FET's: lessons and hours per teacher (against their target), per class and per subject.",
    ],
  },
  {
    icon: <Users className="size-5" />,
    title: "Pupils",
    items: [
      "A list of real pupils, imported from a spreadsheet (CSV), placed in their classes; the app makes the subgroups FET needs.",
      "Pupils' names stay in the app: never in .fet files, and never on published timetables.",
    ],
  },
  {
    icon: <Clock className="size-5" />,
    title: "Generating",
    items: [
      "FET 7.14's own engine, in a build that is faster and gives the same timetables.",
      "A choice of engine each time: that one, the original FET, or a new search that is faster still and finds other timetables under the same rules.",
      "Runs on the server: choose a time limit, watch its progress, and leave the page if you like.",
      "Says which activities couldn't be placed and which constraints weren't met.",
      "When no timetable can meet every rule, explains why: the rules and lessons that can't all hold together.",
      "All the files FET writes (its HTML, CSV and XML timetables) to download.",
      "Keep a generated timetable, every lesson locked in its place.",
    ],
  },
  {
    icon: <LayoutGrid className="size-5" />,
    title: "Timetables",
    items: [
      "Each teacher's, class's, room's and pupil's week, with clashes marked.",
      "Print every week, a page each.",
      "Publish a read-only link that anyone can open without signing in.",
    ],
  },
  {
    icon: <Move className="size-5" />,
    title: "Adjusting",
    items: [
      "Drag a lesson to another time; it stays there the next time you generate. Times it can't go to are greyed out while you drag.",
      "Lock or unlock a lesson's time and room, as in FET's timetable views, or many at once: every lesson, the lessons of some days, those with an activity tag, or the last lessons of the students' days.",
      "Make a copy of a timetable for next year, or to try ideas out.",
    ],
  },
  {
    icon: <CalendarCheck2 className="size-5" />,
    title: "Working together",
    items: [
      "Your school's organisation, with people invited as owners, editors or viewers.",
      "Sign in with a school Google or Microsoft account, or with a code sent by email, as the server is set up.",
      "Edits by others appear as they happen.",
      "A history of every change, by whom, with any earlier version restored in one step.",
      "Backups, and a download of everything your organisation holds.",
    ],
  },
];

/** What is being built. The heading is left out while there is nothing here. */
const COMING: { title: string; text: string }[] = [];

/** FET's main features that the app doesn't have yet, by the name FET's menus give them. */
const NOT_YET: { title: string; text: string }[] = [
  { title: "Generate multiple", text: "FET can generate many timetables in one run and keep each. The app generates one at a time." },
  { title: "Activity planning", text: "FET's grid of students sets by subjects, for adding and changing many activities at once." },
  { title: "FET's advanced filter for locking", text: "Locking or unlocking the lessons an advanced filter picks, such as those of one teacher or class. The app does this for every lesson, for those of some days or of an activity tag, and for the last lessons of the students' days." },
  { title: "Import CSV", text: "FET's menus for reading activity tags, rooms, subjects, teachers, students, activities and teachers' unavailable times from CSV files. The app imports only pupils from CSV, though it exports all of FET's CSV files." },
  { title: "Some questions FET asks", text: "Setting a teacher's mornings-and-afternoons behaviour after adding them, and FET's second question when adding a split activity." },
  { title: "Settings of FET's own files", text: "How much FET's HTML timetables show. The files use FET's default settings." },
  { title: "Languages", text: "The app is in English only. FET is translated into many languages." },
];

export function Features() {
  return (
    <PublicPage
      title="Features"
      lead={<>Timetabler is FET, the free school timetabling program, made into a web app that a school's staff use together. Here is what it does today, and which of FET's main features it doesn't do yet.</>}
    >
      <section aria-labelledby="done">
        <h2 id="done" className="text-xl font-semibold">
          What works now
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {DONE.map((g) => (
            <div key={g.title} className="card p-5">
              <h3 className="flex items-center gap-2 font-semibold">
                <span className="grid size-8 place-items-center rounded-lg bg-accent-50 text-accent-700 dark:bg-accent-500/15 dark:text-accent-100">{g.icon}</span>
                {g.title}
              </h3>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">
                {g.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {COMING.length > 0 && (
        <section aria-labelledby="coming" className="mt-12">
          <h2 id="coming" className="flex items-center gap-2 text-xl font-semibold">
            <Hammer className="size-5" aria-hidden /> Being built now
          </h2>
          <ul className="mt-4 grid gap-4 md:grid-cols-2">
            {COMING.map((x) => (
              <li key={x.title} className="card p-5">
                <h3 className="font-semibold">{x.title}</h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{x.text}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="not-yet" className="mt-12">
        <h2 id="not-yet" className="flex items-center gap-2 text-xl font-semibold">
          <CircleDashed className="size-5" aria-hidden /> Not done yet
        </h2>
        <p className="mt-2 max-w-3xl text-sm text-slate-600 dark:text-slate-300">
          These are in FET but not in the app. If you need one of them, FET itself can do it: download your timetable as a .fet file, use FET, and open the file here
          again.
        </p>
        <div className="card mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {NOT_YET.map((x) => (
            <div key={x.title} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[16rem_1fr] sm:gap-4">
              <h3 className="text-sm font-semibold">{x.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">{x.text}</p>
            </div>
          ))}
        </div>
      </section>
    </PublicPage>
  );
}

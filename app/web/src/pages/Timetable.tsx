import { clsx } from "clsx";
import { BarChart3, BookMarked, Building2, CalendarClock, CalendarDays, ChevronLeft, Clock, Download, GitCompareArrows, GraduationCap, Grid3x3, Handshake, History, LayoutDashboard, LayoutGrid, ListChecks, ListOrdered, Play, SearchCheck, Shapes, Tags, UserRound, UserRoundCog, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";
import { TimetableMenu } from "../components/TimetableMenu";
import { Alert, Spinner } from "../components/ui";
import { useTimetableIds, useTimetableInfo } from "../useTimetable";
import { DataPage } from "./tt/Data";
import { HistoryPage } from "./tt/History";
import { StatisticsPage } from "./tt/Statistics";
import { PlanningPage } from "./tt/Planning";
import { GeneratePage } from "./tt/Generate";
import { FindRulePage } from "./tt/FindRule";
import { GridPage } from "./tt/Grid";
import { DatesPage } from "./tt/Dates";
import { ComparePage } from "./tt/Compare";
import { MeetingPage } from "./tt/Meeting";
import { Overview } from "./tt/Overview";
import { ChooseTeachersPage } from "./tt/ChooseTeachers";
import { PupilsPage } from "./tt/Pupils";
import type { Message } from "../api";
import { useMe } from "../App";
import { useLive } from "../useLive";
import { describeEdit } from "./tt/History";

const NAV: { to: string; label: string; icon: ReactNode; section?: string }[] = [
  { to: "", label: "Overview", icon: <LayoutDashboard className="size-4" /> },
  { to: "generate", label: "Generate", icon: <Play className="size-4" /> },
  { to: "view", label: "Timetable", icon: <LayoutGrid className="size-4" /> },
  { to: "dates", label: "Term dates", icon: <CalendarDays className="size-4" /> },
  { to: "compare", label: "Compare timetables", icon: <GitCompareArrows className="size-4" /> },
  { to: "meet", label: "Find a time to meet", icon: <Handshake className="size-4" /> },
  { to: "history", label: "History", icon: <History className="size-4" /> },
  { to: "statistics", label: "Statistics", icon: <BarChart3 className="size-4" /> },
  { to: "planning", label: "Activity planning", icon: <Grid3x3 className="size-4" /> },
  { to: "choose-teachers", label: "Choose teachers", icon: <UserRoundCog className="size-4" /> },
  { to: "data/time", label: "Days and hours", icon: <Clock className="size-4" />, section: "Data" },
  { to: "data/subjects", label: "Subjects", icon: <BookMarked className="size-4" /> },
  { to: "data/tags", label: "Activity tags", icon: <Tags className="size-4" /> },
  { to: "data/teachers", label: "Teachers", icon: <Users className="size-4" /> },
  { to: "data/students", label: "Students", icon: <GraduationCap className="size-4" /> },
  { to: "pupils", label: "Pupils", icon: <UserRound className="size-4" /> },
  { to: "data/rooms", label: "Rooms and buildings", icon: <Building2 className="size-4" /> },
  { to: "data/activities", label: "Activities", icon: <Shapes className="size-4" /> },
  { to: "find-rule", label: "Find a rule", icon: <SearchCheck className="size-4" />, section: "Constraints" },
  { to: "data/time-constraints", label: "Time constraints", icon: <CalendarClock className="size-4" /> },
  { to: "data/space-constraints", label: "Space constraints", icon: <ListChecks className="size-4" /> },
  { to: "data/generation-order", label: "Generation order", icon: <ListOrdered className="size-4" /> },
];

export function TimetablePage() {
  const { org, tt } = useTimetableIds();
  const info = useTimetableInfo();
  const location = useLocation();
  const navigate = useNavigate();
  const messages = (location.state as { messages?: Message[] } | null)?.messages;
  const base = `/o/${org}/t/${tt}`;
  const me = useMe().data!;
  const live = useLive(org, tt, me.person.id);
  if (info.isLoading) {
    return (
      <div className="grid place-items-center py-24">
        <Spinner />
      </div>
    );
  }
  if (info.error || !info.data) {
    return (
      <div className="mx-auto max-w-xl p-10">
        <Alert tone="error" title="This timetable can't be opened">
          {(info.error as Error)?.message}
        </Alert>
      </div>
    );
  }
  const t = info.data;
  return (
    <div className="mx-auto flex max-w-[1600px] gap-6 px-4 py-6 sm:px-6">
      <aside className="hidden w-56 shrink-0 lg:block">
        <nav className="sticky top-20 space-y-0.5" aria-label="Timetable">
          <Link to={`/o/${org}`} className="muted mb-3 flex items-center gap-1 text-sm hover:text-slate-700 dark:hover:text-slate-200">
            <ChevronLeft className="size-4" /> All timetables
          </Link>
          {NAV.map((n) => (
            <div key={n.to}>
              {n.section && <div className="muted mt-5 mb-1.5 px-2.5 text-xs font-semibold tracking-wide uppercase">{n.section}</div>}
              <NavLink
                end
                to={n.to ? `${base}/${n.to}` : base}
                className={({ isActive }) =>
                  clsx(
                    "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition",
                    isActive ? "bg-accent-50 text-accent-700 dark:bg-accent-500/15 dark:text-accent-100" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60",
                  )
                }
              >
                {n.icon}
                {n.label}
              </NavLink>
            </div>
          ))}
        </nav>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{t.name}</h1>
            <p className="muted mt-0.5 truncate text-sm">
              {t.source} · revision {t.headRevision}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {live.others.length > 0 && <AlsoHere names={live.others.map((o) => o.name)} />}
            <a className="btn-secondary" href={`/api/v1/orgs/${org}/timetables/${tt}/fet`}>
              <Download className="size-4" /> Download .fet
            </a>
            <TimetableMenu org={org} id={tt} name={t.name} onDeleted={() => navigate(`/o/${org}`)} />
          </div>
        </div>
        <nav className="-mx-1 mb-6 flex gap-1 overflow-x-auto pb-1 lg:hidden" aria-label="Timetable sections">
          {NAV.map((n) => (
            <NavLink key={n.to} end to={n.to ? `${base}/${n.to}` : base} className={({ isActive }) => clsx("btn shrink-0 py-1.5", isActive ? "bg-accent-50 text-accent-700 dark:bg-accent-500/15 dark:text-accent-100" : "btn-ghost")}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        {messages && messages.length > 0 && (
          <div className="mb-6">
            <Alert tone="info" title={`Imported. FET had ${messages.length === 1 ? "a note" : `${messages.length} notes`} on reading the file:`}>
              <ul className="mt-1 max-h-48 list-disc space-y-1 overflow-y-auto pl-5" tabIndex={0} aria-label="Notes from importing">
                {messages.map((m, i) => (
                  <li key={i}>{m.text}</li>
                ))}
              </ul>
            </Alert>
          </div>
        )}
        <div aria-live="polite" className="fixed right-4 bottom-4 z-40 flex w-80 flex-col gap-2">
          {live.changes.map((c) => (
            <div key={c.key} className="card px-4 py-3 text-sm shadow-lg">
              <span className="font-medium">{c.author}</span> {lower(describeEdit(c.edit as never))}
            </div>
          ))}
        </div>
        <Routes>
          <Route index element={<Overview info={t} />} />
          <Route path="generate" element={<GeneratePage info={t} />} />
          <Route path="find-rule" element={<FindRulePage />} />
          <Route path="view" element={<GridPage />} />
          <Route path="dates" element={<DatesPage info={t} />} />
          <Route path="compare" element={<ComparePage />} />
          <Route path="meet" element={<MeetingPage />} />
          <Route path="data/:section" element={<DataPage />} />
          <Route path="history" element={<HistoryPage />} />
          <Route path="statistics" element={<StatisticsPage />} />
          <Route path="planning" element={<PlanningPage />} />
          <Route path="choose-teachers" element={<ChooseTeachersPage />} />
          <Route path="pupils" element={<PupilsPage />} />
        </Routes>
      </div>
    </div>
  );
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Who else has this timetable open: their initials, and their names for a screen reader and on hover. */
function AlsoHere({ names }: { names: string[] }) {
  const label = `Also here: ${names.join(", ")}`;
  return (
    <div className="mr-2 flex items-center -space-x-2" title={label} role="img" aria-label={label}>
      {names.slice(0, 4).map((n, i) => (
        <span key={i} className="grid size-8 place-items-center rounded-full border-2 border-white bg-emerald-100 text-xs font-semibold text-emerald-800 dark:border-slate-950 dark:bg-emerald-500/20 dark:text-emerald-100">
          {n.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
        </span>
      ))}
      {names.length > 4 && <span className="grid size-8 place-items-center rounded-full border-2 border-white bg-slate-100 text-xs font-semibold dark:border-slate-950 dark:bg-slate-800">+{names.length - 4}</span>}
    </div>
  );
}

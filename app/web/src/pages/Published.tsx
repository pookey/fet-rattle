// A published timetable at /p/LINK: no sign-in, read only, for staff on a phone or at a desk. It shows one generation's weeks
// by teacher, students set or room, and prints them a page each. It never shows pupils' names (publicModel on the server).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { CalendarRange, CalendarX2, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { Calendar, DatedModel } from "../../../src/calendar/calendar";
import { api, type Placement } from "../api";
import { AllWeeks, namesOf, PrintButton, useLightWhilePrinting, ViewTabs, type PrintView } from "../components/AllWeeks";
import { useDatedWeeks, weekAt, WeekPicker } from "../components/DatedWeeks";
import { EmptyState, Spinner } from "../components/ui";
import { WeekGrid, type WeekModel } from "../components/WeekGrid";

interface PublishedTimetable {
  org: string;
  name: string;
  publishedAt: string;
  /** The terms, holidays and lesson times, if the school has set them. */
  calendar: Calendar | null;
  model: WeekModel & DatedModel & { institution: string; teachers: { name: string }[]; rooms: { name: string }[] };
  placements: Placement[];
}

export function Published({ link }: { link: string }) {
  useLightWhilePrinting();
  const p = useQuery({ queryKey: ["published", link], queryFn: () => api.get<PublishedTimetable>(`/p/${encodeURIComponent(link)}`), retry: false });
  const params = new URLSearchParams(window.location.search);
  const [view, setView] = useState<PrintView>((params.get("view") as PrintView) || "teachers");
  const [of, setOf] = useState<string | null>(params.get("of"));
  const [all, setAll] = useState(false);
  const [q, setQ] = useState("");
  const m = p.data?.model;
  // With dates, it opens on this week.
  const dates = useDatedWeeks(p.data?.calendar, m);
  const [week, setWeek] = useState<string | null | undefined>(undefined);
  const dated = dates && week !== null ? { calendar: dates.calendar, week: dates.weeks[weekAt(dates, week)] } : undefined;
  const views = useMemo(() => (m ? (["teachers", "students", "rooms"] as PrintView[]).filter((v) => namesOf(m, v).length > 0) : []), [m]);
  const shownView = views.includes(view) ? view : (views[0] ?? "teachers");
  const names = m ? namesOf(m, shownView) : [];
  const chosen = of && names.includes(of) ? of : names[0];
  const remember = (v: PrintView, o: string | null) => {
    const u = new URL(window.location.href);
    u.searchParams.set("view", v);
    if (o) u.searchParams.set("of", o);
    else u.searchParams.delete("of");
    window.history.replaceState(null, "", u.pathname + u.search);
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white print:hidden dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <span className="grid size-8 place-items-center rounded-lg bg-accent-600 text-white">
            <CalendarRange className="size-4.5" />
          </span>
          <div className="min-w-0">
            <div className="truncate font-semibold">{p.data ? p.data.model.institution || p.data.org : "Timetable"}</div>
            {p.data && <div className="muted truncate text-xs">{p.data.name}, published {new Date(p.data.publishedAt).toLocaleDateString()}</div>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6 print:max-w-none print:p-0">
        {p.isLoading ? (
          <div className="grid place-items-center py-20">
            <Spinner />
          </div>
        ) : !p.data || !m ? (
          <div className="card">
            <EmptyState icon={<CalendarX2 className="size-6" />} title="Nothing to show here">
              {(p.error as Error | null)?.message ?? "This link doesn't show a timetable."} Ask whoever sent it for a new one.
            </EmptyState>
          </div>
        ) : (
          <>
            <h1 className="sr-only">
              {p.data.name}: {shownView}
            </h1>
            <div className="flex flex-wrap items-center gap-3 print:hidden">
              <ViewTabs views={views} view={shownView} onChange={(v) => (setView(v), setOf(null), setQ(""), remember(v, null))} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-accent-600" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show all at once
              </label>
              <div className="flex-1" />
              <PrintButton />
            </div>
            {dates && <WeekPicker dates={dates} date={dated?.week.start ?? null} onChange={setWeek} />}
            {all ? (
              <AllWeeks model={m} placements={p.data.placements} view={shownView} names={names} dated={dated} />
            ) : (
              <div className="grid gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
                <div className="card flex max-h-[40vh] flex-col print:hidden md:max-h-[70vh]">
                  <div className="relative border-b border-slate-200 p-2 dark:border-slate-800">
                    <Search className="pointer-events-none absolute top-4.5 left-4.5 size-4 text-slate-400" />
                    <input className="input pl-8" placeholder="Find" aria-label="Find" value={q} onChange={(e) => setQ(e.target.value)} />
                  </div>
                  <ul className="flex-1 overflow-y-auto p-1">
                    {names
                      .filter((n) => n.toLowerCase().includes(q.toLowerCase()))
                      .map((n) => (
                        <li key={n}>
                          <button
                            aria-current={n === chosen ? "true" : undefined}
                            onClick={() => (setOf(n), remember(shownView, n))}
                            className={n === chosen ? "w-full truncate rounded-md bg-accent-50 px-2.5 py-1.5 text-left text-sm font-medium text-accent-700 dark:bg-accent-500/15 dark:text-accent-100" : "w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"}
                          >
                            {n}
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
                {chosen && <WeekGrid model={m} placements={p.data.placements} view={shownView} of={chosen} dated={dated} />}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

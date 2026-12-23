// Every week of one kind (all teachers, all students sets, or all rooms) one after another, a page each when printed.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { Printer } from "lucide-react";
import { useEffect } from "react";
import type { Placement } from "../api";
import type { Dated } from "./DatedWeeks";
import { WeekGrid, type View, type WeekModel } from "./WeekGrid";

export type PrintView = Exclude<View, "pupils">;
export const VIEW_NAMES: Record<PrintView, string> = { teachers: "Teachers", students: "Students", rooms: "Rooms" };

export function namesOf(model: WeekModel & { teachers: { name: string }[]; rooms: { name: string }[] }, view: PrintView): string[] {
  if (view === "teachers") return model.teachers.map((t) => t.name);
  if (view === "rooms") return model.rooms.map((r) => r.name);
  return model.studentsSets.map((s) => s.name);
}

/** Paper is white: a printed page is light whatever the screen's theme, and goes back after. */
export function useLightWhilePrinting() {
  useEffect(() => {
    const root = document.documentElement;
    let wasDark = false;
    const before = () => {
      wasDark = root.classList.contains("dark");
      root.classList.remove("dark");
    };
    const after = () => {
      if (wasDark) root.classList.add("dark");
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
}

export function ViewTabs({ views, view, onChange }: { views: PrintView[]; view: PrintView; onChange: (v: PrintView) => void }) {
  return (
    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm print:hidden dark:border-slate-700 dark:bg-slate-900" role="tablist">
      {views.map((v) => (
        <button key={v} role="tab" aria-selected={view === v} onClick={() => onChange(v)} className={clsx("rounded-md px-3 py-1.5 text-sm font-medium", view === v ? "bg-accent-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>
          {VIEW_NAMES[v]}
        </button>
      ))}
    </div>
  );
}

export function PrintButton() {
  return (
    <button className="btn-secondary print:hidden" onClick={() => window.print()}>
      <Printer className="size-4" /> Print
    </button>
  );
}

export function AllWeeks({ model, placements, view, names, dated }: { model: WeekModel; placements: Placement[]; view: PrintView; names: string[]; dated?: Dated }) {
  return (
    <div className="space-y-6 print:space-y-0">
      {names.map((n) => (
        <WeekGrid key={n} model={model} placements={placements} view={view} of={n} printing dated={dated} />
      ))}
    </div>
  );
}

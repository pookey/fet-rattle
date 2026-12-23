// Downloading a timetable's data, and a generated timetable, as FET's CSV files for spreadsheets (src/translator/csv.ts), with
// FET's three choices: the separator, the quotes, and whether the first line names the columns.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Job } from "../api";
import { Modal } from "./ui";

type Sep = "comma" | "semicolon" | "verticalbar";
type Quote = "double" | "single" | "none";

/** `job`: the generation whose timetable to include; without it, the newest one, if any. */
export function CsvDialog({ open, onOpenChange, org, tt, job }: { open: boolean; onOpenChange: (o: boolean) => void; org: string; tt: string; job?: string }) {
  const jobs = useQuery({ queryKey: ["jobs", org, tt], queryFn: () => api.get<Job[]>(`/orgs/${org}/timetables/${tt}/jobs`), enabled: open && !job });
  const generated = !!job || (jobs.data ?? []).some((j) => j.state === "finished" || j.state === "stopped");
  const [sep, setSep] = useState<Sep>("comma");
  const [quote, setQuote] = useState<Quote>("double");
  const [head, setHead] = useState(true);
  const [withTimetable, setWithTimetable] = useState(true);
  useEffect(() => {
    if (open) setWithTimetable(true);
  }, [open]);
  const params = new URLSearchParams({ sep, quote, head: head ? "1" : "0", ...(generated && withTimetable ? { job: job ?? "latest" } : {}) });
  const radios = <T extends string>(name: string, value: T, set: (v: T) => void, options: [T, string][]) => (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {options.map(([v, label]) => (
        <label key={v} className="flex items-center gap-1.5">
          <input type="radio" name={name} checked={value === v} onChange={() => set(v)} /> {label}
        </label>
      ))}
    </div>
  );
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Download for spreadsheets"
      description="FET's CSV files: activity tags, rooms and buildings, subjects, teachers, students, activities, their totals, teachers' unavailable times and the timetable, in one .zip. FET can import most of them again."
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="label">Separate fields with</legend>
          {radios("csv-sep", sep, setSep, [["comma", "Commas"], ["semicolon", "Semicolons"], ["verticalbar", "Vertical bars"]])}
        </fieldset>
        <fieldset>
          <legend className="label">Put text in</legend>
          {radios("csv-quote", quote, setQuote, [["double", "Double quotes"], ["single", "Single quotes"], ["none", "No quotes"]])}
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={head} onChange={(e) => setHead(e.target.checked)} /> The first line names the columns
        </label>
        {generated && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withTimetable} onChange={(e) => setWithTimetable(e.target.checked)} />
            {job ? "Include the timetable shown" : "Include the newest generated timetable"}
          </label>
        )}
        {!generated && !jobs.isLoading && <p className="text-xs text-slate-600 dark:text-slate-300">Generate a timetable to include it too.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <a className="btn-primary" href={`/api/v1/orgs/${org}/timetables/${tt}/csv?${params}`} onClick={() => onOpenChange(false)}>
            <Download className="size-4" /> Download .zip
          </a>
        </div>
      </div>
    </Modal>
  );
}

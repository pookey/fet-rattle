// Every week of a generation, one kind at a time, as sheets of paper: /o/ORG/t/TT/print?job=JOB&view=teachers. What is chosen here
// shows at once; saved, it is how everyone and the published link print this timetable (src/print/settings.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ImageUp, Trash2 } from "lucide-react";
import { useDeferredValue, useId, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { PAPERS, PRINT_DEFAULTS, schoolName, type PrintSettings } from "../../../../src/print/settings";
import type { WeekView } from "../../../../src/print/week";
import { api, type Job, type Me } from "../../api";
import { useDatedWeeks, weekAt, WeekPicker } from "../../components/DatedWeeks";
import { namesOf, PrintButton, PrintedWeeks, useLightWhilePrinting, ViewTabs, withLessons } from "../../components/PrintedWeeks";
import { Alert, plural, Spinner } from "../../components/ui";
import { useModel, useModelAt, useTimetableIds, useTimetableInfo } from "../../useTimetable";
import { placementsOfFile } from "./Grid";

export function PrintPage() {
  useLightWhilePrinting();
  const { org, tt } = useTimetableIds();
  const [params, setParams] = useSearchParams();
  const source = params.get("job") ?? "file";
  const jobId = source !== "file" ? source : undefined;
  const info = useTimetableInfo();
  const head = useModel();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/me") });
  const job = useQuery({ queryKey: ["job", org, jobId], queryFn: () => api.get<Job>(`/orgs/${org}/jobs/${jobId}`), enabled: !!jobId });
  const atJob = useModelAt(jobId ? job.data?.revision : undefined);
  const model = jobId ? atJob.data?.model : head.data?.model;
  const placements = useMemo(() => (jobId ? (job.data?.result?.placements ?? []) : head.data ? placementsOfFile(head.data.model) : []), [jobId, job.data, head.data]);
  /** What was changed here and isn't saved. */
  const [changed, setChanged] = useState<Partial<PrintSettings>>({});
  const saved = info.data?.print;
  const settings = useMemo<PrintSettings>(() => ({ ...PRINT_DEFAULTS, ...saved, ...changed }), [saved, changed]);
  const drawn = useDeferredValue(settings);
  const [left, setLeft] = useState<Record<string, Set<string>>>({});
  const [long, setLong] = useState(0);
  // With term dates, one week can be printed by its dates.
  const dates = useDatedWeeks(info.data?.calendar, model);
  const week = params.get("week");
  const dated = useMemo(() => (dates && week ? { calendar: dates.calendar, week: dates.weeks[weekAt(dates, week)] } : undefined), [dates, week]);
  const go = (view: string, week: string | null) => setParams({ ...(jobId ? { job: jobId } : {}), view, ...(week ? { week } : {}) }, { replace: true });
  const views = model ? (["teachers", "students", "rooms"] as WeekView[]).filter((v) => namesOf(model, v).length > 0) : [];
  const view = views.includes(params.get("view") as WeekView) ? (params.get("view") as WeekView) : (views[0] ?? "teachers");
  const all = useMemo(() => (model ? (settings.skipEmpty ? withLessons(model, placements, view, namesOf(model, view)) : namesOf(model, view)) : []), [model, placements, view, settings.skipEmpty]);
  const names = useMemo(() => all.filter((n) => !left[view]?.has(n)), [all, left, view]);
  if (!model || !info.data || (jobId && !job.data)) {
    const error = job.error ?? info.error ?? head.error ?? atJob.error;
    return <div className="grid h-screen place-items-center">{error ? <Alert tone="error">{(error as Error).message}</Alert> : <Spinner />}</div>;
  }
  const orgName = me.data?.orgs.find((o) => o.id === org)?.name ?? "";
  const made = job.data?.finishedAt;
  return (
    <main className="mx-auto max-w-[96rem] space-y-4 px-4 py-6 print:max-w-none print:space-y-0 print:p-0">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link className="btn-ghost" to={`/o/${org}/t/${tt}/view${jobId ? `?job=${jobId}` : ""}`}>
          <ChevronLeft className="size-4" /> Back
        </Link>
        <h1 className="text-lg font-semibold">Print {info.data.name}</h1>
        <ViewTabs views={views} view={view} onChange={(v) => go(v, week)} />
        <div className="flex-1" />
        {placements.length > 0 && names.length > 0 && <span className="muted text-sm">{plural(Math.ceil(names.length / drawn.perPage), "sheet")}</span>}
        <PrintButton primary />
      </div>
      {dates && <WeekPicker dates={dates} date={dated?.week.start ?? null} onChange={(d) => go(view, d)} />}
      {placements.length ? (
        <div className="grid gap-6 lg:grid-cols-[19rem_minmax(0,1fr)] print:block">
          <SettingsPanel
            settings={settings}
            change={(c) => setChanged({ ...changed, ...c })}
            unsaved={Object.entries(changed).some(([k, v]) => ({ ...PRINT_DEFAULTS, ...saved })[k as keyof PrintSettings] !== v)}
            onSaved={() => setChanged({})}
            placeholder={schoolName({ school: "" }, model.institution, orgName)}
          >
            <People key={view} all={all} left={left[view] ?? new Set()} onChange={(s) => setLeft({ ...left, [view]: s })} />
          </SettingsPanel>
          <div className="min-w-0 space-y-3">
            {long > 0 && (
              <div className="print:hidden">
                <Alert tone="warning">
                  {long === 1 ? "One week has" : `${long} weeks have`} too much in {long === 1 ? "it" : "them"} for the space, even in the smallest text, and will run on to another sheet. Try larger paper, fewer weeks on a sheet, or no notes.
                </Alert>
              </div>
            )}
            {names.length ? (
              <PrintedWeeks
                model={model}
                placements={placements}
                view={view}
                names={names}
                dated={dated}
                settings={drawn}
                school={schoolName(drawn, model.institution, orgName)}
                logo={info.data.logo ? `/api/v1/orgs/${org}/logo?v=${info.data.logo}` : null}
                stamp={`${info.data.name}${made ? `, made ${new Date(made).toLocaleDateString(undefined, { dateStyle: "medium" })}` : ""}`}
                onLong={setLong}
              />
            ) : (
              <Alert tone="info">Nothing is chosen to print.</Alert>
            )}
          </div>
        </div>
      ) : (
        <Alert tone="info">There's no timetable to print yet.</Alert>
      )}
    </main>
  );
}

function SettingsPanel({ settings: s, change, unsaved, onSaved, placeholder, children }: { settings: PrintSettings; change: (c: Partial<PrintSettings>) => void; unsaved: boolean; onSaved: () => void; placeholder: string; children: ReactNode }) {
  const { org, tt } = useTimetableIds();
  const info = useTimetableInfo().data!;
  const qc = useQueryClient();
  const id = useId();
  const canEdit = info.role !== "viewer";
  const refresh = () => qc.invalidateQueries({ queryKey: ["timetable", org, tt] });
  const save = useMutation({
    mutationFn: () => api.put(`/orgs/${org}/timetables/${tt}/print`, s),
    onSuccess: async () => {
      await refresh();
      onSaved();
    },
  });
  const setLogo = useMutation({ mutationFn: async (f: File | null) => (f ? api.putFile(`/orgs/${org}/logo`, await smallPicture(f)) : api.del(`/orgs/${org}/logo`)), onSuccess: refresh });
  const error = (save.error ?? setLogo.error) as Error | null;
  const tick = (key: "notes" | "comments" | "colours" | "trimHours" | "skipEmpty" | "rightToLeft" | "logo", label: string) => (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-accent-600" checked={s[key]} onChange={(e) => change({ [key]: e.target.checked })} /> {label}
    </label>
  );
  return (
    <div className="card space-y-4 self-start p-4 print:hidden">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor={`${id}paper`}>Paper</label>
          <select id={`${id}paper`} className="input" value={s.paper} onChange={(e) => change({ paper: e.target.value as PrintSettings["paper"] })}>
            {Object.keys(PAPERS).map((p) => <option key={p}>{p}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${id}turn`}>Turned</label>
          <select id={`${id}turn`} className="input" value={s.orientation} onChange={(e) => change({ orientation: e.target.value as PrintSettings["orientation"] })}>
            <option value="landscape">Landscape</option>
            <option value="portrait">Portrait</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${id}per`}>Weeks on a sheet</label>
          <select id={`${id}per`} className="input" value={s.perPage} onChange={(e) => change({ perPage: Number(e.target.value) as PrintSettings["perPage"] })}>
            {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${id}names`}>Names</label>
          <select id={`${id}names`} className="input" value={s.names} onChange={(e) => change({ names: e.target.value as PrintSettings["names"] })}>
            <option value="short">Short</option>
            <option value="long">Long</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`${id}school`}>School's name</label>
        <input id={`${id}school`} className="input" maxLength={200} placeholder={placeholder} value={s.school} onChange={(e) => change({ school: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor={`${id}heading`}>Under the name</label>
        <textarea id={`${id}heading`} className="input" rows={2} maxLength={1000} placeholder="Such as: Autumn term, from 7 September" value={s.heading} onChange={(e) => change({ heading: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor={`${id}footer`}>Note at the foot</label>
        <textarea id={`${id}footer`} className="input" rows={2} maxLength={1000} value={s.footer} onChange={(e) => change({ footer: e.target.value })} />
      </div>
      <div className="space-y-2">
        <div className="label">Logo</div>
        {info.logo && (
          <div className="flex items-center gap-3">
            <img src={`/api/v1/orgs/${org}/logo?v=${info.logo}`} alt="Your logo" className="h-12 max-w-36 rounded border border-slate-200 bg-white object-contain p-1" />
            {canEdit && (
              <button type="button" className="btn-ghost py-1.5" onClick={() => setLogo.mutate(null)} disabled={setLogo.isPending}>
                <Trash2 className="size-4" /> Remove
              </button>
            )}
          </div>
        )}
        {info.logo && tick("logo", "Print the logo")}
        {canEdit ? (
          <label className="btn-secondary cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-500">
            <ImageUp className="size-4" /> {info.logo ? "Change" : "Add a logo"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) setLogo.mutate(f);
              }}
            />
          </label>
        ) : (
          !info.logo && <p className="muted text-sm">None yet. An editor can add one.</p>
        )}
        {canEdit && <p className="muted text-xs">Shared by all your organisation's timetables.</p>}
      </div>
      <div className="space-y-2">
        {tick("notes", "Notes on who teaches what")}
        {tick("comments", "FET's comments on each teacher, class or room")}
        {tick("colours", "Colours")}
        {tick("trimHours", "Leave out early and late hours nobody uses")}
        {tick("skipEmpty", "Leave out anyone with no lessons")}
        {tick("rightToLeft", "Right to left")}
      </div>
      {children}
      {error && <Alert tone="error">{error.message}</Alert>}
      {canEdit ? (
        <div className="space-y-1.5">
          <button type="button" className="btn-secondary w-full" disabled={!unsaved || save.isPending} onClick={() => save.mutate()}>
            {unsaved ? "Save for everyone" : "Saved"}
          </button>
          <p className="muted text-xs">Saved settings are also used by the published link, which then includes any long names or comments these pages show.</p>
        </div>
      ) : (
        <p className="muted text-xs">Your changes here are for your own printing. Only editors can save them for everyone.</p>
      )}
    </div>
  );
}

/** Whose weeks to print. Not saved: it is for this time only. */
function People({ all, left, onChange }: { all: string[]; left: Set<string>; onChange: (left: Set<string>) => void }) {
  const [q, setQ] = useState("");
  const found = all.filter((n) => n.toLowerCase().includes(q.toLowerCase()));
  const chosen = all.filter((n) => !left.has(n)).length;
  const set = (names: string[], on: boolean) => {
    const next = new Set(left);
    for (const n of names) if (on) next.delete(n); else next.add(n);
    onChange(next);
  };
  return (
    <details className="rounded-lg border border-slate-200 text-sm dark:border-slate-700">
      <summary className="cursor-pointer px-3 py-2 font-medium">{chosen === all.length ? `Printing all ${all.length}` : `Printing ${chosen} of ${all.length}`}</summary>
      <div className="space-y-2 border-t border-slate-200 p-3 dark:border-slate-700">
        <input className="input" placeholder="Find" aria-label="Find whose weeks to print" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex gap-2">
          <button type="button" className="btn-ghost px-2 py-1" onClick={() => set(found, true)}>All</button>
          <button type="button" className="btn-ghost px-2 py-1" onClick={() => set(found, false)}>None</button>
        </div>
        <ul className="max-h-56 space-y-1 overflow-y-auto" tabIndex={0} aria-label="Whose weeks to print">
          {found.map((n) => (
            <li key={n}>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-accent-600" checked={!left.has(n)} onChange={(e) => set([n], e.target.checked)} /> <span className="truncate">{n}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

/** The picture as a PNG of at most 800 by 400 pixels, plenty for 16 mm on paper; this also turns an SVG into a plain picture. */
async function smallPicture(f: File): Promise<Blob> {
  const url = await new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(r.result as string);
    r.onerror = () => fail(new Error("The file could not be read"));
    r.readAsDataURL(f);
  });
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => {
    throw new Error("This browser can't open that picture. Try a PNG or JPEG.");
  });
  // An SVG may have no size of its own.
  const [w, h] = [img.naturalWidth || 400, img.naturalHeight || 400];
  for (let most = 1; most > 0.1; most /= 1.5) {
    const k = Math.min(f.type === "image/svg+xml" ? Infinity : 1, 800 / w, 400 / h) * most;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((done) => c.toBlob(done, "image/png"));
    if (b && b.size <= 500_000) return b;
  }
  throw new Error("The picture could not be made small enough");
}

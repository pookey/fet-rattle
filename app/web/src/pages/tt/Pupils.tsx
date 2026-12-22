// Pupils and the classes each takes, by year. The app works out FET's subgroups from them (src/pupils/derive.ts): one for each
// set of classes some pupil takes. Pupils' names stay in the app and never go into the .fet file.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { FileUp, Pencil, Plus, Search, Trash2, UserRound } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { api, type FetModel, type PupilRow, type PupilsResponse } from "../../api";
import { Alert, EmptyState, Modal, Spinner, plural } from "../../components/ui";
import { MultiPick, TextField, useCanEdit } from "../../edit";
import { readPupilsCsv, type CsvPupil } from "../../../../src/pupils/csv";
import { useModel, useTimetableIds, useTimetableInfo } from "../../useTimetable";

type Entry = { id?: string; name: string; code: string; classes: string[] };

function usePupils() {
  const { org, tt } = useTimetableIds();
  const rev = useTimetableInfo().data?.headRevision;
  return useQuery({ queryKey: ["pupils", org, tt, rev], queryFn: () => api.get<PupilsResponse>(`/orgs/${org}/timetables/${tt}/pupils?rev=${rev}`), enabled: rev !== undefined });
}

/** Saves one year's whole list as a new revision. */
function useSaveYear() {
  const { org, tt } = useTimetableIds();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ year, pupils }: { year: string; pupils: Entry[] }) => api.put<{ revision: number }>(`/orgs/${org}/timetables/${tt}/pupils/${encodeURIComponent(year)}`, { pupils }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["timetable", org, tt] });
      qc.invalidateQueries({ queryKey: ["timetables", org] });
      qc.invalidateQueries({ queryKey: ["revisions", org, tt] });
    },
  });
}

const toEntry = (p: PupilRow): Entry => ({ id: p.id, name: p.name ?? "", code: p.code, classes: p.classes });

/** The year's classes: its groups, without the subgroups the app made. */
function classesOf(m: FetModel, year: string) {
  return m.studentsSets.find((s) => s.name === year && s.level === 0)?.below ?? [];
}

function PupilDialog({ open, onOpenChange, model, year, list, at }: { open: boolean; onOpenChange: (o: boolean) => void; model: FetModel; year: string; list: Entry[]; at?: number }) {
  const save = useSaveYear();
  const old = at === undefined ? undefined : list[at];
  const [name, setName] = useState(old?.name ?? "");
  const [code, setCode] = useState(old?.code ?? "");
  const [classes, setClasses] = useState<string[]>(old?.classes ?? []);
  const [extra, setExtra] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const options = [...new Set([...classesOf(model, year), ...classes])];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setProblem("Every pupil needs a name");
    if (!classes.length) return setProblem("Choose at least one class");
    const me: Entry = { id: old?.id, name: name.trim(), code: code.trim(), classes };
    const next = at === undefined ? [...list, me] : list.map((p, i) => (i === at ? me : p));
    save.mutate({ year, pupils: next }, { onSuccess: () => onOpenChange(false) });
  };
  const error = problem ?? (save.error as Error | null)?.message;
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={old ? `Change ${old.name || "this pupil"}` : `Add a pupil to ${year}`} description="Their name stays in this app. FET is only told how many pupils take each set of classes.">
      <form onSubmit={submit} className="space-y-4">
        <TextField id="pupil-name" label="Name" value={name} onChange={setName} autoFocus />
        <TextField id="pupil-code" label="The school's reference (optional)" value={code} onChange={setCode} />
        <MultiPick id="pupil-classes" label="Classes" options={options} value={classes} onChange={setClasses} />
        <div>
          <label className="label" htmlFor="pupil-new-class">
            A class that isn't listed yet
          </label>
          <div className="flex gap-2">
            <input id="pupil-new-class" className="input" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="For example: Set 2 Maths" />
            <button
              type="button"
              className="btn-secondary shrink-0"
              onClick={() => {
                const c = extra.trim();
                if (c && !classes.includes(c)) setClasses([...classes, c]);
                setExtra("");
              }}
            >
              Add
            </button>
          </div>
          <p className="muted mt-1 text-xs">A new class becomes a group of {year} when you save.</p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button className="btn-primary" disabled={save.isPending}>
            {save.isPending && <Spinner className="size-4 text-white" />} Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** A CSV upload: read in the browser, shown, then saved year by year. A pupil already listed (same code, or same name when there
 * is no code) keeps their record; a year in the file has its list replaced. */
function UploadDialog({ open, onOpenChange, current, years }: { open: boolean; onOpenChange: (o: boolean) => void; current: PupilsResponse | undefined; years: string[] }) {
  const save = useSaveYear();
  const [rows, setRows] = useState<CsvPupil[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const byYear = useMemo(() => {
    const m = new Map<string, CsvPupil[]>();
    for (const r of rows ?? []) m.set(r.year, [...(m.get(r.year) ?? []), r]);
    return m;
  }, [rows]);
  const unknown = [...byYear.keys()].filter((y) => !years.includes(y));
  const read = async (f: File | undefined) => {
    setRows(null);
    setProblem(null);
    if (!f) return;
    const r = readPupilsCsv(await f.text());
    if (!r.ok) return setProblem(r.error);
    setRows(r.pupils);
  };
  const go = async () => {
    setProblem(null);
    setDone(0);
    try {
      for (const [year, list] of byYear) {
        const old = current?.years.find((y) => y.year === year)?.pupils ?? [];
        const match = (p: CsvPupil) => old.find((o) => (p.code ? o.code === p.code : !o.code && o.name === p.name));
        await save.mutateAsync({ year, pupils: list.map((p) => ({ id: match(p)?.id, name: p.name, code: p.code, classes: p.classes })) });
        setDone((d) => d + 1);
      }
      onOpenChange(false);
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Upload pupils" description="A spreadsheet saved as CSV, one row for each pupil." wide>
      <div className="space-y-4 text-sm">
        <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
          <p className="font-medium">The first row names the columns:</p>
          <ul className="mt-1 list-disc pl-5">
            <li>
              <b>Name</b> and <b>Year</b> are needed; <b>Code</b>, the school's own reference, is optional.
            </li>
            <li>
              Every other column, such as <i>Tutor group</i> or <i>Block A</i>, holds a class the pupil takes, or nothing.
            </li>
            <li>
              Or put all of a pupil's classes in one <b>Classes</b> column, separated by semicolons.
            </li>
          </ul>
        </div>
        <label className="label" htmlFor="pupils-csv">
          The file
        </label>
        <input id="pupils-csv" type="file" accept=".csv,text/csv" className="block text-sm" onChange={(e) => read(e.target.files?.[0])} />
        {rows && (
          <div>
            <p>
              {plural(rows.length, "pupil")} in {plural(byYear.size, "year")}:{" "}
              {[...byYear].map(([y, l]) => `${y} (${l.length})`).join(", ")}. Saving replaces these years' lists.
            </p>
            {unknown.length > 0 && <Alert tone="error">{`This timetable has no year called ${unknown.map((y) => `"${y}"`).join(", ")}. Add it under Students first, or correct the file.`}</Alert>}
          </div>
        )}
        {problem && <Alert tone="error">{problem}</Alert>}
        {save.isPending && <p className="muted">Saved {done} of {byYear.size} years…</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!rows || unknown.length > 0 || save.isPending} onClick={go}>
            {save.isPending && <Spinner className="size-4 text-white" />} Save
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function PupilsPage() {
  const model = useModel();
  const pupils = usePupils();
  const save = useSaveYear();
  const { org, tt } = useTimetableIds();
  const canEdit = useCanEdit();
  const m = model.data?.model;
  const years = m?.years ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const year = chosen ?? pupils.data?.years[0]?.year ?? years[0];
  const [q, setQ] = useState("");
  const [dialog, setDialog] = useState<{ at?: number } | null>(null);
  const [upload, setUpload] = useState(false);
  const [confirm, setConfirm] = useState<number | null>(null);
  if (model.isLoading || pupils.isLoading || !m) return <Spinner />;
  const yp = pupils.data?.years.find((y) => y.year === year);
  const list = (yp?.pupils ?? []).map(toEntry);
  const rows = yp?.pupils ?? [];
  const shown = rows.map((p, i) => [p, i] as const).filter(([p]) => `${p.name ?? ""} ${p.code} ${p.classes.join(" ")}`.toLowerCase().includes(q.toLowerCase()));
  const combos = new Map<string, number>();
  for (const p of rows) combos.set(p.subgroup, (combos.get(p.subgroup) ?? 0) + 1);

  const takeOut = async (i: number) => {
    const p = rows[i];
    await save.mutateAsync({ year: year!, pupils: list.filter((_, k) => k !== i) });
    await api.del(`/orgs/${org}/timetables/${tt}/pupils/${p.id}`).catch(() => null); // an older revision may still have them in a class
    setConfirm(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Pupils</h2>
          <p className="muted max-w-2xl text-sm">
            List each pupil and the classes they take. The app works out the subgroups FET needs, one for each set of classes some pupil takes, so no pupil is ever timetabled in two places. Names stay here and are never put in the .fet file.
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => setUpload(true)}>
              <FileUp className="size-4" /> Upload CSV
            </button>
            {year && (
              <button className="btn-primary" onClick={() => setDialog({})}>
                <Plus className="size-4" /> Add a pupil
              </button>
            )}
          </div>
        )}
      </div>
      {!years.length ? (
        <div className="card">
          <EmptyState icon={<UserRound className="size-6" />} title="Add a year first">
            Pupils belong to a year. Add one under Students.
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label className="label mb-0" htmlFor="pupils-year">
              Year
            </label>
            <select id="pupils-year" className="input w-auto" value={year} onChange={(e) => setChosen(e.target.value)}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y} {pupils.data?.years.find((x) => x.year === y) ? `(${pupils.data.years.find((x) => x.year === y)!.pupils.length})` : ""}
                </option>
              ))}
            </select>
            {rows.length > 0 && (
              <span className="muted text-sm">
                {plural(rows.length, "pupil")}, {plural(combos.size, "combination")} of classes, so {plural(combos.size, "subgroup")} for FET
              </span>
            )}
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="card overflow-hidden">
              {!rows.length ? (
                <EmptyState icon={<UserRound className="size-6" />} title={`No pupils in ${year} yet`}>
                  Add them one by one, or upload a spreadsheet saved as CSV.
                </EmptyState>
              ) : (
                <>
                  <div className="relative border-b border-slate-200 p-2 dark:border-slate-800">
                    <Search className="pointer-events-none absolute top-4.5 left-4.5 size-4 text-slate-400" />
                    <input className="input pl-8" placeholder="Find a pupil or class" aria-label="Find a pupil or class" value={q} onChange={(e) => setQ(e.target.value)} />
                  </div>
                  <div className="max-h-[65vh] overflow-auto" tabIndex={0} role="region" aria-label={`Pupils of ${year}`}>
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-medium">Name</th>
                          <th className="px-3 py-2 font-medium">Reference</th>
                          <th className="px-3 py-2 font-medium">Classes</th>
                          {canEdit && <th className="px-3 py-2" aria-label="Actions" />}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {shown.map(([p, i]) => (
                          <tr key={p.id}>
                            <td className={clsx("px-3 py-2", !p.name && "muted italic")}>{p.name ?? "A removed pupil"}</td>
                            <td className="muted px-3 py-2">{p.code}</td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-1">
                                {p.classes.map((c) => (
                                  <span key={c} className="badge bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                    {c}
                                  </span>
                                ))}
                              </div>
                            </td>
                            {canEdit && (
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <button className="btn-ghost p-1.5" aria-label={`Change ${p.name ?? "this pupil"}`} onClick={() => setDialog({ at: i })}>
                                  <Pencil className="size-4" />
                                </button>
                                <button className="btn-ghost p-1.5" aria-label={`Remove ${p.name ?? "this pupil"}`} onClick={() => setConfirm(i)}>
                                  <Trash2 className="size-4" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
            {rows.length > 0 && (
              <div className="card h-fit">
                <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold dark:border-slate-800">Subgroups for FET</div>
                <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto text-sm dark:divide-slate-800" tabIndex={0} aria-label="Subgroups for FET">
                  {[...combos].sort((a, b) => b[1] - a[1]).map(([sg, n]) => (
                    <li key={sg} className="flex justify-between gap-3 px-4 py-2">
                      <span className="min-w-0 break-words">{sg}</span>
                      <span className="muted shrink-0 tabular-nums">{n}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
      {dialog && year && <PupilDialog key={dialog.at ?? "new"} open onOpenChange={(o) => !o && setDialog(null)} model={m} year={year} list={list} at={dialog.at} />}
      {upload && <UploadDialog open onOpenChange={setUpload} current={pupils.data} years={years} />}
      {confirm !== null && (
        <Modal open onOpenChange={(o) => !o && setConfirm(null)} title={`Remove ${rows[confirm]?.name ?? "this pupil"}?`} description="They come out of their classes, and their name is deleted from the app. Older revisions keep their classes, without a name.">
          {save.error && <Alert tone="error">{(save.error as Error).message}</Alert>}
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button className="btn-danger" disabled={save.isPending} onClick={() => takeOut(confirm)}>
              Remove
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

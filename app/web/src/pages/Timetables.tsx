import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CalendarDays, FileUp, Search, Sparkles } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, ApiError, type ExampleFile, type Message, type TimetableListItem } from "../api";
import { Alert, EmptyState, Modal, Spinner, timeAgo } from "../components/ui";

type Imported = { id: string; messages: Message[] };

export function Timetables() {
  const { org } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [error, setError] = useState<{ text: string; messages?: Message[] } | null>(null);
  const list = useQuery({ queryKey: ["timetables", org], queryFn: () => api.get<TimetableListItem[]>(`/orgs/${org}/timetables`) });

  const done = (r: Imported) => {
    qc.invalidateQueries({ queryKey: ["timetables", org] });
    navigate(`/o/${org}/t/${r.id}`, { state: { messages: r.messages } });
  };
  const fail = (e: unknown) => setError({ text: (e as Error).message, messages: e instanceof ApiError ? e.body?.messages : undefined });

  const upload = useMutation({
    mutationFn: (f: File) => api.upload<Imported>(`/orgs/${org}/timetables?name=${encodeURIComponent(f.name)}`, f),
    onSuccess: done,
    onError: fail,
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Timetables</h1>
          <p className="muted mt-1 text-sm">Import a FET file, or start from one of FET's examples.</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={() => setExamplesOpen(true)}>
            <Sparkles className="size-4" /> Try an example
          </button>
          <button className="btn-primary" onClick={() => fileInput.current?.click()} disabled={upload.isPending}>
            {upload.isPending ? <Spinner className="size-4 text-white" /> : <FileUp className="size-4" />} Import .fet file
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".fet,application/xml,text/xml"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) {
                setError(null);
                upload.mutate(f);
              }
            }}
          />
        </div>
      </div>

      {error && (
        <div className="mt-6">
          <Alert tone="error" title="The file couldn't be imported">
            {error.text}
          </Alert>
        </div>
      )}

      <div className="mt-6">
        {list.isLoading ? (
          <div className="grid place-items-center py-20">
            <Spinner />
          </div>
        ) : !list.data?.length ? (
          <div className="card">
            <EmptyState icon={<CalendarDays className="size-6" />} title="No timetables yet">
              Import a <code>.fet</code> file made with FET, or try one of FET's examples to see how it works.
            </EmptyState>
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.data.map((t) => (
              <li key={t.id}>
                <Link to={`/o/${org}/t/${t.id}`} className="card group block h-full p-5 transition hover:-translate-y-0.5 hover:border-accent-500/40 hover:shadow-md">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-50 text-accent-600 dark:bg-accent-500/10">
                      <CalendarDays className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold group-hover:text-accent-700 dark:group-hover:text-accent-100">{t.name}</div>
                      <div className="muted mt-0.5 truncate text-xs">{t.source}</div>
                    </div>
                  </div>
                  <div className="muted mt-4 flex items-center justify-between text-xs">
                    <span>Revision {t.headRevision}</span>
                    <span>Updated {timeAgo(t.updatedAt)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ExamplesDialog open={examplesOpen} onOpenChange={setExamplesOpen} org={org!} onDone={done} onError={fail} />
    </div>
  );
}

function ExamplesDialog({ open, onOpenChange, org, onDone, onError }: { open: boolean; onOpenChange: (o: boolean) => void; org: string; onDone: (r: Imported) => void; onError: (e: unknown) => void }) {
  const [q, setQ] = useState("");
  const examples = useQuery({ queryKey: ["examples"], queryFn: () => api.get<ExampleFile[]>("/examples"), enabled: open, staleTime: Infinity });
  const pick = useMutation({
    mutationFn: (p: string) => api.post<Imported>(`/orgs/${org}/timetables/from-example`, { path: p }),
    onSuccess: (r) => {
      onOpenChange(false);
      onDone(r);
    },
    onError: (e) => {
      onOpenChange(false);
      onError(e);
    },
  });
  const groups = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const m = new Map<string, ExampleFile[]>();
    for (const e of examples.data ?? []) {
      const hay = (e.path).toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      const list = m.get(e.group) ?? [];
      list.push(e);
      m.set(e.group, list);
    }
    return [...m.entries()];
  }, [examples.data, q]);
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Start from a FET example" description="FET comes with timetables from schools around the world. Pick one to import a copy." wide>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
        <input className="input pl-9" placeholder="Search by country, school or mode" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      {examples.isLoading ? (
        <div className="grid place-items-center py-10">
          <Spinner />
        </div>
      ) : !groups.length ? (
        <EmptyState icon={<BookOpen className="size-6" />} title={examples.data?.length ? "Nothing matches" : "No examples on this server"} />
      ) : (
        <div className="space-y-5">
          {groups.map(([g, items]) => (
            <section key={g}>
              <h3 className="muted mb-1.5 text-xs font-semibold tracking-wide uppercase">{g || "Examples"}</h3>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {items.map((e) => (
                  <li key={e.path}>
                    <button
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50 dark:hover:bg-slate-800/50"
                      disabled={pick.isPending}
                      onClick={() => pick.mutate(e.path)}
                    >
                      <span className="truncate font-medium">{e.name}</span>
                      <span className="muted shrink-0 text-xs">{pick.isPending && pick.variables === e.path ? <Spinner className="size-4" /> : `${Math.max(1, Math.round(e.size / 1024))} KB`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}

import { clsx } from "clsx";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { FileUp, Minus, MoreHorizontal, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { api, type ConstraintTypeInfo, type FetModel } from "../../api";
import { ActivityDialog, ConstraintDialog, EditDialog, MultiPick, Pick, RemoveDialog, TextField, useCanEdit, useEdit, useSchema, type Edit } from "../../edit";
import { MAX_ROOM_CAPACITY } from "../../../../src/edit/behaviours";
import { BEHAVIOURS } from "../../../../src/edit/behaviours";
import { Alert, Spinner } from "../../components/ui";
import { hueOf, useModel, useTimetableIds, type ModelResponse } from "../../useTimetable";
import { DivideYearDialog } from "./DivideYear";
import { ImportCsvDialog } from "./ImportCsv";
import type { CsvKind } from "../../../../src/edit/importcsv-format";
import { RedundantDialog, SpreadDialog } from "./SpreadTools";
import { GenerationOrder } from "./GenerationOrder";
import { TeacherTimesDialog } from "./TeacherTimes";
import { readOptions } from "../../../../src/edit/teacherchoice";
import { readTeacherTimes, WISH_MARK } from "../../../../src/edit/unavailable";

const wishConstraints = (m: FetModel) => m.timeConstraints.filter((c) => c.type === "ActivitiesPreferredTimeSlots" && c.comments.split("\n")[0] === WISH_MARK);
const wishCount = (m: FetModel) => wishConstraints(m).length;
/** Whether any teacher's wishes are in force. */
const wishesOn = (m: FetModel) => wishConstraints(m).some((c) => c.active);
function unavailableText(m: FetModel, teacher: string) {
  const t = readTeacherTimes(m, teacher);
  const parts = [t.must.length ? `${t.must.length} can't` : "", t.wish.length ? `${t.wish.length} rather not${t.wishActive ? "" : " (off)"}` : ""].filter(Boolean);
  return parts.join(", ");
}
function Unavailable({ model, teacher }: { model: FetModel; teacher: string }) {
  return <span className="text-sm whitespace-nowrap">{unavailableText(model, teacher)}</span>;
}

interface Column<T> {
  label: string;
  value: (row: T) => ReactNode;
  /** Text for searching and sorting. */
  text?: (row: T) => string;
  className?: string;
}

/** What an empty list is for, to say on it. */
const EMPTY: Partial<Record<string, string>> = {
  subject: "Add each subject taught, such as Maths or Art.",
  teacher: "Add each teacher; their lessons are added as activities.",
  tag: "Activity tags are optional labels for activities, such as Lab or Double, that some constraints use.",
};

function DataTable<T>({ rows, columns, empty, title, note, actions, rowActions }: { rows: T[]; columns: Column<T>[]; empty: string; title: string; note?: ReactNode; actions?: ReactNode; rowActions?: (row: T) => ReactNode }) {
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(300);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = useMemo(
    () => (words.length ? rows.filter((r) => { const hay = columns.map((c) => (c.text ? c.text(r) : String(c.value(r) ?? ""))).join(" ").toLowerCase(); return words.every((w) => hay.includes(w)); }) : rows),
    [rows, q],
  );
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="muted text-xs">
            {filtered.length === rows.length ? `${rows.length.toLocaleString()} in all` : `${filtered.length.toLocaleString()} of ${rows.length.toLocaleString()}`}
            {note ? <> · {note}</> : null}
          </p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
        {actions}
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <input className="input pl-9" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${title.toLowerCase()}`} />
        </div>
        </div>
      </div>
      {!rows.length ? (
        <p className="muted px-4 py-10 text-center text-sm">{empty}</p>
      ) : (
        <div className="max-h-[70vh] overflow-auto" tabIndex={0} role="region" aria-label={title}>
          <table className="table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.label} className={c.className}>
                    {c.label}
                  </th>
                ))}
                {rowActions && (
                  <th className="w-10">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map((r, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.label} className={c.className}>
                      {c.value(r)}
                    </td>
                  ))}
                  {rowActions && <td className="py-1 text-right">{rowActions(r)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length > limit && (
            <div className="p-3 text-center">
              <button className="btn-secondary" onClick={() => setLimit(limit + 1000)}>
                Show more ({(filtered.length - limit).toLocaleString()} left)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const Chips = ({ items, tone }: { items: string[]; tone?: boolean }) => (
  <div className="flex flex-wrap gap-1">
    {items.map((t) => (
      <span key={t} className={clsx("badge", tone ? "" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200")} style={tone ? { background: `oklch(0.94 0.05 ${hueOf(t)})`, color: `oklch(0.35 0.09 ${hueOf(t)})` } : undefined}>
        {t}
      </span>
    ))}
  </div>
);

const Bool = ({ v }: { v: boolean }) => <span className={clsx("badge", v ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-100" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300")}>{v ? "Yes" : "No"}</span>;

export function DataPage() {
  const { section } = useParams();
  const model = useModel();
  const schema = useSchema();
  if (!model.data) return <div className="grid place-items-center py-20">{model.isLoading ? <Spinner /> : null}</div>;
  return <Section section={section!} data={model.data} types={schema.data ?? []} />;
}

type Item = { label: string; onSelect: () => void; danger?: boolean };

function RowMenu({ label, items }: { label: string; items: Item[] }) {
  if (!items.length) return null;
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className="btn-ghost p-1" aria-label={`Actions for ${label}`}>
        <MoreHorizontal className="size-4" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} className="card z-50 min-w-48 p-1.5 shadow-lg">
          {items.map((it) => (
            <Menu.Item
              key={it.label}
              onSelect={it.onSelect}
              className={clsx("flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-slate-800", it.danger && "text-rose-700 dark:text-rose-300")}
            >
              {it.label}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

const WHAT_NAMES = { subject: "subject", tag: "activity tag", teacher: "teacher", students: "students set" } as const;
type What = keyof typeof WHAT_NAMES;

/** Which dialog is open, with what it is about. */
type Open =
  | { kind: "add"; what: What }
  | { kind: "addGroup"; year: string }
  | { kind: "addSubgroup"; year: string; group: string }
  | { kind: "rename"; what: What; name: string }
  | { kind: "remove"; label: string; edit: Edit }
  | { kind: "activity"; id?: number }
  | { kind: "constraint"; space: boolean; at?: number }
  | { kind: "details"; what: "subject" | "tag" | "teacher" | "students" | "room" | "building"; name: string }
  | { kind: "teacher"; name: string }
  | { kind: "times"; name: string }
  | { kind: "room"; name?: string }
  | { kind: "virtual"; name: string }
  | { kind: "real"; name: string }
  | { kind: "building"; name?: string }
  | { kind: "time" }
  | { kind: "number"; name: string }
  | { kind: "divide"; year: string }
  | { kind: "spread" }
  | { kind: "redundant" }
  | { kind: "import"; what: CsvKind }
  | null;

function NameDialog({ open, onClose, model }: { open: Open; onClose: () => void; model: FetModel }) {
  const [name, setName] = useState("");
  const [behavior, setBehavior] = useState("");
  const shown = !!open && (open.kind === "add" || open.kind === "addGroup" || open.kind === "addSubgroup" || open.kind === "rename");
  useEffect(() => {
    if (shown) {
      setName(open!.kind === "rename" ? open!.name : "");
      setBehavior("");
    }
  }, [shown, open]);
  if (!shown) return null;
  const o = open!;
  const title =
    o.kind === "add" ? (o.what === "students" ? "Add a year" : `Add a ${WHAT_NAMES[o.what]}`) : o.kind === "addGroup" ? `Add a group to ${o.year}` : o.kind === "addSubgroup" ? `Add a subgroup to ${o.group}` : `Rename ${o.name}`;
  const halves = o.kind === "add" && o.what === "teacher" && model.mode === "Mornings_Afternoons";
  return (
    <EditDialog
      open
      onOpenChange={(x) => !x && onClose()}
      title={title}
      description={o.kind === "addGroup" ? "A group of another year can be added too: the year then shares it." : undefined}
      submit={o.kind === "rename" ? "Rename" : "Add"}
      edit={() => {
        if (o.kind === "add") return { op: "add", what: o.what, name, ...(halves && behavior ? { behavior: behavior as (typeof BEHAVIOURS)[number] } : {}) };
        if (o.kind === "addGroup") return { op: "addGroup", year: o.year, name };
        if (o.kind === "addSubgroup") return { op: "addSubgroup", year: o.year, group: o.group, name };
        return { op: "rename", what: (o as { what: What }).what, name: (o as { name: string }).name, newName: name };
      }}
    >
      <TextField id="name" label="Name" value={name} onChange={setName} autoFocus />
      {halves && <Pick id="behavior" label="Mornings-afternoons behavior" options={BEHAVIOURS.map((b) => ({ value: b, label: b }))} value={behavior} onChange={setBehavior} none="Choose one" />}
    </EditDialog>
  );
}

/** Long name, code and comments, which every list has; and what else its own form sets. */
function DetailsDialog({ open, onClose, model }: { open: Open; onClose: () => void; model: FetModel }) {
  const o = open?.kind === "details" ? open : null;
  const lists = { subject: model.subjects, tag: model.activityTags, teacher: model.teachers, students: model.studentsSets, room: model.rooms, building: model.buildings };
  const x = o ? (lists[o.what] as { name: string; longName: string; code: string; comments: string }[]).find((y) => y.name === o.name) : undefined;
  const [longName, setLongName] = useState("");
  const [code, setCode] = useState("");
  const [comments, setComments] = useState("");
  useEffect(() => {
    if (x) (setLongName(x.longName), setCode(x.code), setComments(x.comments));
  }, [o?.name, o?.what]);
  if (!o || !x) return null;
  return (
    <EditDialog open onOpenChange={(v) => !v && onClose()} title={`Details of ${o.name}`} edit={() => ({ op: "details", what: o.what, name: o.name, longName, code, comments })}>
      <TextField id="d-long" label="Long name" value={longName} onChange={setLongName} autoFocus />
      <TextField id="d-code" label="Code" value={code} onChange={setCode} />
      <TextField id="d-comments" label="Comments" value={comments} onChange={setComments} multiline />
    </EditDialog>
  );
}

/** A teacher's subjects (in the order chosen, as TeacherSubjectsQualificationsForm keeps them) and target number of hours. Two edits,
 * as FET has two dialogs: the subjects first, then the target. */
function TeacherDialog({ open, onClose, model }: { open: Open; onClose: () => void; model: FetModel }) {
  const o = open?.kind === "teacher" ? open : null;
  const t = o ? model.teachers.find((x) => x.name === o.name) : undefined;
  const [subjects, setSubjects] = useState<string[]>([]);
  const [target, setTarget] = useState(0);
  const send = useEdit();
  useEffect(() => {
    if (t) (setSubjects(t.qualified), setTarget(t.target));
  }, [o?.name]);
  if (!o || !t) return null;
  return (
    <EditDialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`${t.name}: subjects and hours`}
      description="The subjects this teacher can teach, and how many hours a week they should teach. FET uses these when you ask it which teachers fit an activity."
      edit={() => {
        if (target === t.target) return { op: "teacherSubjects", name: t.name, subjects };
        if (JSON.stringify(subjects) === JSON.stringify(t.qualified)) return { op: "teacherTarget", name: t.name, target };
        // Both changed: the subjects now, the target with the dialog's own save.
        send.mutate({ op: "teacherSubjects", name: t.name, subjects });
        return { op: "teacherTarget", name: t.name, target };
      }}
    >
      <div>
        <label className="label" htmlFor="t-target">
          Target number of hours a week
        </label>
        <input id="t-target" className="input" type="number" min={0} max={model.days.length * model.hours.length} value={target} onChange={(e) => setTarget(Math.max(0, Number(e.target.value) || 0))} />
      </div>
      <MultiPick id="t-subjects" label="Qualified subjects" options={model.subjects.map((x) => x.name)} value={subjects} onChange={setSubjects} />
    </EditDialog>
  );
}

function RoomDialog({ open, onClose, model }: { open: Open; onClose: () => void; model: FetModel }) {
  const o = open?.kind === "room" ? open : null;
  const r = o?.name ? model.rooms.find((x) => x.name === o.name) : undefined;
  const [name, setName] = useState("");
  const [building, setBuilding] = useState("");
  const [capacity, setCapacity] = useState(MAX_ROOM_CAPACITY);
  useEffect(() => {
    if (o) (setName(r?.name ?? ""), setBuilding(r?.building ?? ""), setCapacity(Math.max(1, r?.capacity ?? MAX_ROOM_CAPACITY)));
  }, [o?.name, !!o]);
  if (!o) return null;
  return (
    <EditDialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={r ? `Room ${r.name}` : "Add a room"}
      description={r ? undefined : "Each room holds one activity at a time. For a large room that holds several at once, add one room for each."}
      submit={r ? "Save" : "Add"}
      edit={() => (r ? { op: "changeRoom", name: r.name, newName: name, building, capacity } : { op: "addRoom", name, building, capacity })}
    >
      <TextField id="r-name" label="Name" value={name} onChange={setName} autoFocus />
      <Pick id="r-building" label="Building" options={model.buildings.map((b) => ({ value: b.name, label: b.name }))} value={building} onChange={setBuilding} none="No building" />
      <div>
        <label className="label" htmlFor="r-capacity">
          Capacity (students)
        </label>
        <input id="r-capacity" className="input" type="number" min={1} max={MAX_ROOM_CAPACITY} value={capacity} onChange={(e) => setCapacity(Math.min(MAX_ROOM_CAPACITY, Math.max(1, Number(e.target.value) || 1)))} />
      </div>
    </EditDialog>
  );
}

function BuildingDialog({ open, onClose }: { open: Open; onClose: () => void }) {
  const o = open?.kind === "building" ? open : null;
  const [name, setName] = useState("");
  useEffect(() => setName(o?.name ?? ""), [o?.name, !!o]);
  if (!o) return null;
  return (
    <EditDialog open onOpenChange={(v) => !v && onClose()} title={o.name ? `Rename ${o.name}` : "Add a building"} submit={o.name ? "Rename" : "Add"} edit={() => (o.name ? { op: "renameBuilding", name: o.name, newName: name } : { op: "addBuilding", name })}>
      <TextField id="b-name" label="Name" value={name} onChange={setName} autoFocus />
    </EditDialog>
  );
}

/** The days and hours (DaysForm, HoursForm): their names, and how many there are. A new number repairs or removes the
 * constraints that no longer fit, as FET does; the dialog says how many first, as FET asks. */
function TimeDialog({ open, onClose, model }: { open: Open; onClose: () => void; model: FetModel }) {
  const shown = open?.kind === "time";
  const { org, tt } = useTimetableIds();
  type L = { name: string; longName: string }[];
  const [days, setDays] = useState<L>([]);
  const [hours, setHours] = useState<L>([]);
  const [realDays, setRealDays] = useState<L | null>(null);
  const [realHours, setRealHours] = useState<L | null>(null);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (shown) (setDays(model.days.map((x) => ({ ...x }))), setHours(model.hours.map((x) => ({ ...x }))), setRealDays(model.realDays?.map((x) => ({ ...x })) ?? null), setRealHours(model.realHours?.map((x) => ({ ...x })) ?? null), setMoved(false));
  }, [shown]);
  const edit: Edit = { op: "timeNames", days, hours, realDays, realHours };
  const counts = days.length !== model.days.length || hours.length !== model.hours.length;
  const takes = useQuery({
    queryKey: ["preview", org, tt, JSON.stringify(edit)],
    queryFn: () => api.post<{ takes: { timeConstraints: number; spaceConstraints: number; modified?: number } | null }>(`/orgs/${org}/timetables/${tt}/edits/preview`, { edit }),
    enabled: shown && counts,
    gcTime: 0,
  });
  if (!shown) return null;
  // In the mornings-afternoons mode, the real days follow the days (half as many) and the real hours the hours (twice as many), named
  // as FET names new ones (DaysForm::numberOfRealDaysChanged, HoursForm::numberOfRealHoursChanged).
  const fit = (list: L | null, n: number, long: string): L | null => (list ? [...list.slice(0, n), ...Array.from({ length: Math.max(0, n - list.length) }, (_, i) => ({ name: String(list.length + i + 1), longName: `${long} ${list.length + i + 1}` }))] : null);
  const changeDays = (l: L) => (setDays(l), setRealDays((r) => fit(r, Math.trunc(l.length / 2), "Real day")));
  const changeHours = (l: L) => (setHours(l), setRealHours((r) => fit(r, 2 * l.length, "Real hour")));
  const t = counts ? takes.data?.takes : null;
  const removed = t ? t.timeConstraints + t.spaceConstraints : 0;
  const table = (title: string, list: L, set: (l: L) => void, long: string | null) => (
    <fieldset>
      <legend className="label">
        {title} <span className="muted font-normal">({list.length})</span>
      </legend>
      <div className="space-y-1.5">
        {list.map((x, i) => (
          <div key={i} className={`grid ${long ? "grid-cols-[2rem_1fr_1fr_2rem]" : "grid-cols-[2rem_1fr_1fr]"} items-center gap-2`}>
            <span className="muted text-right text-xs tabular-nums">{i + 1}</span>
            <input className="input py-1.5" aria-label={`${title}: name ${i + 1}`} value={x.name} onChange={(e) => set(list.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
            <input className="input py-1.5" aria-label={`${title}: long name ${i + 1}`} placeholder="Long name" value={x.longName} onChange={(e) => set(list.map((y, j) => (j === i ? { ...y, longName: e.target.value } : y)))} />
            {long && (
              <button type="button" className="btn-ghost px-1.5 py-1" aria-label={`Remove ${x.name || `${long.toLowerCase()} ${i + 1}`}`} disabled={list.length < 2} onClick={() => (set(list.filter((_, j) => j !== i)), i < list.length - 1 && setMoved(true))}>
                <Minus className="size-4" />
              </button>
            )}
          </div>
        ))}
      </div>
      {long && (
        // DaysForm::insertDay names a new day by its number, with the long name "Day N" (hours: "Hour N").
        <button type="button" className="btn-ghost mt-2 text-sm" onClick={() => set([...list, { name: String(list.length + 1), longName: `${long} ${list.length + 1}` }])}>
          <Plus className="size-4" /> Add {long.toLowerCase()}
        </button>
      )}
    </fieldset>
  );
  return (
    <EditDialog open onOpenChange={(v) => !v && onClose()} title="Days and hours" description="Constraints keep days and hours by their place, so they follow a new name." edit={() => edit} wide>
      <div className="grid gap-6 md:grid-cols-2">
        {table(model.mode === "Mornings_Afternoons" ? "Half days" : "Days", days, changeDays, "Day")}
        {table("Hours", hours, changeHours, "Hour")}
        {realDays && table("Real days", realDays, setRealDays, null)}
        {realHours && table("Real hours", realHours, setRealHours, null)}
      </div>
      {moved && (
        <Alert tone="warning" title="Later ones move up">
          Constraints name days and hours by their place, as in FET, so what was set for the next one now applies to the one that took its place.
        </Alert>
      )}
      {counts && t && (
        <Alert tone="warning" title="Some constraints no longer fit">
          {[t.modified && `${t.modified} ${t.modified === 1 ? "constraint" : "constraints"} will be changed to fit`, removed && `${removed} ${removed === 1 ? "constraint" : "constraints"} will be removed`].filter(Boolean).join(", ")}, as FET does. You can restore the old ones from the history.
        </Alert>
      )}
    </EditDialog>
  );
}

/** RoomMakeEditVirtualForm: a virtual room is a list of sets of real rooms; when an activity is in it, FET takes a different real room
 * from each set. */
function VirtualDialog({ open, onClose, model }: { open: Open; onClose: () => void; model: FetModel }) {
  const o = open?.kind === "virtual" ? open : null;
  const room = o ? model.rooms.find((r) => r.name === o.name) : undefined;
  const [sets, setSets] = useState<string[][]>([]);
  useEffect(() => {
    if (o) setSets(room?.virtual ? room.sets.map((x) => [...x]) : [[], []]);
  }, [o?.name]);
  if (!o || !room) return null;
  const real = model.rooms.filter((r) => !r.virtual && r.name !== room.name).map((r) => r.name);
  return (
    <EditDialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={room.virtual ? `Real rooms of ${room.name}` : `Make ${room.name} virtual`}
      description="An activity in this room takes one real room from each set, all different: for example one large room, or two small ones together."
      edit={() => ({ op: "roomVirtual", name: room.name, sets })}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {sets.map((set, i) => (
          <div key={i} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
            <MultiPick id={`set-${i}`} label={`Set ${i + 1}`} options={real} value={set} onChange={(v) => setSets(sets.map((x, j) => (j === i ? v : x)))} />
            <button type="button" className="btn-ghost mt-2 text-sm" disabled={sets.length <= 2} onClick={() => setSets(sets.filter((_, j) => j !== i))}>
              <Minus className="size-4" /> Remove set {i + 1}
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="btn-ghost text-sm" onClick={() => setSets([...sets, []])}>
        <Plus className="size-4" /> Add a set
      </button>
    </EditDialog>
  );
}

function NumberDialog({ open, onClose, model }: { open: Open; onClose: () => void; model: FetModel }) {
  const o = open?.kind === "number" ? open : null;
  const x = o ? model.studentsSets.find((y) => y.name === o.name) : undefined;
  const [n, setN] = useState(0);
  useEffect(() => setN(x?.number ?? 0), [o?.name]);
  if (!o || !x) return null;
  return (
    <EditDialog open onOpenChange={(v) => !v && onClose()} title={`Students in ${x.name}`} edit={() => ({ op: "studentsNumber", name: x.name, number: n })}>
      <div>
        <label className="label" htmlFor="n-students">
          Number of students
        </label>
        <input id="n-students" className="input" type="number" min={0} value={n} onChange={(e) => setN(Math.max(0, Number(e.target.value) || 0))} autoFocus />
      </div>
    </EditDialog>
  );
}

function Section({ section, data, types }: { section: string; data: ModelResponse; types: ConstraintTypeInfo[] }) {
  const m: FetModel = data.model;
  const can = useCanEdit();
  const [open, setOpen] = useState<Open>(null);
  const toggle = useEdit();
  const close = () => setOpen(null);
  const basics = [{ label: "Name", value: (r: { name: string }) => <span className="font-medium">{r.name}</span>, text: (r: { name: string }) => r.name }];
  const long = { label: "Long name", value: (r: { longName: string }) => r.longName };
  const code = { label: "Code", value: (r: { code: string }) => r.code };
  const comments = { label: "Comments", value: (r: { comments: string }) => <span className="muted">{r.comments}</span> };
  const addButton = (label: string, o: Open) =>
    can ? (
      <button className="btn-primary shrink-0" onClick={() => setOpen(o)}>
        <Plus className="size-4" /> {label}
      </button>
    ) : null;
  const importButton = (what: CsvKind, label = "Import CSV") =>
    can ? (
      <button className="btn-secondary shrink-0" onClick={() => setOpen({ kind: "import", what })}>
        <FileUp className="size-4" /> {label}
      </button>
    ) : null;
  const CSV_KIND: Record<What, CsvKind> = { subject: "subjects", tag: "activityTags", teacher: "teachers", students: "students" };
  const named = (what: What, plural: string) => ({
    actions: (
      <>
        {what === "teacher" && importButton("teacherNotAvailable", "Import not available times")}
        {importButton(CSV_KIND[what])}
        {addButton(what === "students" ? "Add year" : "Add", { kind: "add", what })}
      </>
    ),
    rowActions: can
      ? (r: { name: string }) => (
          <RowMenu
            label={r.name}
            items={[
              { label: "Rename", onSelect: () => setOpen({ kind: "rename", what, name: r.name }) },
              { label: "Details", onSelect: () => setOpen({ kind: "details", what, name: r.name }) },
              ...(what === "teacher" ? [{ label: "Subjects and hours", onSelect: () => setOpen({ kind: "teacher", name: r.name }) }, { label: "Unavailable times", onSelect: () => setOpen({ kind: "times", name: r.name }) }] : []),
              ...(what === "tag" ? [{ label: (m.activityTags.find((t) => t.name === r.name)?.printable ? "Don't print" : "Print") + " in timetables", onSelect: () => toggle.mutate({ op: "tagPrintable", name: r.name, printable: !m.activityTags.find((t) => t.name === r.name)?.printable }) }] : []),
              ...(what === "students" ? [] : [{ label: "Remove", danger: true, onSelect: () => setOpen({ kind: "remove", label: `${WHAT_NAMES[what]} ${r.name}`, edit: { op: "remove", what: what as "subject" | "tag" | "teacher", name: r.name } }) }]),
            ]}
          />
        )
      : undefined,
    empty: `No ${plural} yet. ${EMPTY[what] ?? ""}`.trim(),
  });
  let body: ReactNode = null;
  switch (section) {
    case "time":
      body = (
        <div className="grid gap-6 md:grid-cols-2">
          <DataTable title="Days" rows={m.days} empty="No days" columns={[...basics, long]} note={m.mode === "Mornings_Afternoons" ? "each day is half a day" : undefined} actions={can ? <button className="btn-secondary shrink-0" onClick={() => setOpen({ kind: "time" })}>Change days and hours</button> : null} />
          <DataTable title="Hours" rows={m.hours} empty="No hours" columns={[...basics, long]} />
        </div>
      );
      break;
    case "subjects":
      body = <DataTable title="Subjects" rows={m.subjects} {...named("subject", "subjects")} columns={[{ ...basics[0], value: (r) => <Chips items={[r.name]} tone /> }, long, code, comments]} />;
      break;
    case "tags":
      body = <DataTable title="Activity tags" rows={m.activityTags} {...named("tag", "activity tags")} columns={[...basics, long, code, { label: "Printable", value: (r) => <Bool v={r.printable} /> }, comments]} />;
      break;
    case "teachers":
      body = (
        <DataTable
          title="Teachers"
          rows={m.teachers}
          {...named("teacher", "teachers")}
          actions={
            <>
              {can && wishCount(m) > 0 && (
                <button className="btn-secondary shrink-0" onClick={() => toggle.mutate({ op: "allWishes", active: !wishesOn(m) })}>
                  {wishesOn(m) ? "Turn off every wish" : "Turn every wish back on"}
                </button>
              )}
              {named("teacher", "teachers").actions}
            </>
          }
          columns={[...basics, long, code, ...(m.mode === "Mornings_Afternoons" ? [{ label: "Behavior", value: (r: (typeof m.teachers)[number]) => r.behavior }] : []), { label: "Target hours", value: (r) => r.target || "" }, { label: "Unavailable", value: (r) => <Unavailable model={m} teacher={r.name} />, text: (r) => unavailableText(m, r.name) }, { label: "Qualified subjects", value: (r) => <Chips items={r.qualified} />, text: (r) => r.qualified.join(" ") }, comments]}
        />
      );
      break;
    case "students": {
      const kinds = ["Year", "Group", "Subgroup"];
      const sets = new Map(m.studentsSets.map((x) => [x.name, x]));
      const yearsOf = (g: string) => m.years.filter((y) => sets.get(y)?.below.includes(g));
      const groupsOf = (sg: string) => m.studentsSets.filter((x) => x.level === 1 && x.below.includes(sg)).map((x) => x.name);
      const items = (r: (typeof m.studentsSets)[number]): Item[] => {
        const out: Item[] = [
          { label: "Rename", onSelect: () => setOpen({ kind: "rename", what: "students", name: r.name }) },
          { label: "Details", onSelect: () => setOpen({ kind: "details", what: "students", name: r.name }) },
          { label: "Number of students", onSelect: () => setOpen({ kind: "number", name: r.name }) },
        ];
        if (r.level === 0) {
          out.push({ label: "Add a group", onSelect: () => setOpen({ kind: "addGroup", year: r.name }) });
          out.push({ label: "Divide into groups", onSelect: () => setOpen({ kind: "divide", year: r.name }) });
          out.push({ label: "Remove", danger: true, onSelect: () => setOpen({ kind: "remove", label: `year ${r.name}`, edit: { op: "removeStudents", year: r.name, group: "", subgroup: "" } }) });
        } else if (r.level === 1) {
          const y = yearsOf(r.name)[0];
          if (y) out.push({ label: "Add a subgroup", onSelect: () => setOpen({ kind: "addSubgroup", year: y, group: r.name }) });
          for (const year of yearsOf(r.name)) out.push({ label: yearsOf(r.name).length > 1 ? `Remove from ${year}` : "Remove", danger: true, onSelect: () => setOpen({ kind: "remove", label: `group ${r.name} from ${year}`, edit: { op: "removeStudents", year, group: r.name, subgroup: "" } }) });
        } else {
          for (const group of groupsOf(r.name)) {
            const year = yearsOf(group)[0];
            if (year) out.push({ label: groupsOf(r.name).length > 1 ? `Remove from ${group}` : "Remove", danger: true, onSelect: () => setOpen({ kind: "remove", label: `subgroup ${r.name} from ${group}`, edit: { op: "removeStudents", year, group, subgroup: r.name } }) });
          }
        }
        return out;
      };
      body = (
        <DataTable
          title="Students: years, groups and subgroups"
          rows={m.studentsSets}
          {...named("students", "students")}
          rowActions={can ? (r) => <RowMenu label={r.name} items={items(r)} /> : undefined}
          columns={[
            { label: "Kind", value: (r) => <span className="badge bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">{kinds[r.level]}</span>, text: (r) => kinds[r.level] },
            ...basics,
            long,
            { label: "Students", value: (r) => r.number },
            { label: "Made of", value: (r) => <Chips items={r.below} />, text: (r) => r.below.join(" ") },
            comments,
          ]}
        />
      );
      break;
    }
    case "rooms":
      body = (
        <div className="space-y-6">
          <DataTable
            title="Rooms"
            rows={m.rooms}
            empty="No rooms yet. Rooms are optional: without them, lessons get a time but no room."
            note="a virtual room stands for several real rooms used at once"
            actions={
              <>
                {importButton("rooms")}
                {addButton("Add", { kind: "room" })}
              </>
            }
            rowActions={
              can
                ? (r) => (
                    <RowMenu
                      label={r.name}
                      items={[
                        { label: "Edit", onSelect: () => setOpen({ kind: "room", name: r.name }) },
                        { label: "Details", onSelect: () => setOpen({ kind: "details", what: "room", name: r.name }) },
                        { label: r.virtual ? "Change its real rooms" : "Make virtual", onSelect: () => setOpen({ kind: "virtual", name: r.name }) },
                        ...(r.virtual ? [{ label: "Make real", onSelect: () => setOpen({ kind: "real", name: r.name }) }] : []),
                        { label: "Remove", danger: true, onSelect: () => setOpen({ kind: "remove", label: `room ${r.name}`, edit: { op: "removeRoom", name: r.name } }) },
                      ]}
                    />
                  )
                : undefined
            }
            columns={[...basics, long, { label: "Building", value: (r) => r.building }, { label: "Capacity", value: (r) => (r.capacity === 30000 ? "any" : r.capacity) }, { label: "Virtual", value: (r) => (r.virtual ? <span title={r.sets.map((x) => x.join(" or ")).join("; ")}>{r.sets.length} sets of real rooms</span> : "") }, comments]}
          />
          <DataTable
            title="Buildings"
            rows={m.buildings}
            empty="No buildings yet"
            actions={addButton("Add", { kind: "building" })}
            rowActions={
              can
                ? (r) => (
                    <RowMenu
                      label={r.name}
                      items={[
                        { label: "Rename", onSelect: () => setOpen({ kind: "building", name: r.name }) },
                        { label: "Details", onSelect: () => setOpen({ kind: "details", what: "building", name: r.name }) },
                        { label: "Remove", danger: true, onSelect: () => setOpen({ kind: "remove", label: `building ${r.name}`, edit: { op: "removeBuilding", name: r.name } }) },
                      ]}
                    />
                  )
                : undefined
            }
            columns={[...basics, long, code, comments]}
          />
        </div>
      );
      break;
    case "activities": {
      // The lessons of a split activity: which one this is, of how many (they share the first one's id as their group).
      const groups = new Map<number, number[]>();
      for (const a of m.activities) if (a.groupId !== 0) groups.set(a.groupId, [...(groups.get(a.groupId) ?? []), a.id]);
      const lesson = (r: { id: number; groupId: number }) => (r.groupId === 0 ? "" : `${groups.get(r.groupId)!.indexOf(r.id) + 1} of ${groups.get(r.groupId)!.length}`);
      body = (
        <DataTable
          title="Activities"
          rows={m.activities}
          empty="No activities yet. An activity is a subject taught to some students by some teachers, as one or more lessons a week. Add subjects, teachers and students first."
          actions={
            <>
              {importButton("activities")}
              {addButton("Add", { kind: "activity" })}
            </>
          }
          rowActions={
            can
              ? (r) => (
                  <RowMenu
                    label={`activity ${r.id}`}
                    items={[
                      { label: r.groupId === 0 ? "Edit" : "Edit all its lessons", onSelect: () => setOpen({ kind: "activity", id: r.id }) },
                      { label: r.groupId === 0 ? "Remove" : "Remove with its other parts", danger: true, onSelect: () => setOpen({ kind: "remove", label: `activity ${r.id}`, edit: { op: "removeActivity", id: r.id } }) },
                    ]}
                  />
                )
              : undefined
          }
          columns={[
            { label: "Id", value: (r) => <span className="tabular-nums">{r.id}</span>, text: (r) => String(r.id) },
            { label: "Subject", value: (r) => <Chips items={[r.subject]} tone />, text: (r) => r.subject },
            {
              label: "Teachers",
              value: (r) => {
                const list = readOptions(r.comments);
                if (!list) return r.teachers.join(", ");
                return r.teachers.length ? (
                  <>
                    {r.teachers.join(", ")} <span className="muted block text-xs">one of {list.length} possible</span>
                  </>
                ) : (
                  <span className="muted">one of {list.join(", ")}</span>
                );
              },
              text: (r) => [...r.teachers, ...(readOptions(r.comments) ?? [])].join(" "),
            },
            { label: "Students", value: (r) => r.students.join(", ") },
            { label: "Tags", value: (r) => <Chips items={r.tags} />, text: (r) => r.tags.join(" ") },
            { label: "Lesson", value: (r) => (r.groupId === 0 ? <span className="muted">single</span> : lesson(r)), text: (r) => lesson(r) },
            { label: "Hours", value: (r) => (r.duration === r.totalDuration ? r.duration : `${r.duration} of ${r.totalDuration}`), text: () => "" },
            { label: "Active", value: (r) => <Bool v={r.active} />, text: (r) => (r.active ? "" : "inactive") },
          ]}
        />
      );
      break;
    }
    case "generation-order":
      body = <GenerationOrder model={m} />;
      break;
    case "time-constraints":
    case "space-constraints": {
      const space = section === "space-constraints";
      const list = space ? m.spaceConstraints : m.timeConstraints;
      const desc = space ? data.descriptions.space : data.descriptions.time;
      const byName = new Map(types.map((t) => [t.name, t]));
      const rows = list.map((c, i) => ({ c, i, d: desc[i], t: byName.get(c.type) }));
      body = (
        <DataTable
          title={space ? "Space constraints" : "Time constraints"}
          rows={rows}
          empty="No constraints yet"
          actions={
            <>
              {can && !space && (
                <>
                  <button className="btn-secondary shrink-0" onClick={() => setOpen({ kind: "spread" })}>
                    Spread split lessons
                  </button>
                  <button className="btn-secondary shrink-0" onClick={() => setOpen({ kind: "redundant" })}>
                    Remove redundant
                  </button>
                </>
              )}
              {addButton("Add", { kind: "constraint", space })}
            </>
          }
          rowActions={
            can
              ? (r) => (
                  <RowMenu
                    label={r.d}
                    items={[
                      ...(r.c.type.startsWith("Basic") ? [] : [{ label: "Edit", onSelect: () => setOpen({ kind: "constraint", space, at: r.i }) }]),
                      ...(r.c.type.startsWith("Basic") ? [] : [{ label: r.c.active ? "Make inactive" : "Make active", onSelect: () => toggle.mutate({ op: "changeConstraint", space, at: r.i, constraint: { ...r.c, weight: r.c.weight === "inf" ? 100 : r.c.weight, active: !r.c.active, values: r.c.values as Record<string, unknown> } }) }]),
                      { label: "Remove", danger: true, onSelect: () => setOpen({ kind: "remove", label: "this constraint", edit: { op: "removeConstraint", space, at: r.i } }) },
                    ]}
                  />
                )
              : undefined
          }
          columns={[
            { label: "Kind", value: (r) => <span className="font-medium">{r.t?.label ?? r.c.type}</span>, text: (r) => r.t?.label ?? r.c.type },
            { label: "Weight", value: (r) => <span className="tabular-nums">{r.c.weight}%</span>, text: () => "" },
            { label: "As FET describes it", value: (r) => <span className="muted">{r.d}</span>, text: (r) => r.d },
            { label: "Active", value: (r) => <Bool v={r.c.active} />, text: () => "" },
          ]}
        />
      );
      break;
    }
  }
  return (
    <>
      {toggle.error && (
        <div className="mb-4">
          <Alert tone="error" title="FET doesn't allow this">
            {(toggle.error as Error).message}
          </Alert>
        </div>
      )}
      {body}
      <NameDialog open={open} onClose={close} model={m} />
      <DetailsDialog open={open} onClose={close} model={m} />
      <TeacherDialog open={open} onClose={close} model={m} />
      <RoomDialog open={open} onClose={close} model={m} />
      <VirtualDialog open={open} onClose={close} model={m} />
      {open?.kind === "real" && (
        <EditDialog open onOpenChange={(x) => !x && close()} title={`Make ${open.name} a real room?`} edit={() => ({ op: "roomReal", name: open.name })} submit="Make real">
          <p className="text-sm">Its sets of real rooms are forgotten, as in FET. You can restore them from the history.</p>
        </EditDialog>
      )}
      <BuildingDialog open={open} onClose={close} />
      <TimeDialog open={open} onClose={close} model={m} />
      <NumberDialog open={open} onClose={close} model={m} />
      {open?.kind === "import" && <ImportCsvDialog kind={open.what} onClose={close} />}
      {open?.kind === "divide" && <DivideYearDialog year={open.year} model={m} onClose={close} />}
      {open?.kind === "spread" && <SpreadDialog onClose={close} descriptions={data.descriptions.time} />}
      {open?.kind === "redundant" && <RedundantDialog onClose={close} descriptions={data.descriptions.time} />}
      {open?.kind === "remove" && <RemoveDialog open onOpenChange={(x) => !x && close()} what={open.label} edit={open.edit} />}
      {open?.kind === "activity" && <ActivityDialog open onOpenChange={(x) => !x && close()} model={m} id={open.id} />}
      {open?.kind === "times" && <TeacherTimesDialog model={m} teacher={open.name} onClose={close} />}
      {open?.kind === "constraint" && <ConstraintDialog open onOpenChange={(x) => !x && close()} model={m} space={open.space} at={open.at} />}
    </>
  );
}

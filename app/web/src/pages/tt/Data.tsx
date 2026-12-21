import { clsx } from "clsx";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { type ConstraintTypeInfo, type FetModel } from "../../api";
import { ActivityDialog, ConstraintDialog, EditDialog, Pick, RemoveDialog, TextField, useCanEdit, useEdit, useSchema, type Edit } from "../../edit";
import { BEHAVIOURS } from "../../../../src/edit/behaviours";
import { Alert, Spinner } from "../../components/ui";
import { hueOf, useModel, type ModelResponse } from "../../useTimetable";

interface Column<T> {
  label: string;
  value: (row: T) => ReactNode;
  /** Text for searching and sorting. */
  text?: (row: T) => string;
  className?: string;
}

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
  const named = (what: What, plural: string) => ({
    actions: addButton(what === "students" ? "Add year" : "Add", { kind: "add", what }),
    rowActions: can
      ? (r: { name: string }) => (
          <RowMenu
            label={r.name}
            items={[
              { label: "Rename", onSelect: () => setOpen({ kind: "rename", what, name: r.name }) },
              ...(what === "students" ? [] : [{ label: "Remove", danger: true, onSelect: () => setOpen({ kind: "remove", label: `${WHAT_NAMES[what]} ${r.name}`, edit: { op: "remove", what: what as "subject" | "tag" | "teacher", name: r.name } }) }]),
            ]}
          />
        )
      : undefined,
    empty: `No ${plural} yet`,
  });
  let body: ReactNode = null;
  switch (section) {
    case "time":
      body = (
        <div className="grid gap-6 md:grid-cols-2">
          <DataTable title="Days" rows={m.days} empty="No days" columns={[...basics, long]} note={m.mode === "Mornings_Afternoons" ? "each day is half a day" : undefined} />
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
          columns={[...basics, long, code, ...(m.mode === "Mornings_Afternoons" ? [{ label: "Behavior", value: (r: (typeof m.teachers)[number]) => r.behavior }] : []), { label: "Target hours", value: (r) => r.target || "" }, { label: "Qualified subjects", value: (r) => <Chips items={r.qualified} />, text: (r) => r.qualified.join(" ") }, comments]}
        />
      );
      break;
    case "students": {
      const kinds = ["Year", "Group", "Subgroup"];
      const sets = new Map(m.studentsSets.map((x) => [x.name, x]));
      const yearsOf = (g: string) => m.years.filter((y) => sets.get(y)?.below.includes(g));
      const groupsOf = (sg: string) => m.studentsSets.filter((x) => x.level === 1 && x.below.includes(sg)).map((x) => x.name);
      const items = (r: (typeof m.studentsSets)[number]): Item[] => {
        const out: Item[] = [{ label: "Rename", onSelect: () => setOpen({ kind: "rename", what: "students", name: r.name }) }];
        if (r.level === 0) {
          out.push({ label: "Add a group", onSelect: () => setOpen({ kind: "addGroup", year: r.name }) });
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
            empty="No rooms"
            note={can ? "editing rooms comes later" : undefined}
            columns={[...basics, long, { label: "Building", value: (r) => r.building }, { label: "Capacity", value: (r) => (r.capacity === 30000 ? "any" : r.capacity) }, { label: "Virtual", value: (r) => (r.virtual ? <span title={r.sets.map((x) => x.join(" or ")).join("; ")}>{r.sets.length} sets of real rooms</span> : "") }, comments]}
          />
          <DataTable title="Buildings" rows={m.buildings} empty="No buildings" columns={[...basics, long, code, comments]} />
        </div>
      );
      break;
    case "activities":
      body = (
        <DataTable
          title="Activities"
          rows={m.activities}
          empty="No activities yet"
          actions={addButton("Add", { kind: "activity" })}
          rowActions={
            can
              ? (r) => (
                  <RowMenu
                    label={`activity ${r.id}`}
                    items={[
                      ...(r.groupId === 0 ? [{ label: "Edit", onSelect: () => setOpen({ kind: "activity", id: r.id }) }] : []),
                      { label: r.groupId === 0 ? "Remove" : "Remove with its other parts", danger: true, onSelect: () => setOpen({ kind: "remove", label: `activity ${r.id}`, edit: { op: "removeActivity", id: r.id } }) },
                    ]}
                  />
                )
              : undefined
          }
          columns={[
            { label: "Id", value: (r) => <span className="tabular-nums">{r.id}</span>, text: (r) => String(r.id) },
            { label: "Subject", value: (r) => <Chips items={[r.subject]} tone />, text: (r) => r.subject },
            { label: "Teachers", value: (r) => r.teachers.join(", ") },
            { label: "Students", value: (r) => r.students.join(", ") },
            { label: "Tags", value: (r) => <Chips items={r.tags} />, text: (r) => r.tags.join(" ") },
            { label: "Duration", value: (r) => (r.duration === r.totalDuration ? r.duration : `${r.duration} of ${r.totalDuration}`), text: () => "" },
            { label: "Active", value: (r) => <Bool v={r.active} />, text: (r) => (r.active ? "" : "inactive") },
          ]}
        />
      );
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
          actions={addButton("Add", { kind: "constraint", space })}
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
      {open?.kind === "remove" && <RemoveDialog open onOpenChange={(x) => !x && close()} what={open.label} edit={open.edit} />}
      {open?.kind === "activity" && <ActivityDialog open onOpenChange={(x) => !x && close()} model={m} id={open.id} />}
      {open?.kind === "constraint" && <ConstraintDialog open onOpenChange={(x) => !x && close()} model={m} space={open.space} at={open.at} />}
    </>
  );
}

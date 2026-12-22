// "Group activities in the initial order" (FET's Data > Timetable generation options), as a page of the app: each item lists
// activities that FET's generation places one after the other at the start (src/edit/order.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ListOrdered, MoreHorizontal, Plus } from "lucide-react";
import { useState } from "react";
import type { FetModel } from "../../api";
import { EmptyState } from "../../components/ui";
import { EditDialog, MultiPick, TextField, useCanEdit, useEdit, type Edit } from "../../edit";

type Change = Extract<Edit, { op: "initialOrder" }>["change"];
const edit = (change: Change): Edit => ({ op: "initialOrder", change });

/** How an activity is listed: its id, then what it is, so the id can be read back. */
function labelOf(m: FetModel, id: number) {
  const a = m.activities.find((x) => x.id === id);
  if (!a) return `${id}: a removed activity`;
  const who = [...a.teachers, ...a.students].join(", ");
  return `${id}: ${a.subject}${who ? ` (${who})` : ""}${a.active ? "" : ", inactive"}`;
}
const idOf = (label: string) => Number(label.slice(0, label.indexOf(":")));

function ItemDialog({ model, at, onClose }: { model: FetModel; at?: number; onClose: () => void }) {
  const old = at === undefined ? undefined : model.initialOrder[at];
  const options = model.activities.map((a) => labelOf(model, a.id));
  const [chosen, setChosen] = useState<string[]>(() => (old ? old.ids.map((id) => labelOf(model, id)) : []));
  return (
    <EditDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={old ? `Change item ${at! + 1}` : "Add an item"}
      description="Choose activities in the order FET should place them, one after the other, at the start of generating. Activities that are hard to place go first."
      submit={old ? "Save" : "Add"}
      edit={() => {
        const ids = chosen.map(idOf);
        return edit(old ? { action: "change", at: at!, ids } : { action: "add", ids });
      }}
    >
      <MultiPick id="order-pick" label="Activities, in order" options={options} value={chosen} onChange={setChosen} />
    </EditDialog>
  );
}

function CommentsDialog({ model, at, onClose }: { model: FetModel; at: number; onClose: () => void }) {
  const [text, setText] = useState(model.initialOrder[at].comments);
  return (
    <EditDialog open onOpenChange={(o) => !o && onClose()} title={`Comments on item ${at + 1}`} edit={() => edit({ action: "comments", at, comments: text })}>
      <TextField id="order-comments" label="Comments" value={text} onChange={setText} multiline autoFocus />
    </EditDialog>
  );
}

export function GenerationOrder({ model }: { model: FetModel }) {
  const can = useCanEdit();
  const send = useEdit();
  const [open, setOpen] = useState<{ kind: "item"; at?: number } | { kind: "comments"; at: number } | null>(null);
  const list = model.initialOrder;
  const item = "flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-slate-800";
  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
        <div className="flex-1">
          <h2 className="font-semibold">Generation order</h2>
          <p className="muted text-sm">FET's "group activities in the initial order": each item's activities are placed one after the other at the start of generating, items in this order. Only active items count.</p>
        </div>
        {can && (
          <button className="btn-primary shrink-0" onClick={() => setOpen({ kind: "item" })}>
            <Plus className="size-4" /> Add
          </button>
        )}
      </div>
      {send.error && <p role="alert" className="px-4 pt-3 text-sm text-rose-700 dark:text-rose-300">{(send.error as Error).message}</p>}
      {!list.length ? (
        <EmptyState icon={<ListOrdered className="size-6" />} title="No items">
          FET usually finds a good order by itself. Add an item when some activities are hard to place and should go first.
        </EmptyState>
      ) : (
        <ol className="divide-y divide-slate-100 dark:divide-slate-800">
          {list.map((g, i) => (
            <li key={i} className="flex items-start gap-3 px-4 py-3">
              <span className="muted w-6 pt-0.5 text-sm tabular-nums">{i + 1}.</span>
              <div className="flex-1 text-sm">
                <p className={g.active ? "" : "muted"}>
                  {g.ids.map((id) => labelOf(model, id)).join(" → ")}
                  {!g.active && <span className="badge ml-2 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">Inactive</span>}
                </p>
                {g.comments && <p className="muted mt-1">{g.comments}</p>}
              </div>
              {can && (
                <Menu.Root modal={false}>
                  <Menu.Trigger className="btn-ghost p-1" aria-label={`Actions for item ${i + 1}`}>
                    <MoreHorizontal className="size-4" />
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Content align="end" sideOffset={4} className="card z-50 min-w-48 p-1.5 shadow-lg">
                      <Menu.Item className={item} onSelect={() => setOpen({ kind: "item", at: i })}>Change activities</Menu.Item>
                      {i > 0 && <Menu.Item className={item} onSelect={() => send.mutate(edit({ action: "move", at: i, up: true }))}>Move up</Menu.Item>}
                      {i < list.length - 1 && <Menu.Item className={item} onSelect={() => send.mutate(edit({ action: "move", at: i, up: false }))}>Move down</Menu.Item>}
                      <Menu.Item className={item} onSelect={() => send.mutate(edit({ action: "active", at: i, active: !g.active }))}>{g.active ? "Make inactive" : "Make active"}</Menu.Item>
                      <Menu.Item className={item} onSelect={() => setOpen({ kind: "comments", at: i })}>Comments</Menu.Item>
                      <Menu.Item className={`${item} text-rose-700 dark:text-rose-300`} onSelect={() => send.mutate(edit({ action: "remove", at: i }))}>Remove</Menu.Item>
                    </Menu.Content>
                  </Menu.Portal>
                </Menu.Root>
              )}
            </li>
          ))}
        </ol>
      )}
      {open?.kind === "item" && <ItemDialog model={model} at={open.at} onClose={() => setOpen(null)} />}
      {open?.kind === "comments" && <CommentsDialog model={model} at={open.at} onClose={() => setOpen(null)} />}
    </div>
  );
}

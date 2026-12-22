// A timetable's menu: rename, download, delete. Used on the list's cards and in a timetable's header.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import * as Menu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../api";
import { useMe } from "../App";
import { Alert, Modal, Spinner } from "./ui";

const item = "flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-slate-800";

export function TimetableMenu({ org, id, name, onDeleted }: { org: string; id: string; name: string; onDeleted?: () => void }) {
  const qc = useQueryClient();
  const role = useMe().data?.orgs.find((o) => o.id === org)?.role;
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [newName, setNewName] = useState(name);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["timetables", org] });
    qc.invalidateQueries({ queryKey: ["timetable", org, id] });
  };
  const rename = useMutation({
    mutationFn: () => api.patch(`/orgs/${org}/timetables/${id}`, { name: newName }),
    onSuccess: () => (refresh(), setRenaming(false)),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/orgs/${org}/timetables/${id}`),
    onSuccess: () => {
      setDeleting(false);
      qc.invalidateQueries({ queryKey: ["timetables", org] });
      onDeleted?.();
    },
  });
  return (
    <>
      <Menu.Root modal={false}>
        <Menu.Trigger className="btn-ghost p-1.5" aria-label={`Actions for ${name}`} onClick={(e) => e.stopPropagation()}>
          <MoreHorizontal className="size-4" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="end" sideOffset={4} className="card z-50 min-w-48 p-1.5 shadow-lg">
            {role !== "viewer" && (
              <Menu.Item className={item} onSelect={() => (setNewName(name), rename.reset(), setRenaming(true))}>
                <Pencil className="size-4" /> Rename
              </Menu.Item>
            )}
            <Menu.Item className={item} onSelect={() => (window.location.href = `/api/v1/orgs/${org}/timetables/${id}/fet`)}>
              <Download className="size-4" /> Download .fet
            </Menu.Item>
            {role === "owner" && (
              <>
                <Menu.Separator className="my-1 h-px bg-slate-200 dark:bg-slate-800" />
                <Menu.Item className={item + " text-rose-700 dark:text-rose-300"} onSelect={() => (remove.reset(), setDeleting(true))}>
                  <Trash2 className="size-4" /> Delete
                </Menu.Item>
              </>
            )}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>

      <Modal open={renaming} onOpenChange={setRenaming} title="Rename timetable">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) rename.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="label" htmlFor={`rename-${id}`}>
              Name
            </label>
            <input id={`rename-${id}`} className="input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={200} autoFocus />
          </div>
          {rename.error && <Alert tone="error">{(rename.error as Error).message}</Alert>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setRenaming(false)}>
              Cancel
            </button>
            <button className="btn-primary" disabled={!newName.trim() || rename.isPending}>
              {rename.isPending && <Spinner className="size-4 text-white" />} Save
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={deleting} onOpenChange={setDeleting} title={`Delete “${name}”?`} description="Its revisions, generated timetables and files are deleted too. This can't be undone.">
        {remove.error && (
          <div className="mb-4">
            <Alert tone="error">{(remove.error as Error).message}</Alert>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={() => setDeleting(false)}>
            Cancel
          </button>
          <button className="btn-danger" onClick={() => remove.mutate()} disabled={remove.isPending}>
            {remove.isPending && <Spinner className="size-4 text-white" />} Delete
          </button>
        </div>
      </Modal>
    </>
  );
}

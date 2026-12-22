// A timetable's menu: rename, copy, download, delete. Used on the list's cards and in a timetable's header.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import * as Menu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, FileSpreadsheet, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api";
import { useMe } from "../App";
import { CsvDialog } from "./CsvDialog";
import { Alert, Modal, Spinner } from "./ui";

const item = "flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-slate-800";

export function TimetableMenu({ org, id, name, onDeleted }: { org: string; id: string; name: string; onDeleted?: () => void }) {
  const qc = useQueryClient();
  const role = useMe().data?.orgs.find((o) => o.id === org)?.role;
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copying, setCopying] = useState(false);
  const [csv, setCsv] = useState(false);
  const [copyName, setCopyName] = useState("");
  const [unlock, setUnlock] = useState(true);
  const navigate = useNavigate();
  const copy = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/orgs/${org}/timetables/${id}/copy`, { name: copyName, unlock }),
    onSuccess: (r) => {
      setCopying(false);
      qc.invalidateQueries({ queryKey: ["timetables", org] });
      navigate(`/o/${org}/t/${r.id}`);
    },
  });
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
            {role !== "viewer" && (
              <Menu.Item className={item} onSelect={() => (setCopyName(`${name} (copy)`), setUnlock(true), copy.reset(), setCopying(true))}>
                <Copy className="size-4" /> Make a copy
              </Menu.Item>
            )}
            <Menu.Item className={item} onSelect={() => (window.location.href = `/api/v1/orgs/${org}/timetables/${id}/fet`)}>
              <Download className="size-4" /> Download .fet
            </Menu.Item>
            <Menu.Item className={item} onSelect={() => setCsv(true)}>
              <FileSpreadsheet className="size-4" /> Download for spreadsheets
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

      <CsvDialog open={csv} onOpenChange={setCsv} org={org} tt={id} />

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

      <Modal open={copying} onOpenChange={setCopying} title={`Copy “${name}”`} description="A new timetable with the same days, teachers, students, rooms, activities and constraints. Useful for next year, or to try ideas out without changing this one.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (copyName.trim()) copy.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="label" htmlFor={`copy-${id}`}>
              Name of the copy
            </label>
            <input id={`copy-${id}`} className="input" value={copyName} onChange={(e) => setCopyName(e.target.value)} maxLength={200} autoFocus />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={unlock} onChange={(e) => setUnlock(e.target.checked)} />
            <span>
              Unlock every lesson, so the next generation starts afresh
              <span className="block text-xs text-slate-600 dark:text-slate-300">Lessons locked permanently stay locked, as in FET.</span>
            </span>
          </label>
          <p className="text-xs text-slate-600 dark:text-slate-300">Pupils aren't copied: each timetable keeps its own list.</p>
          {copy.error && <Alert tone="error">{(copy.error as Error).message}</Alert>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setCopying(false)}>
              Cancel
            </button>
            <button className="btn-primary" disabled={!copyName.trim() || copy.isPending}>
              {copy.isPending && <Spinner className="size-4 text-white" />} Make the copy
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

// The platform administrator's page: every organisation with its counts, making one, and suspending one.
// An administrator sees no organisation's timetables from here; to work in one they need to be invited like anyone else.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api, type AdminOrg, type Me } from "../api";
import { Alert, Spinner, timeAgo } from "../components/ui";

export function Admin({ me }: { me: Me }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin-orgs"], queryFn: () => api.get<AdminOrg[]>("/admin/orgs"), enabled: me.admin });
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    qc.invalidateQueries({ queryKey: ["admin-orgs"] });
    qc.invalidateQueries({ queryKey: ["me"] });
  };
  const create = useMutation({
    mutationFn: () => api.post<{ id: string }>("/admin/orgs", { name }),
    onSuccess: () => (setName(""), done()),
    onError: (e) => setError((e as Error).message),
  });
  const suspend = useMutation({
    mutationFn: (o: { id: string; suspended: boolean }) => api.post(`/admin/orgs/${o.id}/suspend`, { suspended: o.suspended }),
    onSuccess: done,
    onError: (e) => setError((e as Error).message),
  });
  if (!me.admin) return <p className="mx-auto max-w-4xl px-6 py-10">This page is for the server's administrators.</p>;
  const memberOf = new Set(me.orgs.map((o) => o.id));

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Organisations</h1>
        <p className="muted mt-1 text-sm">Every organisation on this server. You become the owner of one you make: invite its real owner from its People page, make them owner, then leave.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <form
        className="card flex flex-wrap items-end gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          create.mutate();
        }}
      >
        <div className="min-w-64 flex-1">
          <label className="label" htmlFor="new-org">
            New organisation's name
          </label>
          <input id="new-org" required maxLength={200} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="A made-up school" />
        </div>
        <button className="btn-primary" disabled={create.isPending}>
          <Plus className="size-4" /> Make organisation
        </button>
      </form>
      <div className="card overflow-x-auto">
        {list.isLoading ? (
          <div className="grid place-items-center py-10">
            <Spinner />
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Members</th>
                <th scope="col">Timetables</th>
                <th scope="col">Runs</th>
                <th scope="col">Made</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.data?.map((o) => (
                <tr key={o.id}>
                  <td>
                    <div className="flex items-center gap-2 font-medium">
                      <Building2 className="size-4 opacity-60" />
                      {memberOf.has(o.id) ? (
                        <Link className="hover:underline" to={`/o/${o.id}`}>
                          {o.name}
                        </Link>
                      ) : (
                        o.name
                      )}
                      {o.suspendedAt && <span className="badge bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-100">Suspended</span>}
                    </div>
                  </td>
                  <td>{o.members}</td>
                  <td>{o.timetables}</td>
                  <td>{o.jobs}</td>
                  <td className="muted">{timeAgo(o.createdAt)}</td>
                  <td className="text-right">
                    <button className="btn-ghost px-2 py-1 text-sm" disabled={suspend.isPending} onClick={() => suspend.mutate({ id: o.id, suspended: !o.suspendedAt })}>
                      {o.suspendedAt ? "Lift suspension" : "Suspend"}
                      <span className="sr-only"> {o.name}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

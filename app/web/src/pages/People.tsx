// An organisation's people: who is in it and in which role, who is invited, and (for owners) its name and deleting it.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Mail, Trash2, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api, type Me, type Members, type Role } from "../api";
import { Alert, Modal, Spinner, timeAgo } from "../components/ui";

export const ROLE_NAMES: Record<Role, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };
const ROLE_HELP: Record<Role, string> = {
  owner: "Can do everything, including inviting people and deleting timetables",
  editor: "Can change timetables and generate them",
  viewer: "Can look at timetables and download them",
};

export function People({ me }: { me: Me }) {
  const { org } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const mine = me.orgs.find((o) => o.id === org);
  const owner = mine?.role === "owner";
  const list = useQuery({ queryKey: ["members", org], queryFn: () => api.get<Members>(`/orgs/${org}/members`) });
  const [error, setError] = useState<string | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["members", org] });
    qc.invalidateQueries({ queryKey: ["me"] });
  };
  const act = useMutation({
    mutationFn: (work: () => Promise<unknown>) => work(),
    onMutate: () => setError(null),
    onSuccess: refresh,
    onError: (e) => setError((e as Error).message),
  });
  if (!mine) return null;
  const owners = list.data?.members.filter((m) => m.role === "owner").length ?? 0;

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="muted mt-1 text-sm">Who works on the timetables of {mine.name}. You are {mine.role === "viewer" ? "a" : "an"} {mine.role}.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {owner && <Invite org={org!} onDone={refresh} />}

      <section aria-labelledby="members-h" className="card overflow-hidden">
        <h2 id="members-h" className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 font-medium dark:border-slate-800">
          <Users className="size-4" /> Members
        </h2>
        {list.isLoading ? (
          <div className="grid place-items-center py-10">
            <Spinner />
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.data?.members.map((m) => {
              const self = m.personId === me.person.id;
              const lastOwner = m.role === "owner" && owners === 1;
              return (
                <li key={m.personId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {m.name || m.email} {self && <span className="muted font-normal">(you)</span>}
                    </div>
                    <div className="muted truncate text-xs">{m.email}</div>
                  </div>
                  {owner ? (
                    <>
                      <label className="sr-only" htmlFor={`role-${m.personId}`}>
                        Role of {m.name || m.email}
                      </label>
                      <select
                        id={`role-${m.personId}`}
                        key={m.role}
                        className="input w-auto py-1.5"
                        defaultValue={m.role}
                        disabled={lastOwner || act.isPending}
                        title={lastOwner ? "An organisation needs at least one owner" : undefined}
                        onChange={(e) => act.mutate(() => api.patch(`/orgs/${org}/members/${m.personId}`, { role: e.target.value }))}
                      >
                        {(Object.keys(ROLE_NAMES) as Role[]).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_NAMES[r]}
                          </option>
                        ))}
                      </select>
                    </>
                  ) : (
                    <span className="badge bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">{ROLE_NAMES[m.role]}</span>
                  )}
                  {(owner || self) && (
                    <button
                      className="btn-ghost px-2 py-1.5 text-sm"
                      disabled={lastOwner || act.isPending}
                      title={lastOwner ? "An organisation needs at least one owner" : undefined}
                      onClick={() =>
                        act.mutate(async () => {
                          await api.del(`/orgs/${org}/members/${m.personId}`);
                          if (self) navigate("/");
                        })
                      }
                    >
                      {self ? "Leave" : "Remove"}
                      <span className="sr-only"> {m.name || m.email}</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {owner && !!list.data?.invited.length && (
        <section aria-labelledby="invited-h" className="card overflow-hidden">
          <h2 id="invited-h" className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 font-medium dark:border-slate-800">
            <Mail className="size-4" /> Invited, not signed in yet
          </h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.data.invited.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{i.email}</div>
                  <div className="muted text-xs">
                    {ROLE_NAMES[i.role]}, invited {timeAgo(i.createdAt)}
                    {new Date(i.expiresAt) < new Date() ? ", expired: invite again to renew it" : ""}
                  </div>
                </div>
                <button className="btn-ghost px-2 py-1.5 text-sm" disabled={act.isPending} onClick={() => act.mutate(() => api.del(`/orgs/${org}/invitations/${i.id}`))}>
                  Cancel invitation<span className="sr-only"> for {i.email}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {owner && <Settings org={org!} name={mine.name} onRenamed={refresh} />}
    </div>
  );
}

function Invite({ org, onDone }: { org: string; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const invite = useMutation({
    mutationFn: () => api.post<{ emailed: boolean }>(`/orgs/${org}/invitations`, { email, role }),
    onSuccess: (r) => {
      setResult({ tone: "success", text: r.emailed ? `We emailed ${email} an invitation.` : `${email} is invited. Tell them to sign in with that address: this server doesn't send email.` });
      setEmail("");
      onDone();
    },
    onError: (e) => setResult({ tone: "error", text: (e as Error).message }),
  });
  return (
    <section aria-labelledby="invite-h" className="card p-4">
      <h2 id="invite-h" className="flex items-center gap-2 font-medium">
        <UserPlus className="size-4" /> Invite someone
      </h2>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          invite.mutate();
        }}
      >
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="invite-email">
            Email
          </label>
          <input id="invite-email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@example.org" />
        </div>
        <div>
          <label className="label" htmlFor="invite-role">
            Role
          </label>
          <select id="invite-role" className="input w-auto" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {(Object.keys(ROLE_NAMES) as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_NAMES[r]}
              </option>
            ))}
          </select>
        </div>
        <button className="btn-primary" disabled={invite.isPending}>
          Invite
        </button>
      </form>
      <p className="muted mt-2 text-xs">{ROLE_HELP[role]}. Invitations last 14 days.</p>
      {result && (
        <div className="mt-3">
          <Alert tone={result.tone}>{result.text}</Alert>
        </div>
      )}
    </section>
  );
}

function Settings({ org, name, onRenamed }: { org: string; name: string; onRenamed: () => void }) {
  const qc = useQueryClient();
  const [newName, setNewName] = useState(name);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rename = useMutation({ mutationFn: () => api.patch(`/orgs/${org}`, { name: newName }), onSuccess: onRenamed, onError: (e) => setError((e as Error).message) });
  const remove = useMutation({
    mutationFn: () => api.del(`/orgs/${org}`, { confirmName: confirm }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["me"] });
      window.location.href = "/";
    },
    onError: (e) => setError((e as Error).message),
  });
  return (
    <section aria-labelledby="settings-h" className="card space-y-5 p-4">
      <h2 id="settings-h" className="font-medium">
        Organisation
      </h2>
      {error && <Alert tone="error">{error}</Alert>}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          rename.mutate();
        }}
      >
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="org-name">
            Name
          </label>
          <input id="org-name" required maxLength={200} className="input" value={newName} onChange={(e) => setNewName(e.target.value)} />
        </div>
        <button className="btn-secondary" disabled={rename.isPending || newName.trim() === name}>
          Rename
        </button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">Download everything the organisation holds: each timetable as a FET file with its history, generations and pupils, and its members.</p>
        <a className="btn-secondary" href={`/api/v1/orgs/${org}/export`}>
          <Download className="size-4" /> Download everything (.zip)
        </a>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 p-3 dark:border-rose-900/60">
        <p className="text-sm">Deleting the organisation deletes all its timetables, their history and generated results, for everyone in it.</p>
        <button className="btn-danger" onClick={() => (setConfirm(""), setDeleting(true))}>
          <Trash2 className="size-4" /> Delete organisation
        </button>
      </div>
      <Modal open={deleting} onOpenChange={setDeleting} title={`Delete ${name}?`} description="This can't be undone.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            remove.mutate();
          }}
        >
          <div>
            <label className="label" htmlFor="confirm-name">
              Type the organisation's name to confirm
            </label>
            <input id="confirm-name" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setDeleting(false)}>
              Keep it
            </button>
            <button className="btn-danger" disabled={confirm !== name || remove.isPending}>
              Delete for good
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}

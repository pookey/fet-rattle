import { useQueryClient } from "@tanstack/react-query";
import { CalendarRange } from "lucide-react";
import { useState } from "react";
import { api } from "../api";
import { useConfig } from "../App";
import { Alert } from "../components/ui";

export function SignIn() {
  const config = useConfig();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-accent-50 via-white to-sky-50 px-4 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-accent-600 text-white shadow-lg shadow-accent-600/30">
            <CalendarRange className="size-6" />
          </span>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">Welcome to Timetabler</h1>
          <p className="muted mt-1 text-sm">School timetables, made together.</p>
        </div>
        <div className="card p-6">
          {config.data?.devSignIn ? (
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError(null);
                try {
                  await api.post("/dev/sign-in", { email, name });
                  await qc.invalidateQueries({ queryKey: ["me"] });
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div>
                <label className="label" htmlFor="name">
                  Your name
                </label>
                <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Morgan" autoComplete="name" />
              </div>
              <div>
                <label className="label" htmlFor="email">
                  Email
                </label>
                <input id="email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.org" autoComplete="email" />
              </div>
              {error && <Alert tone="error">{error}</Alert>}
              <button className="btn-primary w-full" disabled={busy}>
                Continue
              </button>
              <p className="muted text-center text-xs">Development sign-in: no password is asked. Sign-in with Google and Microsoft accounts comes later.</p>
            </form>
          ) : (
            <p className="muted text-sm">Signing in isn't set up on this server yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}

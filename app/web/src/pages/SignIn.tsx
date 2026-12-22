// Signing in: with a school account (OpenID Connect), with a code sent by email, or, on a developer's machine, with no check at all.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQueryClient } from "@tanstack/react-query";
import { CalendarRange, KeyRound, Mail } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api } from "../api";
import { useConfig } from "../App";
import { Alert, Spinner } from "../components/ui";
import { PUBLIC_PAGES } from "./public";

/** A sign-in that went wrong comes back from the provider as ?sign-in-error=...; it is shown once and taken out of the address. */
function takeError(): string | null {
  const url = new URL(window.location.href);
  const e = url.searchParams.get("sign-in-error");
  if (e !== null) {
    url.searchParams.delete("sign-in-error");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return e;
}

export function SignIn() {
  const config = useConfig();
  const [error] = useState(takeError);
  const c = config.data;
  const nothing = c && !c.devSignIn && !c.emailSignIn && c.providers.length === 0;
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-accent-50 via-white to-sky-50 px-4 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <main className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-accent-600 text-white shadow-lg shadow-accent-600/30">
            <CalendarRange className="size-6" />
          </span>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">Welcome to Timetabler</h1>
          <p className="muted mt-1 text-sm">School timetables, made together.</p>
        </div>
        <div className="card space-y-5 p-6">
          {error && (
            <Alert tone="error" title="You weren't signed in">
              {error}
            </Alert>
          )}
          {!c ? (
            <div className="grid place-items-center py-6">
              <Spinner />
            </div>
          ) : nothing ? (
            <p className="muted text-sm">Signing in isn't set up on this server yet. Its administrator sets it up (see the README).</p>
          ) : (
            <>
              {c.providers.length > 0 && (
                <div className="space-y-2">
                  {c.providers.map((p) => (
                    <a key={p.id} className="btn-secondary w-full" href={`/api/v1/sign-in/oidc/${encodeURIComponent(p.id)}`}>
                      <KeyRound className="size-4" /> Continue with {p.name}
                    </a>
                  ))}
                </div>
              )}
              {c.emailSignIn && (
                <>
                  {c.providers.length > 0 && <Or />}
                  <EmailCode />
                </>
              )}
              {c.devSignIn && (
                <>
                  {(c.providers.length > 0 || c.emailSignIn) && <Or />}
                  <DevSignIn />
                </>
              )}
            </>
          )}
        </div>
        <p className="muted mt-6 text-center text-xs">New here? Ask an owner of your school's organisation to invite your email address, then sign in with it.</p>
        <nav aria-label="About Timetabler" className="mt-4 flex justify-center gap-4 text-sm">
          {PUBLIC_PAGES.map((p) => (
            <a key={p.path} href={p.path} className="text-accent-700 underline-offset-2 hover:underline dark:text-accent-100">
              {p.label}
            </a>
          ))}
        </nav>
      </main>
    </div>
  );
}

function Or() {
  return (
    <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400" aria-hidden>
      <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" /> or <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}

/** Runs a form's work, showing its error. */
function useSubmit() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<void>) => async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, run, setError };
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children}
    </div>
  );
}

function EmailCode() {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const f = useSubmit();
  if (!sent) {
    return (
      <form className="space-y-4" onSubmit={f.run(async () => {
        await api.post("/sign-in/email", { email });
        setSent(true);
      })}>
        <Field id="code-email" label="Email">
          <input id="code-email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.org" autoComplete="email" />
        </Field>
        {f.error && <Alert tone="error">{f.error}</Alert>}
        <button className="btn-primary w-full" disabled={f.busy}>
          <Mail className="size-4" /> Email me a sign-in code
        </button>
      </form>
    );
  }
  return (
    <form className="space-y-4" onSubmit={f.run(async () => {
      await api.post("/sign-in/email/verify", { email, code });
      await qc.invalidateQueries({ queryKey: ["me"] });
    })}>
      <p className="text-sm">
        We sent a six-digit code to <strong className="font-medium">{email}</strong>. It lasts 10 minutes.
      </p>
      <Field id="code" label="Code">
        <input id="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" className="input text-center font-mono text-lg tracking-[0.4em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
      </Field>
      {f.error && <Alert tone="error">{f.error}</Alert>}
      <button className="btn-primary w-full" disabled={f.busy || code.length !== 6}>
        Sign in
      </button>
      <button type="button" className="btn-ghost w-full" onClick={() => (setSent(false), setCode(""), f.setError(null))}>
        Use another email, or send a new code
      </button>
    </form>
  );
}

function DevSignIn() {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const f = useSubmit();
  return (
    <form className="space-y-4" onSubmit={f.run(async () => {
      await api.post("/dev/sign-in", { email, name });
      await qc.invalidateQueries({ queryKey: ["me"] });
    })}>
      <Field id="name" label="Your name">
        <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Morgan" autoComplete="name" />
      </Field>
      <Field id="email" label="Email">
        <input id="email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.org" autoComplete="email" />
      </Field>
      {f.error && <Alert tone="error">{f.error}</Alert>}
      <button className="btn-primary w-full" disabled={f.busy}>
        Continue
      </button>
      <p className="muted text-center text-xs">Development sign-in: no password is asked. Turn it off before others use this server.</p>
    </form>
  );
}

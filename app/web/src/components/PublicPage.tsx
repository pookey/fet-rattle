// The frame of the pages anyone can read without signing in (src/pages/public.tsx lists them): a header with a link to each, and
// to signing in or to the app, and FET's credit.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { CalendarRange } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { useConfig, useMe } from "../App";
import { PUBLIC_PAGES } from "../pages/public";

export function PublicPage({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  const me = useMe();
  const config = useConfig();
  useEffect(() => {
    document.title = `${title} · Timetabler`;
  }, [title]);
  const here = window.location.pathname;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <a href="/" className="flex items-center gap-2 font-semibold">
            <span className="grid size-8 place-items-center rounded-lg bg-accent-600 text-white">
              <CalendarRange className="size-4.5" />
            </span>
            <span className="sr-only sm:not-sr-only">Timetabler</span>
          </a>
          <div className="flex-1" />
          <nav aria-label="Pages" className="flex items-center gap-0.5 sm:gap-1">
            {PUBLIC_PAGES.map((p) => (
              <a key={p.path} href={p.path} aria-current={p.path === here ? "page" : undefined} className={`btn-ghost px-2 py-1.5 whitespace-nowrap sm:px-2.5 ${p.path === here ? "bg-slate-100 dark:bg-slate-800" : ""}`}>
                {p.label}
              </a>
            ))}
            <a href="/" className="btn-primary ml-1 px-3 py-1.5 whitespace-nowrap sm:ml-2">
              {me.data ? "Open the app" : "Sign in"}
            </a>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {lead && <div className="muted mt-3 max-w-3xl text-lg">{lead}</div>}
        <div className="mt-8">{children}</div>
      </main>
      <footer className="border-t border-slate-200 px-4 py-6 text-center text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
        Timetabler generates timetables with FET by Liviu Lalescu, Volker Dirr and contributors. Free software under the GNU AGPL v3.{" "}
        {config.data?.sourceUrl ? (
          <a className="underline" href={config.data.sourceUrl}>
            Source code
          </a>
        ) : (
          "Ask the administrator of this server for the source code."
        )}
      </footer>
    </div>
  );
}

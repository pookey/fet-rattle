// A link to one answer on the Help page, in a new tab so that what is being edited stays open. test/guide.test.ts checks that each id exists.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { ReactNode } from "react";

export function HelpLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a className="inline-block py-1 text-accent-700 underline underline-offset-2 dark:text-accent-100" href={`/help#${to}`} target="_blank" rel="noreferrer">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

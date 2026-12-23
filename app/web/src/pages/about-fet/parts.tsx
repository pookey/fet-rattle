// The About page's building blocks: code excerpts, its chart and its diagrams.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { ArrowDown, ArrowRight } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { useConfig } from "../../App";
import type { Excerpt } from "./excerpts";
import { IN_THE_APP } from "./status";

export const LINK = "text-accent-700 underline underline-offset-2 hover:text-accent-600 dark:text-accent-100 dark:hover:text-white";

export function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className={LINK} href={href}>
      {children}
    </a>
  );
}

/** A file of the project's repository, linked if this server says where its source is. */
export function Repo({ path, children }: { path: string; children?: ReactNode }) {
  const source = useConfig().data?.sourceUrl?.replace(/\/$/, "");
  const text = children ?? <code className="text-[0.9em] break-all">{path}</code>;
  return source ? <A href={`${source}/${/^(pull|issues)\//.test(path) ? path : `blob/main/${path}`}`}>{text}</A> : <>{text}</>;
}

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="scroll-mt-20 border-t border-slate-200 pt-8 text-xl font-semibold tracking-tight dark:border-slate-800">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Sub({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <div className="space-y-3 pt-2">
      <h3 id={id} className="scroll-mt-20 font-semibold">
        {title}
      </h3>
      {children}
    </div>
  );
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
}

/** Part of a patch, as a diff. Tabs that all its lines share are taken off. */
export function Diff({ of, title }: { of: Excerpt; title: string }) {
  const lines = of.code.split("\n");
  const number = /(\d{4})-/.exec(of.patch)?.[1];
  const tabs = Math.min(...lines.filter((l) => l !== "…" && l.slice(1).trim()).map((l) => /^\t*/.exec(l.slice(1))![0].length));
  return (
    <figure className="card overflow-hidden">
      <figcaption className="border-b border-slate-200 px-4 py-2 text-sm dark:border-slate-800">
        {title} <span className="muted">Excerpt from</span> <Repo path={!IN_THE_APP.newSearch && of.patch.startsWith("patches/fet-7.14.1-search/") ? "pull/14" : of.patch}>{number ? `patch ${number}` : "the patch"}</Repo>
      </figcaption>
      <pre tabIndex={0} aria-label={`Code: ${title}`} className="overflow-x-auto py-2 font-mono text-xs leading-5 [tab-size:2]">
        <code className="block w-max min-w-full">
          {lines.map((l, i) => {
            const sign = l === "…" ? "…" : l[0] || " ";
            return (
              <span
                key={i}
                className={clsx(
                  "block px-4",
                  sign === "+" && "bg-emerald-50 text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-100",
                  sign === "-" && "bg-rose-50 text-rose-950 dark:bg-rose-950/60 dark:text-rose-100",
                  sign === "…" && "muted",
                )}
              >
                {sign}
                {sign === "…" ? "" : " " + l.slice(1 + tabs)}
                {"\n"}
              </span>
            );
          })}
        </code>
      </pre>
    </figure>
  );
}

/** With `numbers`, every column but the first holds only a number and stays narrow. */
export function DataTable({ caption, head, rows, numbers }: { caption: string; head: string[]; rows: ReactNode[][]; numbers?: boolean }) {
  return (
    <div className="card overflow-x-auto" tabIndex={0} role="group" aria-label={caption}>
      <table className="w-full text-left text-sm">
        <caption className="border-b border-slate-200 px-4 py-2 text-left text-sm font-medium dark:border-slate-800">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-4 py-2 align-bottom font-medium text-slate-600 dark:text-slate-300">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
              {r.map((c, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="min-w-40 px-4 py-2 align-top font-medium">
                    {c}
                  </th>
                ) : (
                  <td key={j} className={clsx("px-4 py-2 align-top tabular-nums", numbers ? "w-24" : "min-w-36")}>
                    {c}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Speed as bars from 0, with every value and its 95% interval in words. */
export function SpeedChart({ title, note, rows }: { title: string; note: ReactNode; rows: { name: string; value: number; low: number; high: number }[] }) {
  const top = 1.05 * Math.max(...rows.map((r) => r.high));
  const pc = (v: number) => `${(100 * v) / top}%`;
  return (
    <figure className="card p-4 sm:p-5">
      <figcaption className="font-medium">{title}</figcaption>
      <ul className="mt-4 space-y-3">
        {rows.map((r) => (
          <li key={r.name} className="grid items-center gap-x-4 gap-y-1 text-sm sm:grid-cols-[15rem_minmax(0,1fr)_10rem]">
            <span>{r.name}</span>
            <span aria-hidden className="relative block h-5 border-l border-slate-300 dark:border-slate-600">
              <span className="absolute inset-y-0 left-0 rounded-r bg-[#4f46e5] dark:bg-[#818cf8]" style={{ width: pc(r.value) }} />
            </span>
            <span className="tabular-nums">
              <strong className="font-semibold">{r.value.toFixed(2)}</strong>{" "}
              <span className="muted">
                ({r.low.toFixed(2)} to {r.high.toFixed(2)})
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="muted mt-4 text-sm">{note}</p>
    </figure>
  );
}

/** How the app and FET's command-line program fit together. */
export function FlowDiagram({ check }: { check: boolean }) {
  const steps: [string, string][] = [
    ["The app's database", "Activities, constraints, rooms, and the people editing them"],
    ["A .fet file", "Written in the same form as Rules::write"],
    ["fet-cl", "A separate process, with a time limit and six random seeds"],
    ["FET's own output files", "Read back for the app's grids, and offered for download"],
  ];
  return (
    <figure className="card p-4 sm:p-5">
      <figcaption className="font-medium">From the app to FET and back</figcaption>
      <ol className="mt-4 flex flex-col items-stretch gap-2 lg:flex-row">
        {steps.map(([name, text], i) => (
          <Fragment key={name}>
            {i > 0 && (
              <li aria-hidden className="grid place-items-center text-slate-400">
                <ArrowDown className="size-4 lg:hidden" />
                <ArrowRight className="hidden size-4 lg:block" />
              </li>
            )}
            <li className={clsx("flex-1 rounded-lg border p-3 text-sm", i === 2 ? "border-accent-500 bg-accent-50 dark:bg-accent-500/10" : "border-slate-200 dark:border-slate-700")}>
              <div className="font-medium">{name}</div>
              <div className="mt-1 text-slate-600 dark:text-slate-300">{text}</div>
            </li>
          </Fragment>
        ))}
      </ol>
      {check && <p className="muted mt-4 text-sm">The check for impossible timetables is another process, which reads the same .fet file while fet-cl runs.</p>}
    </figure>
  );
}

type Slot = "tried" | "worked out" | "dropped";
const SLOTS = 6;
const LEVELS: { name: string; stock: Slot[]; changed: Slot[] }[] = [
  { name: "Level 0", stock: fill("tried"), changed: fill("tried") },
  { name: "Levels 1 to 4", stock: fill("tried"), changed: fill("dropped", "tried") },
  { name: "Levels 5 to 12", stock: fill("worked out", "tried"), changed: fill("dropped", "tried") },
];

function fill(rest: Slot, first: Slot = rest): Slot[] {
  return [first, ...Array<Slot>(SLOTS - 1).fill(rest)];
}

function Dot({ kind }: { kind: Slot }) {
  return (
    <svg viewBox="0 0 20 20" className="size-5 shrink-0" aria-hidden>
      {kind === "tried" && <circle cx="10" cy="10" r="7" className="fill-[#4f46e5] dark:fill-[#818cf8]" />}
      {kind === "worked out" && <circle cx="10" cy="10" r="6" fill="none" strokeWidth="2" className="stroke-[#4f46e5] dark:stroke-[#818cf8]" />}
      {kind === "dropped" && <path d="M6 10h8" strokeWidth="2" strokeLinecap="round" className="stroke-slate-500 dark:stroke-slate-400" />}
    </svg>
  );
}

/** Which slots of an activity randomSwap works out and which it tries, by level. */
export function LevelsDiagram() {
  const side = (title: string, key: "stock" | "changed") => (
    <div>
      <div className="text-sm font-medium">{title}</div>
      <table className="mt-2 text-sm">
        <thead className="sr-only">
          <tr>
            <th scope="col">Level</th>
            <th scope="col">Slots</th>
          </tr>
        </thead>
        <tbody>
          {LEVELS.map((l) => (
            <tr key={l.name}>
              <th scope="row" className="py-1 pr-4 text-left font-normal whitespace-nowrap text-slate-600 dark:text-slate-300">
                {l.name}
              </th>
              <td className="py-1">
                <span className="flex gap-1.5">
                  {l[key].map((k, i) => (
                    <Dot key={i} kind={k} />
                  ))}
                </span>
                <span className="sr-only">{l[key][1] === "tried" ? "every possible slot is tried in turn" : `only the best slot is tried, the others are ${l[key][1]}`}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <figure className="card p-4 sm:p-5">
      <figcaption className="font-medium">What randomSwap does with an activity's slots, at each level</figcaption>
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        {side("FET 7.14.1", "stock")}
        {side("With both search patches", "changed")}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li className="flex items-center gap-1.5">
          <Dot kind="tried" /> Tried, best first, until one works
        </li>
        <li className="flex items-center gap-1.5">
          <Dot kind="worked out" /> Worked out in full, but not tried
        </li>
        <li className="flex items-center gap-1.5">
          <Dot kind="dropped" /> Dropped once it can't be the best
        </li>
      </ul>
      <p className="muted mt-3 text-sm">
        A sketch with six possible slots. The number of calls to randomSwap is limited too, and at level 13, or once that limit is reached, only a slot without conflicts can be used.
      </p>
    </figure>
  );
}

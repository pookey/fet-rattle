// The cards of the list on /about from which FET's developers can pick (pick.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { ReactNode } from "react";
import { A, Repo } from "./parts";
import type { Pick } from "./pick";

function Card({ p }: { p: Pick }) {
  return (
    <li id={p.id} className="card flex scroll-mt-20 flex-col gap-3 p-4">
      <h4 className="font-semibold">{p.title}</h4>
      <p className="text-sm">{p.what}</p>
      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        <Row name="Gain">{p.gain}</Row>
        <Row name="Needs">{p.needs}</Row>
        {p.size && (
          <Row name="Size">
            {p.size[0]} lines added, {p.size[1]} removed
          </Row>
        )}
        <Row name="Mind">{p.cost}</Row>
      </dl>
      <p className="mt-auto flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {p.patch && <Repo path={p.patch}>The patch</Repo>}
        {p.files?.map((f) => (
          <Repo key={f} path={f}>
            {f.slice(f.lastIndexOf("/", f.endsWith("README.md") ? f.length - 11 : f.length) + 1)}
          </Repo>
        ))}
        {p.more && <A href={`#${p.more}`}>How it works</A>}
      </p>
    </li>
  );
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate-600 dark:text-slate-300">{name}</dt>
      <dd>{children}</dd>
    </>
  );
}

export function Picks({ of }: { of: Pick[] }) {
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {of.map((p) => (
        <Card key={p.id} p={p} />
      ))}
    </ul>
  );
}

// FET's settings for the files it writes after generating (src/engine/fetoutput.ts): HTML level, what the timetables show,
// which timetables are written, the CSV files, and FET's "Select the data to print in the timetables" for each kind of
// timetable (src/interface/settingsdatatoprintintimetablesform.cpp).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useState } from "react";
import { changedOutput, OUTPUT_OPTIONS, TABLES, type OutputOption, type OutputSettings, type OutputValue } from "../../../../src/engine/fetoutput";
import { Modal } from "../../components/ui";

const PER_TABLE = new Set(TABLES.map((t) => t.label));
const GROUPS = [...new Set(OUTPUT_OPTIONS.map((o) => o.group))].filter((g) => !PER_TABLE.has(g));
const KEY = "fet-output";

/** The settings last used in this browser, for a timetable that has none yet. */
export function lastOutput(): OutputSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? changedOutput(v) : {};
  } catch {
    return {};
  }
}

export function rememberOutput(s: OutputSettings) {
  localStorage.setItem(KEY, JSON.stringify(changedOutput(s)));
}

function Field({ o, value, onChange }: { o: OutputOption; value: OutputValue; onChange: (v: OutputValue) => void }) {
  const id = `out-${o.flag}`;
  if (o.choices)
    return (
      <label className="block text-sm" htmlFor={id}>
        <span className="font-medium">{o.label}</span>
        <select id={id} className="input mt-1 w-full" value={String(value)} onChange={(e) => onChange(o.choices!.find((c) => String(c.value) === e.target.value)!.value)}>
          {o.choices.map((c) => (
            <option key={String(c.value)} value={String(c.value)}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <label className="flex items-start gap-2 py-0.5 text-sm" title={o.fixed}>
      <input type="checkbox" className="mt-0.5 accent-accent-600" checked={value === true} disabled={!!o.fixed} onChange={(e) => onChange(e.target.checked)} aria-describedby={o.fixed ? `${id}-why` : undefined} />
      <span>
        {o.label}
        {o.fixed && (
          <span id={`${id}-why`} className="muted block text-xs">
            {o.fixed}
          </span>
        )}
      </span>
    </label>
  );
}

export function FetOutputDialog({ open, onOpenChange, value, onSave }: { open: boolean; onOpenChange: (o: boolean) => void; value: OutputSettings; onSave: (s: OutputSettings) => void }) {
  const [draft, setDraft] = useState<OutputSettings>(value);
  const [table, setTable] = useState(TABLES[0].prefix);
  const get = (o: OutputOption) => (o.flag in draft ? draft[o.flag] : o.default);
  const set = (flag: string, v: OutputValue) => setDraft((d) => ({ ...d, [flag]: v }));
  const changes = Object.keys(changedOutput(draft)).length;
  const tableLabel = TABLES.find((t) => t.prefix === table)!.label;
  const tableOptions = OUTPUT_OPTIONS.filter((o) => o.group === tableLabel);
  /** FET's "apply to all tabs from 4 to 21": this kind's choices for every kind. */
  const toAll = () =>
    setDraft((d) => {
      const next = { ...d };
      for (const o of tableOptions) {
        const what = o.flag.slice(table.length);
        for (const t of TABLES) next[t.prefix + what] = get(o);
      }
      return next;
    });
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (o) setDraft(value);
        onOpenChange(o);
      }}
      title="Settings for FET's files"
      description="How FET writes its HTML timetables and other files after generating, as in FET's Settings menu. They apply to the next generation."
      wide
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm" aria-live="polite">
            {changes ? `${changes} changed from FET's defaults.` : "All as FET's defaults."}
          </p>
          <button type="button" className="btn-secondary" onClick={() => setDraft({})} disabled={!changes}>
            Back to FET's defaults
          </button>
        </div>
        {GROUPS.map((g) => (
          <fieldset key={g}>
            <legend className="label">{g}</legend>
            <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {OUTPUT_OPTIONS.filter((o) => o.group === g).map((o) => (
                <div key={o.flag} className={o.choices && (o.flag === "htmllevel" || o.flag === "language") ? "sm:col-span-2" : undefined}>
                  <Field o={o} value={get(o)} onChange={(v) => set(o.flag, v)} />
                </div>
              ))}
            </div>
          </fieldset>
        ))}
        <fieldset>
          <legend className="label">What each kind of timetable shows</legend>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm" htmlFor="out-table">
              <span className="sr-only">Kind of timetable</span>
              <select id="out-table" className="input" value={table} onChange={(e) => setTable(e.target.value)}>
                {TABLES.map((t) => (
                  <option key={t.prefix} value={t.prefix}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn-secondary" onClick={toAll}>
              Use these for every kind
            </button>
          </div>
          <div className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-3">
            {tableOptions.map((o) => (
              <Field key={o.flag} o={o} value={get(o)} onChange={(v) => set(o.flag, v)} />
            ))}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              onSave(changedOutput(draft));
              onOpenChange(false);
            }}
          >
            Save
          </button>
        </div>
      </div>
    </Modal>
  );
}

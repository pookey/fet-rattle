// Importing a CSV file, as FET's File > Import (src/edit/importcsv.ts). FET's own CSV export is recognised from its first line, as
// FET does, and needs no questions; for another file the page asks what FET's dialogs ask: the separator and quote (from the
// characters of the first line), whether the first line is a heading, and where each field comes from. Before anything changes the
// server runs the import on a copy and the page shows FET's warnings and what would be added, as FET shows them before adding.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { type Choice, type CsvKind, detect, type Field, FIELD_NAMES, FIELD_OPTIONS, IMPORT_LABELS, KIND_FIELDS, splitLine } from "../../../../src/edit/importcsv-format";
import { api } from "../../api";
import { Alert, Spinner } from "../../components/ui";
import { EditDialog } from "../../edit";
import type { Edit } from "../../edit";
import { useTimetableIds } from "../../useTimetable";

type Result = { warnings: string[]; dataWarnings: string[]; notes: string[]; added: Record<string, number> } | { refused: string };

const SHOWN = (ch: string) => (ch === "" ? "none" : ch === " " ? "space" : ch === "\t" ? "tab" : ch);
/** The heading FET's own export writes for a field, to match a column of a heading by name. */
const OWN: Partial<Record<Field, string>> = { room: "Room", minDaysWeight: "Weight", minDaysConsecutive: "Consecutive" };

/** A first choice for each field: the column of that name in a heading, else what FET's dialog starts with. */
function firstChoices(kind: Exclude<CsvKind, "teacherNotAvailable">, columns: string[], head: boolean): Partial<Record<Field, Choice>> {
  const out: Partial<Record<Field, Choice>> = {};
  for (const f of KIND_FIELDS[kind]) {
    const names = [FIELD_NAMES[f], OWN[f]].filter(Boolean).map((x) => x!.toLowerCase());
    const at = head ? columns.findIndex((c) => names.includes(c.trim().toLowerCase())) : -1;
    const o = FIELD_OPTIONS[f];
    if (at >= 0) out[f] = { column: at };
    else if (o.number) out[f] = { value: String(o.number.initial) };
    else if (o.skip) out[f] = "skip";
    else if (!o.text) out[f] = { column: 0 };
    else out[f] = f === "year" || f === "teacher" ? { column: 0 } : { value: o.initialText };
  }
  return out;
}

export function ImportCsvDialog({ kind, onClose }: { kind: CsvKind; onClose: () => void }) {
  const { org, tt } = useTimetableIds();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const found = useMemo(() => (file ? detect(kind, file.text) : null), [file, kind]);
  const [separator, setSeparator] = useState(",");
  const [quote, setQuote] = useState('"');
  const [head, setHead] = useState(true);
  const [fields, setFields] = useState<Partial<Record<Field, Choice>>>({});
  const own = typeof found === "object" && found?.known ? found.known : null;
  // When a file is opened: FET's own layout, or a first guess at the questions.
  useEffect(() => {
    if (!found || typeof found === "string") return;
    if (found.known) {
      setSeparator(found.known.separator);
      setQuote(found.known.quote);
      setHead(true);
      setFields(found.known.fields);
      return;
    }
    const sep = [",", ";", "\t", "|"].find((c) => found.separators.includes(c)) ?? "";
    const q = found.quotes.includes('"') ? '"' : "";
    setSeparator(sep);
    setQuote(q);
    setHead(true);
    if (kind !== "teacherNotAvailable") setFields(firstChoices(kind, splitLine(found.firstLine, q, sep), true));
  }, [found, kind]);
  const columns = typeof found === "object" && found ? splitLine(found.firstLine, quote, separator) : [];
  const edit: Edit | null = file ? { op: "importCsv", kind, file: file.name, text: file.text, separator, quote, head, fields } : null;
  const key = edit ? JSON.stringify(edit) : "";
  const [asked, setAsked] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setAsked(key), 300);
    return () => clearTimeout(t);
  }, [key]);
  const preview = useQuery({
    queryKey: ["preview", org, tt, asked],
    queryFn: () => api.post<{ takes: { imported: Result } | null }>(`/orgs/${org}/timetables/${tt}/edits/preview`, { edit: JSON.parse(asked) }),
    enabled: asked !== "" && typeof found === "object",
    gcTime: 0,
  });
  const result = preview.data?.takes?.imported;
  const open = async (f: File | undefined) => {
    setReadError(null);
    if (!f) return setFile(null);
    if (f.size > 4_000_000) return setReadError("This file is too large: the largest is 4 MB.");
    try {
      setFile({ name: f.name, text: await f.text() });
    } catch {
      setReadError("This file couldn't be read.");
    }
  };
  const nothing = result && !("refused" in result) && Object.values(result.added).every((n) => n === 0);
  return (
    <EditDialog
      open
      onOpenChange={(o) => !o && onClose()}
      wide
      title={`Import ${IMPORT_LABELS[kind]} from a CSV file`}
      description={
        kind === "teacherNotAvailable"
          ? "Use the layout of the file that “Download for spreadsheets” makes: a line for each teacher and hour, with a column for each day. 100 (or any other text) marks a time the teacher isn't available; a smaller weight makes a preferred-times constraint. As in FET, every teacher's not available times are replaced."
          : "A file from FET's own CSV export, or from “Download for spreadsheets”, is recognised at once. For another file, say how it's laid out. Nothing changes until you import, and the history can undo it."
      }
      submit="Import"
      edit={() => {
        if (!edit) return "Choose a file first";
        if (typeof found === "string") return found;
        if (asked !== key || preview.isFetching) return "Wait a moment: the import is being checked";
        if (result && "refused" in result) return result.refused;
        if (nothing) return "Nothing would be imported from this file";
        return edit;
      }}
    >
      <div>
        <label className="label" htmlFor="csv-file">
          CSV file
        </label>
        <label className="input flex cursor-pointer items-center gap-2">
          <FileUp className="size-4 shrink-0" />
          <span className="truncate">{file ? file.name : "Choose a file…"}</span>
          <input id="csv-file" type="file" accept=".csv,.txt,.dat,text/csv,text/plain" className="sr-only" onChange={(e) => open(e.target.files?.[0])} />
        </label>
        {readError && <p className="mt-1 text-sm text-rose-700 dark:text-rose-300">{readError}</p>}
      </div>
      {typeof found === "string" && <Alert tone="error">{found}</Alert>}
      {own && <Alert tone="info">This is the layout of FET's own export, so no questions are needed.</Alert>}
      {typeof found === "object" && found && !own && kind !== "teacherNotAvailable" && (
        <Layout
          kind={kind}
          firstLine={found.firstLine}
          separators={found.separators}
          quotes={found.quotes}
          separator={separator}
          quote={quote}
          head={head}
          columns={columns}
          fields={fields}
          onSeparator={(s) => (setSeparator(s), setFields(firstChoices(kind, splitLine(found.firstLine, quote, s), head)))}
          onQuote={(q) => (setQuote(q), setFields(firstChoices(kind, splitLine(found.firstLine, q, separator), head)))}
          onHead={setHead}
          onField={(f, c) => setFields({ ...fields, [f]: c })}
        />
      )}
      {file && typeof found === "object" && (preview.isFetching || asked !== key) && (
        <p className="muted flex items-center gap-2 text-sm">
          <Spinner className="size-4" /> Checking the file as FET would…
        </p>
      )}
      {result && asked === key && !preview.isFetching && <Outcome result={result} />}
    </EditDialog>
  );
}

function Layout(p: {
  kind: Exclude<CsvKind, "teacherNotAvailable">;
  firstLine: string;
  separators: string[];
  quotes: string[];
  separator: string;
  quote: string;
  head: boolean;
  columns: string[];
  fields: Partial<Record<Field, Choice>>;
  onSeparator: (s: string) => void;
  onQuote: (q: string) => void;
  onHead: (h: boolean) => void;
  onField: (f: Field, c: Choice) => void;
}) {
  const skipped = (f: Field) => p.fields[f] === "skip";
  // ChooseFieldsDialog: without groups there are no subgroups or group numbers, without subgroups no subgroup numbers, without
  // rooms no capacities.
  const off = (f: Field) =>
    ((f === "groupStudents" || f === "subgroup" || f === "subgroupStudents") && skipped("group")) || (f === "subgroupStudents" && skipped("subgroup")) || (f === "roomCapacity" && skipped("room"));
  return (
    <div className="space-y-4">
      <div>
        <p className="label">The first line of the file</p>
        <pre className="card overflow-x-auto p-2 text-xs">{p.firstLine}</pre>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="csv-sep">
            Separator between fields
          </label>
          <select id="csv-sep" className="input" value={p.separator} onChange={(e) => p.onSeparator(e.target.value)}>
            <option value="">none (one field per line)</option>
            {p.separators.map((s) => (
              <option key={s} value={s}>
                {SHOWN(s)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="csv-quote">
            Quote around text
          </label>
          <select id="csv-quote" className="input" value={p.quote} onChange={(e) => p.onQuote(e.target.value)}>
            <option value="">none</option>
            {p.quotes.map((s) => (
              <option key={s} value={s}>
                {SHOWN(s)}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="label">The first line</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="csv-head" checked={p.head} onChange={() => p.onHead(true)} /> is a heading
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="csv-head" checked={!p.head} onChange={() => p.onHead(false)} /> is data to import
          </label>
        </fieldset>
      </div>
      <div className="space-y-2">
        <p className="label mb-0">Where each field comes from</p>
        {KIND_FIELDS[p.kind].map((f) => (
          <FieldRow key={f} field={f} choice={p.fields[f]} columns={p.columns} disabled={off(f)} onChange={(c) => p.onField(f, c)} />
        ))}
      </div>
    </div>
  );
}

function FieldRow({ field, choice, columns, disabled, onChange }: { field: Field; choice: Choice | undefined; columns: string[]; disabled: boolean; onChange: (c: Choice) => void }) {
  const o = FIELD_OPTIONS[field];
  const mode = disabled || choice === "skip" ? "skip" : choice && "column" in choice ? "column" : "value";
  const id = `csv-field-${field}`;
  return (
    <div className="grid items-center gap-2 sm:grid-cols-[12rem_11rem_1fr]">
      <label htmlFor={id} className="text-sm font-medium">
        {FIELD_NAMES[field]}
      </label>
      <select
        id={id}
        className="input"
        disabled={disabled}
        value={mode}
        onChange={(e) => onChange(e.target.value === "skip" ? "skip" : e.target.value === "column" ? { column: 0 } : { value: o.number ? String(o.number.initial) : o.initialText })}
      >
        {o.skip && <option value="skip">Don't import</option>}
        <option value="column">From a column</option>
        {(o.text || o.number) && <option value="value">Same for every line</option>}
      </select>
      {mode === "column" && choice && choice !== "skip" && "column" in choice && (
        <select className="input" aria-label={`Column for ${FIELD_NAMES[field]}`} value={choice.column} onChange={(e) => onChange({ column: Number(e.target.value) })}>
          {columns.map((c, i) => (
            <option key={i} value={i}>
              {`Column ${i + 1}${c ? `: ${c.length > 40 ? c.slice(0, 40) + "…" : c}` : ""}`}
            </option>
          ))}
        </select>
      )}
      {mode === "value" && choice && choice !== "skip" && "value" in choice && (
        <input
          className="input"
          aria-label={`Value of ${FIELD_NAMES[field]} for every line`}
          type={o.number ? "number" : "text"}
          min={o.number?.min}
          max={o.number?.max}
          value={choice.value}
          onChange={(e) => onChange({ value: e.target.value })}
        />
      )}
    </div>
  );
}

function Lines({ title, lines, tone }: { title: string; lines: string[]; tone?: "warn" }) {
  if (!lines.length) return null;
  return (
    <details className="card p-3" open={lines.length <= 12}>
      <summary className={`cursor-pointer text-sm font-semibold ${tone === "warn" ? "text-amber-800 dark:text-amber-300" : ""}`}>
        {title} ({lines.length.toLocaleString()})
      </summary>
      <ul className="mt-2 max-h-48 space-y-0.5 overflow-auto font-mono text-xs whitespace-pre-wrap">
        {lines.slice(0, 1000).map((l, i) => (
          <li key={i}>{l}</li>
        ))}
        {lines.length > 1000 && <li className="muted">and {(lines.length - 1000).toLocaleString()} more</li>}
      </ul>
    </details>
  );
}

function Outcome({ result }: { result: Result }) {
  if ("refused" in result) return <Alert tone="error" title="FET can't import this file">{result.refused}</Alert>;
  return (
    <div className="space-y-2">
      <Alert tone="success" title="What the import would do">
        <ul className="space-y-0.5">
          {result.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      </Alert>
      <Lines title="FET's warnings about the file" lines={result.warnings} tone="warn" />
      <Lines title="FET's notes about the data" lines={result.dataWarnings} />
    </div>
  );
}

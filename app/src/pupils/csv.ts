// Pupils from a spreadsheet saved as CSV: one row a pupil, with a header row. Columns, in any order and any case:
//   Name (needed), Code (optional), Year (needed unless the file is for one year), Classes (several, separated by ";"),
//   and any other column is an option block or a class list: its value in a row is a class that pupil takes, or empty.
// So both "Name,Year,Tutor group,Block A,Block B" and "Name,Year,Classes" work. Commas, semicolons or tabs separate the
// columns: whichever the header row uses. Used by the app's upload, in the browser; the server checks the result again.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export interface CsvPupil {
  name: string;
  code: string;
  year: string;
  classes: string[];
  /** The row's number in the file, counted from 1 with the header, for messages. */
  row: number;
}

export type CsvResult = { ok: true; pupils: CsvPupil[] } | { ok: false; error: string };

/** RFC 4180 rows: quoted fields may hold the separator, newlines and doubled quotes. */
function rows(text: string, sep: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      out.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    out.push(row);
  }
  return out.filter((r) => r.some((f) => f.trim() !== ""));
}

export function readPupilsCsv(text: string, oneYear?: string): CsvResult {
  const t = text.replace(/^\uFEFF/, "");
  const first = t.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const all = rows(t, sep);
  if (all.length < 2) return { ok: false, error: "The file needs a header row and at least one pupil" };
  const head = all[0].map((h) => h.trim().toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const name = col("name");
  const code = col("code");
  const year = col("year");
  const classes = col("classes");
  if (name < 0) return { ok: false, error: 'The header row needs a "Name" column' };
  if (year < 0 && !oneYear) return { ok: false, error: 'The header row needs a "Year" column' };
  const blocks = head.map((_, i) => i).filter((i) => ![name, code, year, classes].includes(i));
  const pupils: CsvPupil[] = [];
  for (let r = 1; r < all.length; r++) {
    const f = (i: number) => (i >= 0 ? (all[r][i] ?? "").trim() : "");
    const p: CsvPupil = { name: f(name), code: f(code), year: year >= 0 ? f(year) || oneYear || "" : oneYear!, classes: [], row: r + 1 };
    if (!p.name) return { ok: false, error: `Row ${r + 1} has no name` };
    if (!p.year) return { ok: false, error: `Row ${r + 1} (${p.name}) has no year` };
    const cs = [...(classes >= 0 ? f(classes).split(";") : []), ...blocks.map(f)].map((c) => c.trim()).filter(Boolean);
    p.classes = [...new Set(cs)];
    if (!p.classes.length) return { ok: false, error: `Row ${r + 1} (${p.name}) has no classes` };
    pupils.push(p);
  }
  return { ok: true, pupils };
}

// A limit of a constraint's field, as schema.json writes it: a number, or an expression of the timetable's sizes.
// Apart from schema.ts so that the app's pages can use it without loading the schema.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
export type Limit = number | string | null;

/** Evaluates a limit such as `days*hours/2` (whole-number division), or `days_by_mode`. */
export function evalLimit(v: Limit, vars: { days: number; hours: number; terms: number; days_per_term: number; ma: boolean }): number | null {
  if (typeof v !== "string") return v;
  if (v === "days_by_mode") return vars.ma ? Math.floor(vars.days / 2) - 1 : vars.days - 1;
  const tokens = v.match(/[A-Za-z_]+|[0-9]+|[-+*/()]/g) ?? [];
  let k = 0;
  const atom = (): number => {
    const t = tokens[k++];
    if (t === "(") {
      const x = sum();
      k++;
      return x;
    }
    if (/^[0-9]+$/.test(t)) return Number(t);
    const x = (vars as any)[t];
    if (typeof x !== "number") throw new Error(`unknown name in limit ${v}`);
    return x;
  };
  const product = (): number => {
    let x = atom();
    while (tokens[k] === "*" || tokens[k] === "/") {
      const op = tokens[k++];
      const y = atom();
      x = op === "*" ? x * y : Math.floor(x / y);
    }
    return x;
  };
  const sum = (): number => {
    let x = product();
    while (tokens[k] === "+" || tokens[k] === "-") {
      const op = tokens[k++];
      const y = product();
      x = op === "+" ? x + y : x - y;
    }
    return x;
  };
  return sum();
}

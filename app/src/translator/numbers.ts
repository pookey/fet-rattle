// Numbers as FET 7.14.0 reads and writes them (docs/design/model.md, "Numbers"; tools/schema/model.py).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

const SPACE = /^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g;

/** CustomFETString::number (timetable_defs.cpp): 6 decimals, exact ties away from zero, no trailing zeros, no "-0". */
export function fetNumber(x: number): string {
  let s: string;
  if (Math.abs(x) >= 1e21) {
    // toFixed would give an exponent; such a double is a whole number.
    s = BigInt(x).toString();
  } else {
    // toFixed rounds the exact binary value, and a tie to the larger magnitude: the same as Python's Decimal ROUND_HALF_UP.
    s = x.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  }
  return s === "-0" || s === "" ? "0" : s;
}

/** QString::toInt: optional space around a sign and digits; anything else, or more than 32 bits, is 0. */
export function toInt(s: string): number {
  const t = s.replace(SPACE, "");
  if (!/^[-+]?[0-9]+$/.test(t)) return 0;
  const n = Number(t);
  if (!(n >= -(2 ** 31) && n < 2 ** 31)) return 0;
  return n === 0 ? 0 : n;
}

/** customFETStrToDouble (timetable_defs.cpp 330). null stands for a value that isn't finite. */
export function toDouble(s: string): number | null {
  let t = s.replace(SPACE, "");
  if (/^[-+]?(inf|nan)$/i.test(t)) return null;
  const m = /^([-+]?)([0-9,]*)(\.[0-9]*)?([eE][-+]?[0-9]+)?$/.exec(t);
  if (!m || !/[0-9]/.test(m[2] + (m[3] ?? ""))) return 0;
  if (m[2].includes(",")) {
    if (!/^[0-9]{1,3}(,[0-9]{3})+$/.test(m[2])) return 0;
    t = t.replace(/,/g, "");
  }
  const x = Number(t);
  if (!Number.isFinite(x)) return null;
  return Number(fetNumber(x));
}

/** Python's float(...) of "" etc. is never reached: callers check first. A weight as FET writes it. */
export function fetWeight(w: number | "inf"): string {
  return w === "inf" || w === Infinity ? "inf" : fetNumber(w);
}

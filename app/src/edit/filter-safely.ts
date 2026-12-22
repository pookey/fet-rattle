// Running FET's advanced filter on the server without letting a regular expression stop it. JavaScript can't interrupt a regular
// expression once it runs, and one that backtracks badly, such as ^(\w+)+$, can take minutes on one activity's text, holding
// the only thread that answers everyone. So a filter with a regular expression runs in a worker thread, which is stopped after
// TIME_LIMIT; the edit is then refused. The texts are made here (that is linear) and only the matching runs there.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { Worker } from "node:worker_threads";
import type { FetModel } from "../translator/model.js";
import { type ActivityFilter, describer, FILTER_ON, type FilterRow, filtered, hasRegexp, holds } from "./activityfilter.js";

export const TIME_LIMIT = 2000;
/** The most text sent to be searched: a regular expression over every text with constraints of a very large file is refused. */
export const MAX_TEXT = 200_000_000;
export const TOO_SLOW = "This regular expression takes too long to search with. Please try a simpler one.";
export const TOO_MUCH = "There is too much text to search with a regular expression here. Please search the shorter descriptions, or use “Contains”.";

const WORKER = `
const { parentPort, workerData } = require("node:worker_threads");
const holds = ${holds.toString()};
const { filter, ids, texts, kinds } = workerData;
const out = [];
for (let i = 0; i < ids.length; i++) {
  const t = {};
  for (let k = 0; k < kinds.length; k++) t[kinds[k]] = texts[k][i];
  if (holds(filter, t)) out.push(ids[i]);
}
parentPort.postMessage(out);
`;

/** The ids of every activity the filter picks, or why it can't be run. */
export async function pickSafely(m: FetModel, f: ActivityFilter, limit = TIME_LIMIT): Promise<number[] | string> {
  const filter = { all: f.all, caseSensitive: f.caseSensitive, rows: f.rows };
  if (!hasRegexp(filter)) return filtered(m, filter);
  const kinds = FILTER_ON.filter((on) => f.rows.some((r) => r.on === on));
  const d = describer(m);
  const texts: string[][] = kinds.map(() => []);
  let size = 0;
  for (const a of m.activities) {
    kinds.forEach((on: FilterRow["on"], k) => {
      const t = d[on](a);
      size += t.length;
      texts[k].push(t);
    });
    if (size > MAX_TEXT) return TOO_MUCH;
  }
  return await new Promise((resolve) => {
    const w = new Worker(WORKER, { eval: true, workerData: { filter, ids: m.activities.map((a) => a.id), texts, kinds } });
    const timer = setTimeout(() => {
      void w.terminate();
      resolve(TOO_SLOW);
    }, limit);
    w.once("message", (ids: number[]) => {
      clearTimeout(timer);
      void w.terminate();
      resolve(ids);
    });
    w.once("error", (e: Error) => {
      clearTimeout(timer);
      resolve(`The filter could not be run: ${e.message}`);
    });
  });
}

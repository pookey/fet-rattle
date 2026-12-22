// Changing the number of days and hours, checked against FET itself: for every FET example file and hand-made case, and for
// each of several changes (fewer days, one day, more days, fewer hours, ...), FET's own DaysForm::ok and HoursForm::ok (the
// `resize` mode of tools/schema/reference/driver.cpp) and the app's timeNames edit must give the same file, byte for byte, and
// the same numbers of constraints modified and removed. The app keeps what FET opens again (applyEdit), so its file is compared
// with FET's file after FET has opened and saved it once more: a repair can make two constraints the same, and opening drops
// the second, as Rules::addTimeConstraint does for any file.
//
//   npx tsx scripts/dayhour-check.ts [--image fet-app-readwrite] [--work DIR]
//
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { applyEdit, preview, type Edit } from "../src/edit/index.js";
import type { FetModel, NamePair } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const IMAGE = opt("--image", "fet-app-readwrite");
const WORK = path.resolve(opt("--work", path.join(os.tmpdir(), "fet-dayhour-check")));
/** Each change, as the driver takes it: N sets the number, +N or -N changes it (never under 1). */
const CHANGES: [string, string][] = process.env.FEW ? [["-1", "-1"]] : [
  ["-1", "+0"], ["1", "+0"], ["+2", "+0"], ["+0", "-1"], ["+0", "-3"], ["+0", "1"], ["+0", "+3"], ["-2", "-2"], ["2", "2"], ["+1", "+1"],
];

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith(".fet")) out.push(p);
  }
  return out.sort();
}

const number = (a: string, now: number) => Math.max(1, a.startsWith("+") || a.startsWith("-") ? now + Number(a) : Number(a));

/** The names of the driver: the first ones kept, new ones as the forms name them (DaysForm::numberOfDaysChanged). */
function names(list: NamePair[], n: number, long: string): NamePair[] {
  const out = list.slice(0, n);
  for (let i = out.length; i < n; i++) out.push({ name: String(i + 1), longName: `${long} ${i + 1}` });
  return out;
}

async function main() {
  const files = [...walk(path.join(ROOT, "upstream/fet-7.14.1/examples")), ...walk(path.join(ROOT, "oracle/cases"))];
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(path.join(WORK, "in"), { recursive: true });
  files.forEach((f, i) => copyFileSync(f, path.join(WORK, "in", `${i}.fet`)));
  const models = files.map((f) => readFet(readFileSync(f)));
  console.log(`${files.length} files, ${CHANGES.length} changes each`);
  let same = 0, cantReopen = 0, mornings = 0, changed = 0, sameNames = 0, openedDiffers = 0, refused = 0, modified = 0, removed = 0;
  const failures: string[] = [];
  for (const [d, h] of CHANGES) {
    const out = path.join(WORK, `out${d}${h}`);
    mkdirSync(out, { recursive: true });
    await run("docker", ["run", "--rm", "--network", "none", "-e", "LANG=C.UTF-8", "-v", `${WORK}:/w`, IMAGE, "/w/in", `/w/${path.basename(out)}`, "resize", d, h], { maxBuffer: 1 << 28 });
    // FET's files, opened and saved again by FET.
    const again = path.join(WORK, `again${d}${h}`);
    mkdirSync(path.join(again, "in"), { recursive: true });
    mkdirSync(path.join(again, "out"), { recursive: true });
    files.forEach((_, i) => existsSync(path.join(out, `${i}.fet`)) && copyFileSync(path.join(out, `${i}.fet`), path.join(again, "in", `${i}.fet`)));
    await run("docker", ["run", "--rm", "--network", "none", "-e", "LANG=C.UTF-8", "-v", `${again}:/w`, IMAGE, "/w/in", "/w/out"], { maxBuffer: 1 << 28 });
    files.forEach((f, i) => {
      const r = models[i];
      const rel = path.relative(ROOT, f);
      const status = readFileSync(path.join(out, `${i}.status`), "utf8").trim();
      if (!r.ok) return status === "exit 0" ? failures.push(`${rel}: FET reads it but the app doesn't`) : refused++;
      if (status !== "exit 0") return failures.push(`${rel} ${d} ${h}: FET stopped (${status})`);
      const m: FetModel = r.model;
      const nd = number(d, m.days.length), nh = number(h, m.hours.length);
      const ma = m.mode === "Mornings_Afternoons";
      const edit = {
        op: "timeNames",
        days: names(m.days, nd, "Day"),
        hours: names(m.hours, nh, "Hour"),
        realDays: ma ? names(m.realDays ?? [], Math.trunc(nd / 2), "Real day") : null,
        realHours: ma ? names(m.realHours ?? [], 2 * nh, "Real hour") : null,
      } as Edit;
      const a = applyEdit(m, edit);
      // The driver's names for new days or hours can be the same as old ones; then DaysForm::ok refuses, and so must the app.
      const dup = (l: NamePair[] | null) => !!l && new Set(l.map((x) => x.name)).size !== l.length;
      if (edit.op === "timeNames" && (dup(edit.days) || dup(edit.hours) || dup(edit.realDays) || dup(edit.realHours))) {
        if (a.ok || !a.refusal.startsWith("Duplicate names not allowed")) failures.push(`${rel} ${d} ${h}: two names are the same, but the app doesn't refuse`);
        return sameNames++;
      }
      if (ma) mornings++;
      const reopens = readFileSync(path.join(again, "out", `${i}.status`), "utf8").trim() === "exit 0";
      // FET can write a file that it can't open again: a repair to 0 (min real days with one day) that its reader refuses. The app
      // keeps only what opens, so it refuses the change, with the reader's message.
      if (!reopens && !a.ok) return cantReopen++;
      if (!a.ok) return failures.push(`${rel} ${d} ${h}: the app refuses it: ${a.refusal}`);
      if (readFileSync(path.join(again, "out", `${i}.status`), "utf8").trim() !== "exit 0") return failures.push(`${rel} ${d} ${h}: FET can't open its own file`);
      const want = readFileSync(path.join(again, "out", `${i}.fet`));
      if (!want.equals(readFileSync(path.join(out, `${i}.fet`)))) openedDiffers++;
      if (!want.equals(Buffer.from(writeFet(a.model), "utf8"))) return failures.push(`${rel} ${d} ${h}: the file differs from FET's`);
      // FET's counts: a line for the days and one for the hours, each "modified removed".
      const counts = readFileSync(path.join(out, `${i}.resize`), "utf8").trim().split("\n").map((l) => l.split(" ").map(Number));
      const fm = counts[0][0] + counts[1][0], fr = counts[0][1] + counts[1][1];
      const p = preview(m, edit);
      const pm = p?.modified ?? 0, pr = p ? p.timeConstraints + p.spaceConstraints : 0;
      if (pm !== fm || pr !== fr) return failures.push(`${rel} ${d} ${h}: FET modifies ${fm} and removes ${fr}, the app says ${pm} and ${pr}`);
      same++;
      if (fm || fr) changed++;
      modified += fm;
      removed += fr;
    });
    console.log(`${d} days ${h} hours: ${same} same so far`);
  }
  for (const f of failures.slice(0, 40)) console.log("FAIL " + f);
  console.log(`${same} same as FET (${changed} with constraints changed: ${modified} modified, ${removed} removed); ${mornings} of them in the mornings-afternoons mode; ${sameNames} refused by both for two same names; ${cantReopen} refused by the app where FET writes a file it can't open again; ${refused} files both refuse; in ${openedDiffers} of the same, FET's own save changed when opened again`);
  if (failures.length) {
    console.log(`${failures.length} failures`);
    process.exit(1);
  }
  console.log("Day and hour check passed");
}

main();

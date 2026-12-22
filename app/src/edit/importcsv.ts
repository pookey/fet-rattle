// FET's CSV import (File > Import): activity tags, rooms and buildings, subjects, teachers, years/groups/subgroups, activities, and
// teachers' unavailable times. A port of src/interface/importinterface.cpp. FET asks in dialogs: the separator and quote (with the
// first line shown), whether the first line is the heading, then for each field which column it comes from or which value it always
// has, and shows its warnings before adding. Here those answers come with the import (`CsvImport`), `detect` makes FET's guess from
// the first line, and `importCsv` returns the warnings with what it added, so the app can show them before and after.
// Not ported: the progress dialogs and "cancel"; FET's remembered last folder.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Activity, Constraint, FetModel, StudentsSet } from "../translator/model.js";
import { fetNumber } from "../translator/numbers.js";
import { type Choice, type CsvImport, type Field, FIELD_NAMES, FIELD_OPTIONS, FIELDS, KIND_FIELDS, linesOf, splitLine } from "./importcsv-format.js";
export * from "./importcsv-format.js";
import { renumber } from "./remove.js";

export interface ImportResult {
  /** FET's warnings while reading the file (warnText), shown before adding. */
  warnings: string[];
  /** FET's warnings about the data (dataWarning), shown with them. */
  dataWarnings: string[];
  /** What FET says after adding (its counts and lastWarning's notes). */
  notes: string[];
  /** How many of each were added, for the history. */
  added: { activityTags: number; buildings: number; rooms: number; subjects: number; teachers: number; years: number; groups: number; subgroups: number; activities: number; subactivities: number; constraints: number; removedConstraints: number };
}

const MAX_SPLIT_OF_AN_ACTIVITY = 1000; // timetable_defs.h
/** The largest file taken, in characters. */
export const MAX_CSV = 4_000_000;

/** QString::toInt(&ok, 10): optional spaces around an optional sign and digits, within 32 bits. */
function intOf(s: string): number | null {
  const t = s.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, "");
  if (!/^[-+]?[0-9]+$/.test(t)) return null;
  const n = Number(t);
  return n >= -(2 ** 31) && n < 2 ** 31 ? n + 0 : null;
}

/** customFETStrToDouble(&ok): QLocale::C's toDouble (a "1,000" group separator allowed), then rounded to 6 decimals. */
function doubleOf(s: string): number | null {
  let t = s.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, "");
  if (/^[-+]?inf$/i.test(t)) return t.startsWith("-") ? -Infinity : Infinity;
  const m = /^([-+]?)([0-9,]*)(\.[0-9]*)?([eE][-+]?[0-9]+)?$/.exec(t);
  if (!m || !/[0-9]/.test(m[2] + (m[3] ?? ""))) return null;
  if (m[2].includes(",")) {
    if (!/^[0-9]{1,3}(,[0-9]{3})+$/.test(m[2])) return null;
    t = t.replace(/,/g, "");
  }
  const x = Number(t);
  return Number.isFinite(x) ? Number(fetNumber(x)) : x;
}

type Lists = Partial<Record<Field, string[]>>;

/**
 * Import::readFields: each line (but the heading) split into fields; one with another number of fields than the first line is
 * skipped, and so is one with a field that FET checks and finds wrong (FET's order of checks, by field). A line the same as an
 * earlier one is skipped too, but kept again when it gives durations, as activities do. Returns the kept lines' values by field.
 */
function readFields(imp: CsvImport, mode: FetModel["mode"], choice: Partial<Record<Field, Choice>>, warn: string[]): { lists: Lists; lines: number[] } | string {
  const all = linesOf(imp.text);
  if (!all.length) return "The first line of the file is empty. Please fix this.";
  const numberOfFields = splitLine(all[0], imp.quote, imp.separator).length;
  for (const f of FIELDS) {
    const c = choice[f];
    if (c && c !== "skip" && "column" in c && (c.column < 0 || c.column >= numberOfFields)) return `There is no column ${c.column + 1} in the first line`;
  }
  const lists: Lists = {};
  for (const f of FIELDS) if (choice[f] !== undefined && choice[f] !== "skip") lists[f] = [];
  const lines: number[] = [];
  const item: Record<Field, string> = Object.fromEntries(FIELDS.map((f) => [f, ""])) as Record<Field, string>;
  const seen = new Set<string>();
  const name = (f: Field) => FIELD_NAMES[f];
  all.forEach((line, at) => {
    const lineNumber = at + 1;
    if (lineNumber === 1 && imp.head) return;
    const fields = splitLine(line, imp.quote, imp.separator, (k) =>
      warn.push(
        k === "separator"
          ? `Warning: FET expected field separator or text separator in line ${lineNumber}. Import might be incorrect.`
          : `Warning: FET expected closing text separator in line ${lineNumber}. Import might be incorrect.`,
      ),
    );
    /** The split duration from the total ("1+1+..."), or checked against it, as FET does for both kinds of choice. */
    const splitCheck = (): boolean => {
      let ok = true;
      const i: Field = "splitDuration";
          if (item.splitDuration === "") {
            if (item.totalDuration !== "") {
              const total = intOf(item.totalDuration);
              if (total !== null && total >= 1) {
                if (total <= MAX_SPLIT_OF_AN_ACTIVITY) item.splitDuration = Array.from({ length: total }, () => "1").join("+");
                else {
                  warn.push(`Skipped line ${lineNumber}: Field '${name("totalDuration")}' produces too many subactivities.`);
                  ok = false;
                }
              } else {
                warn.push(`Skipped line ${lineNumber}: Field '${name("totalDuration")}' contains incorrect data.`);
                ok = false;
              }
            } else {
              warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' is empty.`);
              ok = false;
            }
          } else {
            const parts = item.splitDuration.split("+").filter((x) => x !== "");
            if (parts.length <= MAX_SPLIT_OF_AN_ACTIVITY) {
              let sum = 0;
              for (const p of parts) {
                const v = intOf(p);
                // FET adds what QString::toInt gives (0 when it fails) and only notes the failure; the line is then skipped.
                sum += v ?? 0;
                if (v === null) {
                  ok = false;
                  warn.push(`Skipped line ${lineNumber}: Field '${name("splitDuration")}' doesn't contain an integer value.`);
                } else ok = true;
              }
              if (item.totalDuration === "") item.totalDuration = String(sum);
              else {
                const total = intOf(item.totalDuration);
                ok = total !== null;
                if ((total ?? 0) !== sum) {
                  warn.push(`Skipped line ${lineNumber}: Fields '${name(i)}' and '${name("totalDuration")}' do not have the same value.`);
                  ok = false;
                }
              }
            } else {
              warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' contains too many subactivities.`);
              ok = false;
            }
          }
              return ok;
    };
    let ok = true;
    if (numberOfFields !== fields.length) {
      warn.push(`Skipped line ${lineNumber}: FET expected ${numberOfFields} fields but found ${fields.length} fields.`);
      ok = false;
    } else {
      for (const i of FIELDS) {
        const c = choice[i];
        if (c === undefined || c === "skip") continue;
        if ("value" in c) {
          // FET's default item: not checked, but a split duration is still worked out.
          item[i] = c.value;
          if (ok && i === "splitDuration") ok = splitCheck();
          continue;
        }
        item[i] = fields[c.column];
        if (i === "subject") {
          if (item[i].split("|").includes("")) {
            warn.push(item[i].includes("|") ? `Skipped line ${lineNumber}: Field '${name(i)}' contains empty components.` : `Skipped line ${lineNumber}: Field '${name(i)}' is empty.`);
            ok = false;
          }
        }
        if (ok && item[i] === "") {
          if (i === "year" || i === "teacher") {
            warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' is empty.`);
            ok = false;
          }
          if (i === "yearStudents" || i === "groupStudents" || i === "subgroupStudents") item[i] = "0";
          // FET's default item: "" when the capacity comes from a column, so the check below skips the line.
          if (i === "roomCapacity") item[i] = "";
          if (i === "minDays") item[i] = "0";
          if (i === "minDaysWeight") {
            if (item.minDays === "") {
              ok = false;
              warn.push(`Skipped line ${lineNumber}: Field '${name("minDays")}' is empty.`);
            } else item[i] = "95";
          }
          if (i === "minDaysConsecutive") {
            if (item.minDays === "") {
              ok = false;
              warn.push(`Skipped line ${lineNumber}: Field '${name("minDays")}' is empty.`);
            } else item[i] = "N";
          }
        }
        if (ok && i === "subgroup" && item.subgroup !== "" && item.group === "") {
          warn.push(`Skipped line ${lineNumber}: Field '${name("group")}' is empty.`);
          ok = false;
        }
        if (ok && i === "splitDuration") ok = splitCheck();
        if (ok && item.building !== "" && item.room === "" && i === "room") warn.push(`Warning in line ${lineNumber}: Field with building name doesn't relate to a room`);
        if (ok && (i === "yearStudents" || i === "groupStudents" || i === "subgroupStudents" || i === "roomCapacity" || i === "totalDuration" || i === "minDays")) {
          if (item[i] !== "") {
            const ma = mode === "Mornings_Afternoons" && i === "minDays";
            const half = ma && item[i].endsWith("h");
            const v = intOf(half ? item[i].slice(0, -1) : item[i]);
            if (v === null) {
              ok = false;
              warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' ${ma ? "doesn't contain an integer value or an integer value followed by 'h'." : "doesn't contain an integer value."}`);
            } else if (v < 0) {
              ok = false;
              warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' ${half ? "contains an invalid integer value followed by 'h'." : "contains an invalid integer value."}`);
            }
          } else if (i !== "totalDuration") {
            ok = false;
            warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' doesn't contain an integer value.`);
          }
        }
        if (ok && i === "minDaysWeight") {
          const w = doubleOf(item[i]);
          if (w === null || Number.isNaN(w)) {
            ok = false;
            warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' doesn't contain a number (double) value.`);
          } else if (w < 0 || w > 100) {
            warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' contains an invalid number (double) value.`);
            ok = false;
          }
        }
        if (ok && i === "minDaysConsecutive") {
          const t = item[i].toUpperCase();
          if (["Y", "YES", "T", "TRUE", "1"].includes(t)) item[i] = "yes";
          else if (["N", "NO", "F", "FALSE", "0"].includes(t)) item[i] = "no";
          else {
            ok = false;
            warn.push(`Skipped line ${lineNumber}: Field '${name(i)}' contains an unknown value.`);
          }
        }
      }
    }
    if (ok) {
      // The line's values (the line number field holds FET's default "line" at this point), as FET joins them.
      const check = FIELDS.map((f) => (f === "line" ? "line" : item[f]) + " ").join("");
      if (seen.has(check)) {
        if (choice.splitDuration !== undefined || choice.totalDuration !== undefined) warn.push(`Note about line ${lineNumber}: Data was already in a previous line. So this data will be imported once again.`);
        else {
          warn.push(`Skipped line ${lineNumber}: Data was already in a previous line.`);
          ok = false;
        }
      } else seen.add(check);
    }
    if (ok) {
      lines.push(lineNumber);
      for (const f of FIELDS) lists[f]?.push(item[f]);
    } else warn.push(`   Line ${lineNumber} is: ${line}`);
  });
  return { lists, lines };
}

const NOTHING = (): ImportResult["added"] => ({ activityTags: 0, buildings: 0, rooms: 0, subjects: 0, teachers: 0, years: 0, groups: 0, subgroups: 0, activities: 0, subactivities: 0, constraints: 0, removedConstraints: 0 });
const entity = (name: string) => ({ name, longName: "", code: "", comments: "" });

/**
 * Checks the choices against FieldOptions (ChooseFieldsDialog), with its rules that skipping a group skips its numbers and
 * subgroups, skipping a subgroup skips its number, and skipping a room skips its capacity; a room or a building is needed.
 */
function choicesOf(imp: CsvImport, mode: FetModel["mode"]): Partial<Record<Field, Choice>> | string {
  if (imp.kind === "teacherNotAvailable") return {};
  const out: Partial<Record<Field, Choice>> = { line: { value: "line" } };
  for (const f of KIND_FIELDS[imp.kind]) {
    const c = imp.fields[f] ?? "skip";
    const o = FIELD_OPTIONS[f];
    if (c === "skip" && !o.skip) return `Please choose where '${FIELD_NAMES[f]}' comes from`;
    if (c !== "skip" && "value" in c) {
      if (o.number) {
        const v = intOf(c.value);
        if (v === null || v < o.number.min || v > o.number.max) return `'${FIELD_NAMES[f]}' must be a whole number from ${o.number.min} to ${o.number.max}`;
      } else if (!o.text) return `'${FIELD_NAMES[f]}' must come from a column`;
    }
    out[f] = c;
  }
  if (out.group === "skip") Object.assign(out, { groupStudents: "skip", subgroup: "skip", subgroupStudents: "skip" });
  if (out.subgroup === "skip") out.subgroupStudents = "skip";
  if (out.room === "skip") out.roomCapacity = "skip";
  if (imp.kind === "activities") {
    // FET doesn't check a value given for every line, and stops (an assert) when it isn't a number; this refuses it instead.
    const v = (f: Field) => {
      const c = out[f];
      return c && c !== "skip" && "value" in c ? c.value : null;
    };
    const total = v("totalDuration");
    if (total !== null && intOf(total) === null) return `'${FIELD_NAMES.totalDuration}' must be a whole number`;
    const days = v("minDays");
    if (days !== null && intOf(mode === "Mornings_Afternoons" && days.endsWith("h") ? days.slice(0, -1) : days) === null) return `'${FIELD_NAMES.minDays}' must be a whole number`;
    const weight = v("minDaysWeight");
    if (weight !== null && (doubleOf(weight) === null || Number.isNaN(doubleOf(weight)))) return `'${FIELD_NAMES.minDaysWeight}' must be a number`;
  }
  if (imp.kind === "rooms" && out.room === "skip" && out.building === "skip") return "Please import rooms, buildings or both";
  for (const f of FIELDS) if (out[f] === "skip") delete out[f];
  return out;
}

/** Runs FET's import of `imp` on `m`. Returns the warnings and what was added, or FET's message when it refuses. */
export function importCsv(m: FetModel, imp: CsvImport): ImportResult | string {
  if (imp.separator.length > 1 || imp.quote.length > 1) return "The separator and the quote must be one character each";
  if (imp.kind === "teacherNotAvailable") return importTeacherNotAvailable(m, imp.text);
  const choice = choicesOf(imp, m.mode);
  if (typeof choice === "string") return choice;
  const warnings: string[] = [];
  const read = readFields(imp, m.mode, choice, warnings);
  if (typeof read === "string") return read;
  const { lists, lines } = read;
  const list = (f: Field) => lists[f] ?? [];
  const r: ImportResult = { warnings, dataWarnings: [], notes: [], added: NOTHING() };
  const has = (f: Field) => choice[f] !== undefined;
  const at = (f: Field, i: number) => list(f)[i];
  switch (imp.kind) {
    case "activityTags":
    case "subjects":
    case "teachers": {
      const f: Field = imp.kind === "activityTags" ? "activityTag" : imp.kind === "subjects" ? "subject" : "teacher";
      const target = imp.kind === "activityTags" ? m.activityTags : imp.kind === "subjects" ? m.subjects : m.teachers;
      list(f).forEach((v, i) => v === "" && warnings.push(`Skipped line ${lines[i]}: Field '${FIELD_NAMES[f]}' is empty.`));
      const incoming = new Set(list(f));
      for (const x of target) if (incoming.has(x.name)) r.dataWarnings.push(`${x.name} is already in FET data.`);
      const names = new Set(target.map((x) => x.name));
      let count = 0;
      list(f).forEach((v, i) => {
        if (v === "" || names.has(v)) return;
        names.add(v);
        const comments = has("comments") ? at("comments", i) : "";
        if (imp.kind === "activityTags") m.activityTags.push({ ...entity(v), comments, printable: true });
        else if (imp.kind === "subjects") m.subjects.push({ ...entity(v), comments });
        else m.teachers.push({ ...entity(v), comments, behavior: m.mode === "Mornings_Afternoons" ? "Unrestricted" : "", target: 0, qualified: [] });
        count++;
      });
      const what = imp.kind === "activityTags" ? "activity tags" : imp.kind;
      r.notes.push(`${count} ${what} added. Please check ${imp.kind === "activityTags" ? "activity tags" : imp.kind} form.`);
      r.added[imp.kind] = count;
      return r;
    }
    case "rooms":
      return importRooms(m, lists, lines, choice, r);
    case "students":
      return importStudents(m, lists, lines, choice, r);
    case "activities":
      return importActivities(m, lists, lines, choice, r);
  }
}

/** Import::importCSVRoomsAndBuildings: the buildings first (each new non-empty name once), then the rooms, real ones. */
function importRooms(m: FetModel, lists: Lists, lines: number[], choice: Partial<Record<Field, Choice>>, r: ImportResult): ImportResult {
  const w = r.warnings;
  const rooms = lists.room ?? [];
  const buildings = lists.building ?? [];
  const roomColumn = choice.room !== undefined && choice.room !== "skip" && "column" in choice.room;
  if (choice.room !== undefined) {
    const dup = new Set<string>();
    rooms.forEach((x, i) => (dup.has(x) ? w.push(`Skipped line ${lines[i]}: Field '${FIELD_NAMES.room}' is already in a previous line.`) : dup.add(x)));
  }
  if (choice.room === undefined && choice.building !== undefined) {
    const dup = new Set<string>();
    buildings.forEach((x, i) => (dup.has(x) ? w.push(`Skipped line ${lines[i]}: Field '${FIELD_NAMES.building}' is already in a previous line.`) : dup.add(x)));
  }
  if (choice.room !== undefined) rooms.forEach((x, i) => x === "" && w.push(`Skipped line ${lines[i]}: Field '${FIELD_NAMES.room}' is empty.`));
  if (!roomColumn && choice.building !== undefined) buildings.forEach((x, i) => x === "" && w.push(`Skipped line ${lines[i]}: Field '${FIELD_NAMES.building}' is empty.`));
  const incoming = new Set(rooms);
  for (const x of m.rooms) if (incoming.has(x.name)) r.dataWarnings.push(`${x.name} is already in FET data.`);
  if (!roomColumn) {
    const b = new Set(buildings);
    for (const x of m.buildings) if (b.has(x.name)) r.dataWarnings.push(`${x.name} is already in FET data.`);
  }
  const bNames = new Set(m.buildings.map((x) => x.name));
  let count = 0;
  for (const b of buildings) {
    if (b === "" || bNames.has(b)) continue;
    bNames.add(b);
    m.buildings.push(entity(b));
    count++;
  }
  const rNames = new Set(m.rooms.map((x) => x.name));
  let countRoom = 0;
  rooms.forEach((name, i) => {
    if (name === "" || rNames.has(name)) return;
    rNames.add(name);
    m.rooms.push({
      ...entity(name),
      comments: choice.comments !== undefined ? lists.comments![i] : "",
      building: choice.building !== undefined ? buildings[i] : "",
      capacity: intOf(lists.roomCapacity![i]) ?? 0,
      virtual: false,
      sets: [],
    });
    countRoom++;
  });
  r.notes.push(`${count} buildings added. Please check buildings form.`, `${countRoom} rooms added. Please check rooms form.`);
  r.added.buildings = count;
  r.added.rooms = countRoom;
  return r;
}

const set = (name: string, level: 0 | 1 | 2, number: number, comments: string): StudentsSet => ({
  name,
  longName: "",
  code: "",
  comments,
  level,
  number,
  below: [],
  categories: [],
  permanent: false,
  separator: " ",
});

/**
 * Import::importCSVStudents: first FET's warnings about names used at two levels, then for each line its year (a new one, or one
 * there already), its group in that year (a group of another year is shared), and its subgroup in that group, as FET's
 * addYearFast, addGroupFast and addSubgroupFast do. A name used for another kind of set is passed over.
 */
function importStudents(m: FetModel, lists: Lists, lines: number[], choice: Partial<Record<Field, Choice>>, r: ImportResult): ImportResult {
  const w = r.warnings;
  const years = lists.year ?? [];
  const groups = lists.group ?? [];
  const subgroups = lists.subgroup ?? [];
  const usedYears = new Set<string>();
  const usedGroups = new Set<string>();
  const usedSubgroups = new Set<string>();
  years.forEach((yearName, i) => {
    const groupName = groups[i] ?? "";
    const subgroupName = subgroups[i] ?? "";
    const line = lines[i];
    if (yearName !== "") usedYears.add(yearName);
    if (choice.group !== undefined) {
      if (groupName !== "") usedGroups.add(groupName);
      if (usedYears.has(groupName)) w.push(`Problem in line ${line}: Group name ${groupName} is taken for a year - please consider another name!`);
      if (usedGroups.has(yearName)) w.push(`Problem in line ${line}: Year name ${yearName} is taken for a group - please consider another name!`);
    }
    if (choice.subgroup !== undefined) {
      if (subgroupName !== "") usedSubgroups.add(subgroupName);
      if (usedYears.has(subgroupName)) w.push(`Problem in line ${line}: Subgroup name ${subgroupName} is taken for a year - please consider another name!`);
      if (usedGroups.has(subgroupName)) w.push(`Problem in line ${line}: Subgroup name ${subgroupName} is taken for a group - please consider another name!`);
      if (usedSubgroups.has(groupName)) w.push(`Problem in line ${line}: Group name ${groupName} is taken for a subgroup - please consider another name!`);
      if (usedSubgroups.has(yearName)) w.push(`Problem in line ${line}: Year name ${yearName} is taken for a subgroup - please consider another name!`);
    }
  });
  const byName = new Map(m.studentsSets.map((s) => [s.name, s]));
  for (const yn of m.years) {
    const y = byName.get(yn)!;
    if (usedYears.has(y.name)) r.dataWarnings.push(`Year ${y.name} is already in FET data.`);
    if (usedGroups.has(y.name)) r.dataWarnings.push(`Can't import group ${y.name}. Name is already taken for a year.`);
    if (usedSubgroups.has(y.name)) r.dataWarnings.push(`Can't import subgroup ${y.name}. Name is already taken for a year.`);
    for (const gn of y.below) {
      const g = byName.get(gn)!;
      if (usedYears.has(g.name)) r.dataWarnings.push(`Can't import year ${g.name}. Name is already taken for a group.`);
      if (usedGroups.has(g.name)) r.dataWarnings.push(`Group name ${g.name} is already in FET data (in the same or in another year).`);
      if (usedSubgroups.has(g.name)) r.dataWarnings.push(`Can't import subgroup ${g.name}. Name is already taken for a group.`);
      for (const sn of g.below) {
        if (usedYears.has(sn)) r.dataWarnings.push(`Can't import year ${sn}. Name is already taken for a subgroup.`);
        if (usedGroups.has(sn)) r.dataWarnings.push(`Can't import group ${sn}. Name is taken for a subgroup.`);
        if (usedSubgroups.has(sn)) r.dataWarnings.push(`Subgroup name ${sn} is already in FET data (in the same or in another group).`);
      }
    }
  }
  const groupInYear = new Set<string>();
  const subgroupInGroup = new Set<string>();
  for (const yn of m.years) for (const gn of byName.get(yn)!.below) {
    groupInYear.add(yn + "\u0000" + gn);
    for (const sn of byName.get(gn)!.below) subgroupInGroup.add(gn + "\u0000" + sn);
  }
  const comments = (i: number) => (choice.comments !== undefined ? lists.comments![i] : "");
  const add = (s: StudentsSet) => {
    m.studentsSets.push(s);
    byName.set(s.name, s);
  };
  years.forEach((yearName, i) => {
    let ok = true;
    let tryNext = false;
    const ss = byName.get(yearName);
    if (ss) {
      ok = false;
      if (ss.level === 0) tryNext = true;
    }
    if (ok) {
      add(set(yearName, 0, intOf(lists.yearStudents![i]) ?? 0, comments(i)));
      m.years.push(yearName);
      r.added.years++;
    }
    let groupName = "";
    if ((tryNext || ok) && choice.group !== undefined) {
      ok = true;
      tryNext = false;
      groupName = groups[i];
      if (groupName === "") ok = false;
      else {
        if (groupInYear.has(yearName + "\u0000" + groupName)) {
          ok = false;
          tryNext = true;
        }
        const gs = byName.get(groupName);
        if (gs && gs.level !== 1) ok = false;
        else if (gs && gs.level === 1 && (choice.subgroup === undefined || subgroups.length === 0)) {
          r.notes.push(`Group name ${groupName} exists in another year. It means that some years share the same group.`);
        }
        if (!gs && ok) add(set(groupName, 1, intOf(lists.groupStudents![i]) ?? 0, comments(i)));
        if (ok) {
          byName.get(yearName)!.below.push(groupName);
          groupInYear.add(yearName + "\u0000" + groupName);
          r.added.groups++;
        }
      }
    }
    if ((tryNext || ok) && choice.subgroup !== undefined) {
      ok = true;
      const subgroupName = subgroups[i];
      if (subgroupName === "") ok = false;
      else {
        if (subgroupInGroup.has(groupName + "\u0000" + subgroupName)) ok = false;
        const ss2 = byName.get(subgroupName);
        if (ss2 && ss2.level !== 2) ok = false;
        else if (ss2 && ss2.level === 2) r.notes.push(`Subgroup name ${subgroupName} exists in another group. It means that some groups share the same subgroup.`);
        if (!ss2 && ok) add(set(subgroupName, 2, intOf(lists.subgroupStudents![i]) ?? 0, comments(i)));
        if (ok) {
          byName.get(groupName)!.below.push(subgroupName);
          subgroupInGroup.add(groupName + "\u0000" + subgroupName);
          r.added.subgroups++;
        }
      }
    }
  });
  renumber(m);
  if (r.notes.length) r.notes.unshift("Notes:");
  r.notes.unshift(`${r.added.years} years added. Please check years form.`, `${r.added.groups} groups added. Please check groups form.`, `${r.added.subgroups} subgroups added. Please check subgroups form.`);
  return r;
}

/** Names split by "|" into a part's, then each by "+", empty names dropped; an empty field is one empty part. */
function partsOf(s: string): string[][] {
  const out = s === "" ? [] : s.split("|").map((p) => (p === "" ? [] : p.split("+").filter((x) => x !== "")));
  return out.length ? out : [[]];
}

/**
 * Import::importCSVActivities: every students set must exist, or nothing is imported. Then new teachers, subjects and activity
 * tags are added, and each line becomes an activity (Rules::addSimpleActivityFast) or a split one with its min days constraint
 * (addSplitActivityFastWithComponents), with ids from the largest plus one. A part with fewer "|" components takes the first one's.
 */
function importActivities(m: FetModel, lists: Lists, lines: number[], choice: Partial<Record<Field, Choice>>, r: ImportResult): ImportResult | string {
  const n = Math.max(...FIELDS.map((f) => (f === "line" ? 0 : (lists[f]?.length ?? 0))), 0);
  const fill = (f: Field, v: string) => lists[f] ?? Array.from({ length: n }, () => v);
  const students = fill("students", "");
  const subjects = fill("subject", "");
  const teachers = fill("teachers", "");
  const tags = fill("activityTags", "");
  const totals = fill("totalDuration", "1");
  const splits = fill("splitDuration", "1");
  const minDays = fill("minDays", "1");
  const weights = fill("minDaysWeight", "95");
  const consecutive = fill("minDaysConsecutive", "no");
  const byName = new Map(m.studentsSets.map((s) => [s.name, s]));
  const missing: string[] = [];
  for (const s of students) {
    if (s === "") continue;
    for (const p of s.split("|")) for (const name of p.split("+").filter((x) => x !== "")) if (!byName.has(name)) missing.push(`Students set ${name} doesn't exist. You must add (or import) years, groups and subgroups first.`);
  }
  if (missing.length) {
    return [
      "FET can't import activities, because FET needs to know the structure of the students sets. You must add (or import) years, groups and subgroups first.",
      "It is recommended to import also teachers, rooms, buildings, subjects and activity tags before importing activities. It is not needed, because FET will automatically do it, but you can check the activities CSV file by that.",
      ...missing,
    ].join("\n");
  }
  const w = r.warnings;
  const newNames = (have: string[], values: string[], plus: boolean, label: string) => {
    const known = new Set(have);
    const out: string[] = [];
    for (const v of values)
      for (const p of v.split("|"))
        for (const x of plus ? p.split("+").filter((y) => y !== "") : [p]) {
          if (known.has(x) || x === "") continue;
          r.dataWarnings.push(`${label} ${x} will be added.`);
          known.add(x);
          out.push(x);
        }
    return out;
  };
  const newTeachers = newNames(m.teachers.map((t) => t.name), teachers, true, FIELD_NAMES.teacher);
  const newSubjects = newNames(m.subjects.map((s) => s.name), subjects, false, FIELD_NAMES.subject);
  const newTags = newNames(m.activityTags.map((t) => t.name), tags, true, FIELD_NAMES.activityTag);
  for (const t of newTeachers) m.teachers.push({ ...entity(t), behavior: m.mode === "Mornings_Afternoons" ? "Unrestricted" : "", target: 0, qualified: [] });
  for (const s of newSubjects) m.subjects.push(entity(s));
  for (const t of newTags) m.activityTags.push({ ...entity(t), printable: true });
  const notes: string[] = [];
  if (newTeachers.length) notes.push(`${newTeachers.length} teachers added. Please check teachers form.`);
  if (newSubjects.length) notes.push(`${newSubjects.length} subjects added. Please check subjects form.`);
  if (newTags.length) notes.push(`${newTags.length} activity tags added. Please check activity tags form.`);
  r.added.teachers = newTeachers.length;
  r.added.subjects = newSubjects.length;
  r.added.activityTags = newTags.length;
  let id = 1;
  for (const a of m.activities) if (a.id >= id) id = a.id + 1;
  let incorrectConsecutive = false;
  const dedupe = (parts: string[][], what: string, line: number) =>
    parts.map((p) => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const x of p) {
        if (seen.has(x)) notes.push(`Line ${line}: Activity contains duplicate ${what} ${x} - please correct that`);
        else {
          seen.add(x);
          out.push(x);
        }
      }
      return out;
    });
  for (let i = 0; i < n; i++) {
    const line = lines[i];
    const weight = doubleOf(weights[i]) ?? 0;
    const teacherParts = dedupe(partsOf(teachers[i]), "teacher", line);
    const subjectParts = subjects[i] === "" ? [""] : subjects[i].split("|");
    const tagParts = dedupe(partsOf(tags[i]), "activity tag", line);
    const studentParts = dedupe(partsOf(students[i]), "students set", line);
    const comments = choice.comments !== undefined ? lists.comments![i] : "";
    const durations = splits[i].split("+").filter((x) => x !== "");
    const make = (aid: number, group: number, k: number, duration: number, total: number): Activity => ({
      id: aid,
      groupId: group,
      teachers: teacherParts[k] ?? teacherParts[0],
      subject: subjectParts[k] ?? subjectParts[0],
      tags: tagParts[k] ?? tagParts[0],
      students: studentParts[k] ?? studentParts[0],
      duration,
      totalDuration: total,
      number: null,
      active: true,
      comments,
    });
    if (durations.length === 1) {
      const duration = intOf(totals[i]) ?? 0;
      if (duration > 0) {
        m.activities.push(make(id, 0, 0, duration, duration));
        id++;
        r.added.activities++;
        r.added.subactivities++;
      } else notes.push(`Line ${line}: Activity duration is lower than 1 - please correct that`);
      continue;
    }
    const ds = durations.map((d) => intOf(d) ?? 0);
    if (ds.some((d) => d < 1)) {
      notes.push(`Line ${line}: Activity duration is lower than 1 - please correct that`);
      continue;
    }
    const total = ds.reduce((a, b) => a + b, 0);
    const half = minDays[i].endsWith("h");
    const days = intOf(half ? minDays[i].slice(0, -1) : minDays[i]) ?? 0;
    const c = consecutive[i].toUpperCase();
    let force = true;
    if (["YES", "Y", "TRUE", "T", "1"].includes(c)) force = true;
    else if (["NO", "N", "FALSE", "F", "0"].includes(c)) force = false;
    else incorrectConsecutive = true;
    const ids: number[] = [];
    ds.forEach((d, k) => {
      m.activities.push(make(id + k, id, k, d, total));
      ids.push(id + k);
    });
    if (days > 0) {
      const values = { ConsecutiveIfSameDay: force, ActivityIds: ids, MinDays: days };
      const constraint: Constraint = { type: half ? "MinHalfDaysBetweenActivities" : "MinDaysBetweenActivities", weight, active: true, comments: "", values };
      m.timeConstraints.push(constraint);
      r.added.constraints++;
    }
    id += ds.length;
    r.added.activities++;
    r.added.subactivities += ds.length;
  }
  if (incorrectConsecutive) notes.unshift(`Warning: found tags for the 'consecutive' field of min days which are not a valid Boolean value (1, 0, yes, no, y, n, true, false, t, f) - making them true`);
  if (notes.length) notes.unshift("Notes:");
  if (r.added.activities > 0) notes.unshift(`${r.added.activities} container activities (${r.added.subactivities} total activities) added. Please check activities form.`);
  r.notes.push(...notes);
  return r;
}

/**
 * Import::importCSVTeacherNotAvailable: FET's own file layout (teacher, hour, a weight for each day, comments), commas and double
 * quotes. Each teacher's not available times constraints and active preferred time slots constraints of the teacher alone are all
 * replaced: 100 (or more, or any text but "" and "false") makes a not available time; a smaller weight gives a preferred time
 * slots constraint for activities of duration 1 with every slot but those of that weight. Comments are read from the field after
 * the hours' count, not the days' (FET's index), and go to each new constraint of the teacher.
 */
function importTeacherNotAvailable(m: FetModel, text: string): ImportResult {
  const r: ImportResult = { warnings: [], dataWarnings: [], notes: [], added: NOTHING() };
  const w = r.warnings;
  const nd = m.days.length;
  const nh = m.hours.length;
  const teacherIndex = new Map<string, number>();
  m.teachers.forEach((t, i) => !teacherIndex.has(t.name) && teacherIndex.set(t.name, i));
  const hourIndex = new Map<string, number>();
  m.hours.forEach((h, i) => !hourIndex.has(h.name) && hourIndex.set(h.name, i));
  const matrix = m.teachers.map(() => Array.from({ length: nd * nh }, () => 0));
  const with100 = m.teachers.map(() => false);
  const withLess = m.teachers.map(() => false);
  const comments = m.teachers.map(() => "");
  const seen = new Set<string>();
  const expected = nd + 3;
  linesOf(text).forEach((line, at) => {
    const lineNumber = at + 1;
    const fields = splitLine(line, '"', ",", (k) =>
      w.push(k === "separator" ? `Missing field separator or text separator in line ${lineNumber}. Import might be incorrect.` : `Missing closing text separator in line ${lineNumber}. Import might be incorrect.`),
    );
    if (expected !== fields.length) w.push(`The line ${lineNumber} expected ${expected} fields, but found ${fields.length} fields. Attempting to import anyway.`);
    if (lineNumber !== 1) {
      let t = -1;
      if (fields.length > 0) {
        t = teacherIndex.get(fields[0]) ?? -1;
        if (t < 0) return void w.push(`Line ${lineNumber}, field 1: The line was skipped, because teacher '${fields[0]}' is unknown.`);
      }
      if (fields.length <= 1) return void w.push(`Line ${lineNumber}: The line was skipped, because it contained too little data.`);
      const h = hourIndex.get(fields[1]) ?? -1;
      if (h < 0) return void w.push(`Line ${lineNumber}, field 2: The line was skipped, because hour '${fields[1]}' is unknown.`);
      seen.add(fields[0] + "_" + fields[1]);
      for (let d = 0; d < nd; d++) {
        if (fields.length <= 2 + d) continue;
        const tmp = fields[2 + d].replace(/\s+/g, " ").trim();
        // QString::toDouble: C locale, "inf" and "nan" too (a "nan" adds nothing).
        const weight = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(tmp) ? Number(tmp) : /^[-+]?inf(inity)?$/i.test(tmp) ? (tmp.startsWith("-") ? -Infinity : Infinity) : /^[-+]?nan$/i.test(tmp) ? NaN : null;
        if (weight !== null) {
          if (weight >= 100) {
            matrix[t][d * nh + h] = 100;
            with100[t] = true;
            if (weight > 100) w.push(`In line ${lineNumber}, the field ${2 + d} contains a value larger than 100. It will be set equal to 100.`);
          } else if (weight > 0) {
            matrix[t][d * nh + h] = Number(fetNumber(weight));
            withLess[t] = true;
          } else if (weight < 0) w.push(`In line ${lineNumber}, the field ${2 + d} contains a value smaller than 0. It will be skipped.`);
        } else if (!(tmp === "" || tmp === "false")) {
          matrix[t][d * nh + h] = 100;
          with100[t] = true;
        }
      }
      if (fields.length > nh + 2) comments[t] += (comments[t] ? " " : "") + fields[nh + 2];
    } else {
      if (fields.length > 0 && fields[0] !== "Teacher Name") w.push(`In line 1, the field 1 should contain 'Teacher Name'.`);
      if (fields.length > 1 && fields[1] !== "Hour") w.push(`In line 1, the field 2 should contain 'Hour'.`);
      for (let d = 0; d < nd; d++) if (fields.length > 2 + d && fields[2 + d] !== m.days[d].name) w.push(`In line 1, the field ${2 + d} should contain '${m.days[d].name}'.`);
      if (fields.length > nd + 2 && fields[nd + 2] !== "Comments") w.push(`In line 1, the field ${2 + nd} should contain 'Comments'.`);
      // FET adds these two whenever there is any warning so far.
      if (w.length > 0) w.push("You can export a CSV file from FET to check the expected format.", "Invalid header format. Attempting to import anyway.");
    }
  });
  if (seen.size !== nh * m.teachers.length) w.push(`Expected ${nh * m.teachers.length} data lines in the CSV file, but found ${seen.size} data lines.`);
  const isTeacherSlots = (c: Constraint) => c.type === "ActivitiesPreferredTimeSlots" && c.active && !!c.values.Teacher && !c.values.Students && !c.values.Subject && !c.values.ActivityTag;
  const oldNa = m.timeConstraints.filter((c) => c.type === "TeacherNotAvailableTimes").length;
  const oldSlots = m.timeConstraints.filter(isTeacherSlots).length;
  w.push(
    `From the current FET data will be deleted ${oldNa} constraints 'teacher - not available'.`,
    `From the current FET data will be deleted ${oldSlots} constraints 'activities - preferred times', which (constraints) have only the teacher specified (while the other parameters: subject, activity tag, students set, and duration, are not specified in these constraints).`,
    `In the FET data there will be ${with100.filter(Boolean).length} new constraints 'teacher - not available', added from the CSV file.`,
    `${withLess.filter(Boolean).length} teachers will get 'activities - preferred times' constraints from the CSV file.`,
  );
  m.timeConstraints = m.timeConstraints.filter((c) => c.type !== "TeacherNotAvailableTimes" && !isTeacherSlots(c));
  let count100 = 0;
  let countLess = 0;
  m.teachers.forEach((teacher, t) => {
    if (with100[t]) {
      const slots: { day: number; hour: number }[] = [];
      for (let d = 0; d < nd; d++) for (let h = 0; h < nh; h++) if (matrix[t][d * nh + h] === 100) slots.push({ day: d, hour: h });
      m.timeConstraints.push({ type: "TeacherNotAvailableTimes", weight: 100, active: true, comments: comments[t], values: { Teacher: teacher.name, Slots: slots } });
      count100++;
    }
    if (withLess[t]) {
      // FET goes through a QSet of the weights, in no set order; here they go from the smallest.
      const weights = [...new Set(matrix[t].filter((x) => x > 0 && x < 100))].sort((a, b) => a - b);
      for (const weight of weights) {
        const slots: { day: number; hour: number }[] = [];
        for (let d = 0; d < nd; d++) for (let h = 0; h < nh; h++) if (matrix[t][d * nh + h] !== weight) slots.push({ day: d, hour: h });
        m.timeConstraints.push({
          type: "ActivitiesPreferredTimeSlots",
          weight,
          active: true,
          comments: comments[t],
          values: { Teacher: teacher.name, Students: "", Subject: "", ActivityTag: "", Duration: 1, Slots: slots },
        });
        countLess++;
      }
    }
  });
  r.notes.push(
    `There were removed ${oldNa} 'teacher - not available' constraints.`,
    `There were added ${count100} 'teacher - not available' constraints.`,
    `There were removed ${oldSlots} 'activities - preferred times' constraints, which (constraints) have only the teacher specified (while the other parameters: subject, activity tag, students set, and duration, were not specified in these constraints).`,
    `There were added ${countLess} 'activities - preferred times' constraints, which (constraints) have only the teacher specified (while the other parameters: subject, activity tag, students set, and duration, are not specified in these constraints).`,
  );
  r.added.constraints = count100 + countLess;
  r.added.removedConstraints = oldNa + oldSlots;
  return r;
}


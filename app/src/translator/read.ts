// Reads a .fet file as FET 7.14.0's Rules::read does: the same result, the same refusals, and the same messages with their
// line and column. A port of tools/schema/model.py (Reader), which writes the same bytes as FET on 16,822 files; the
// constraint readers are driven by tools/schema/reading.json. Original: src/engine/rules.cpp (Rules::read and the
// read*Constraint functions).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { longDescription, contextOf } from "./describe.js";
import type { Activity, Constraint, Entity, FetModel, Mode, NamePair, Room, Slot, StudentsSet, Teacher, ActivityTag } from "./model.js";
import { toDouble, toInt } from "./numbers.js";
import { DISPATCH, READERS, TYPES, evalLimit, type Limit, type ReaderProgram } from "./schema.js";
import { parseXml, XmlError, type XmlElement } from "./xml.js";

export const WARNING = "FET warning";
export const INFORMATION = "FET information";
const MAX_CAPACITY = 30000;
const LOCKED =
  "Explanation: starting with version 5.8.0 (January 2009), the constraint activity preferred %s has a new tag, 'permanently locked' (true or false). " +
  "It is recommended to make the tag 'permanently locked' true for the constraints you need to be not modifiable from the 'Timetable' menu and leave this tag false " +
  "for the constraints you need to be modifiable from the 'Timetable' menu (the 'permanently locked' tag can be modified by editing the constraint from the 'Data' menu). " +
  "This way, when viewing the timetable and locking/unlocking some activities, you will not unlock the constraints which need to be locked all the time.";

export interface Message {
  title: string;
  text: string;
}

export type ReadResult =
  | { ok: true; model: FetModel; messages: Message[] }
  | { ok: false; error: string; messages: Message[]; notSupported?: boolean };

/** The reader of one constraint gives up after an error. */
class Fail extends Error {}

/** Something this translator does not handle yet; the file is refused rather than read with parts dropped. */
export class NotSupported extends Error {}

/** Fills %1 to %9, as QString::arg would (only the ones given). */
function fill(text: string, args: string[]): string {
  return text.replace(/%([1-9])/g, (all, d) => (Number(d) <= args.length ? args[Number(d) - 1] : all));
}

interface RStudents extends Omit<StudentsSet, "below"> {
  below: RStudents[];
  read: Set<string>;
  fresh: string[];
}

interface RConstraint extends Constraint {
  weight: any;
  locked?: boolean;
  want?: number;
}

class Rules {
  mode: Mode;
  institution = "Default institution";
  comments = "Default comments";
  terms = 5;
  daysPerTerm = 5;
  days: NamePair[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((l, i) => ({ name: `D${i + 1}`, longName: l }));
  hours: NamePair[] = Array.from({ length: 12 }, (_, i) => ({ name: `H${i + 1}`, longName: `${String(i + 8).padStart(2, "0")}:00` }));
  realDays: NamePair[] | null = null;
  realHours: NamePair[] | null = null;
  subjects = new Map<string, Entity>();
  tags = new Map<string, ActivityTag>();
  teachers = new Map<string, Teacher>();
  buildings = new Map<string, Entity>();
  rooms = new Map<string, Room>();
  students = new Map<string, RStudents>();
  activities = new Map<number, Activity>();
  years: RStudents[] = [];
  time: RConstraint[] = [];
  space: RConstraint[] = [];
  options: { ids: number[]; active: boolean; comments: string }[] = [];
  constructor(mode: Mode) {
    this.mode = mode;
  }
}

function newConstraint(kind: string): RConstraint {
  const values: Record<string, any> = {};
  for (const f of TYPES[kind].fields) {
    const d = f.default;
    if (f.kind === "Slot") values[f.name] = { day: d, hour: d };
    else values[f.name] = d !== undefined ? d : f.optional ? "" : [];
  }
  return { type: kind, weight: kind.includes("BasicCompulsory") ? 100 : 0, active: true, comments: "", values };
}

/** When two constraints are the same, so that the second is not added (Rules::addTimeConstraint, addSpaceConstraint):
 * a key that is equal exactly when they are, or null for a type whose constraints are never the same. */
function sameKey(c: RConstraint): string | null {
  const v = c.values;
  const k = c.type;
  if (k === "BasicCompulsoryTime" || k === "BasicCompulsorySpace" || k === "BreakTimes") return k;
  if (k === "TeacherNotAvailableTimes") return k + "\u0000" + v.Teacher;
  if (k === "StudentsSetNotAvailableTimes") return k + "\u0000" + v.Students;
  // Values are built in the type's field order, so their JSON is the same when they are.
  if (k === "MinDaysBetweenActivities" || k === "MinHalfDaysBetweenActivities") return JSON.stringify([k, v, c.weight]);
  if (k === "ActivityPreferredStartingTime" || k === "ActivityPreferredDay" || k === "ActivityPreferredRoom") {
    const r: Record<string, unknown> = {};
    for (const [i, j] of Object.entries(v)) {
      if (i === "PermanentlyLocked") continue;
      r[i] = i === "RealRooms" ? [...new Set(j as string[])].sort() : j; // compared as a set
    }
    return JSON.stringify([k, r, c.weight, c.active]);
  }
  return null;
}

const BEHAVIOR = ["Unrestricted", "Exclusive", "One day exception", "Two days exception", "Three days exception", "Four days exception", "Five days exception"];
const ALL = ["Name", "Long_Name", "Code", "Comments"];
const KEY: Record<string, "name" | "longName" | "code" | "comments"> = { Name: "name", Long_Name: "longName", Code: "code", Comments: "comments" };

class Reader {
  text0: string;
  messages: Message[] = [];
  error: string | null = null;
  pos = 0;
  unknown: string[] = [];
  r!: Rules;
  mode: Mode = "Official";
  old = false;
  oldMa = false;
  kind = "";
  /** The keys of the constraints added so far (sameKey). */
  added = { time: new Set<string>(), space: new Set<string>() };

  constructor(text: string) {
    this.text0 = text.startsWith("\ufeff") ? text.slice(1) : text;
  }

  /** Line from 1 and UTF-16 units read of it. */
  where(): [number, number] {
    if (!this.lineStarts) {
      const t = this.text0;
      const starts = [0];
      for (let i = 0; i < t.length; i++) {
        const ch = t.charCodeAt(i);
        if (ch === 10 || (ch === 13 && t.charCodeAt(i + 1) !== 10)) starts.push(i + 1);
      }
      this.lineStarts = starts;
    }
    const s = this.lineStarts;
    let lo = 0;
    let hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid] <= this.pos) lo = mid;
      else hi = mid - 1;
    }
    return [lo + 1, this.pos - s[lo]];
  }
  lineStarts: number[] | null = null;

  tell(title: string, text: string) {
    this.messages.push({ title, text });
  }

  /** raiseError: nothing more is read, and a later error replaces this one. */
  fail(text: string) {
    this.error = text;
  }

  stop(text: string): never {
    this.fail(text);
    throw new Fail();
  }

  /** readNextStartElement: the child elements, until an error. */
  *children(e: XmlElement): Generator<XmlElement> {
    for (const c of e.items) {
      if (this.error) return;
      if (typeof c !== "string") {
        this.pos = c.startEnd;
        yield c;
      }
    }
    if (!this.error) this.pos = e.endEnd;
  }

  /** readElementText. */
  text(e: XmlElement): string {
    if (this.error) return "";
    let out = "";
    for (const c of e.items) {
      if (typeof c !== "string") {
        this.pos = c.startEnd;
        this.fail("Expected character data.");
        return out;
      }
      out += c;
    }
    this.pos = e.endEnd;
    return out;
  }

  skip(e: XmlElement) {
    if (!this.error) this.pos = e.endEnd;
  }

  other(e: XmlElement) {
    const [line, column] = this.where();
    this.unknown.push(`Line ${line}, column ${column}: ${e.name}`);
    this.skip(e);
  }

  // ---- the whole file

  read(): Rules | null {
    const root = parseXml(this.text0);
    if (root.name !== "fet" && root.name !== "FET") {
      this.tell(WARNING, "File is incorrect...it cannot be opened");
      return null;
    }
    this.version(root.attrs.version ?? "");
    const r = (this.r = new Rules(this.mode));
    for (const e of this.children(root)) {
      const f = TOP[e.name];
      if (f) f.call(this, e);
      else this.other(e);
    }
    if (this.error) {
      const [line, column] = this.where();
      this.tell(WARNING, `Could not read file - XML parse error at line ${line}, column ${column}:\n${this.error}`);
      return null;
    }
    if (this.unknown.length) {
      const n = this.unknown.length;
      const s =
        n > 1
          ? `There are ${n} unrecognized XML tags in your input file. They are written below. Your file will be opened, but these tags will be ignored and they probably represent mistakes in your input file:`
          : "There is an unrecognized XML tag in your input file. It is written below. Your file will be opened, but this tag will be ignored and it probably represents a mistake in your input file:";
      this.tell(INFORMATION, s + "\n\n" + this.unknown.join("\n"));
    }
    if (r.mode === "Mornings_Afternoons") {
      const n = Math.floor(r.days.length / 2);
      if (r.realDays === null || r.realDays.length !== n) r.realDays = Array.from({ length: n }, (_, i) => ({ name: r.days[2 * i].name, longName: "" }));
      if (r.realHours === null || r.realHours.length !== 2 * r.hours.length) {
        r.realHours = [...r.hours.map((h) => ({ name: h.name + " AM", longName: "" })), ...r.hours.map((h) => ({ name: h.name + " PM", longName: "" }))];
      }
    }
    return r;
  }

  version(v: string) {
    const m = /^([0-9]+)\.([0-9]+)\.([0-9]+)(.*)\n?$/.exec(v);
    this.mode = "Official";
    this.old = false;
    this.oldMa = false;
    if (!m) {
      this.tell(
        WARNING,
        "File contains a version numbering scheme which is not matched by v.v.va (3 numbers separated by points, followed by any string a, which may be empty). File will be opened, but you are advised to check the version of the .fet file (in the beginning of the file). If this is a FET bug, please report it\n\nIf you are opening a file older than FET format version 5, it will be converted to latest FET data format",
      );
      return;
    }
    const n = [toInt(m[1]), toInt(m[2]), toInt(m[3])];
    this.old = n[0] < 6;
    if (n[0] < 5) {
      this.tell(
        INFORMATION,
        "Opening older file - it will be converted to latest format, automatically assigning weight percentages to constraints and dropping parity (weekly/fortnightly) for activities. You are advised to make a backup of your old file before saving in new format.\n\nPlease note that the default weight percentage of constraints min days between activities will be 95% (mainly satisfied, not always) and 'consecutive if on the same day' will be set to true (meaning that if the activities are on the same day, they will be placed continuously, in a bigger duration activity). If you want, you can modify this percent to be 100%, manually in the fet input file or from the interface",
      );
    } else if (n[0] === 5) {
      this.kind = ["ma", "morocco", "algeria", "bp", "mathmake"].find((k) => new RegExp("^-" + k + "($|[-_0-9])").test(m[4])) ?? "";
      const half = " Some constraints will be renamed. The new style will refer to half days as 'days' and to real days as 'real days'.";
      const custom: Record<string, string> = {
        ma: "MA version for mornings-afternoons,",
        morocco: "Morocco version for mornings-afternoons,",
        algeria: "Algeria version for mornings-afternoons,",
        bp: "BP (block-planning) version,",
        mathmake: "mathmake (terms) version,",
      };
      let s = "Opening an older file - it will be converted to the latest format. FET detected that this file was generated with a ";
      if (this.kind) {
        this.oldMa = ["ma", "morocco", "algeria"].includes(this.kind);
        s += `custom FET-5-${custom[this.kind]} because the file version contains the string '-${this.kind}'.${this.oldMa ? half : ""} Please be very careful and check once more the list of your constraints.`;
        this.mode = this.oldMa ? "Mornings_Afternoons" : this.kind === "bp" ? "Block_Planning" : "Terms";
      } else {
        s += "FET-5 version. After opening, please check your constraints.";
      }
      this.tell(INFORMATION, s + " If this is not true, please report the bug.\n\nIt is advisable to keep a backup copy of your old file.");
    }
    const newer = n[0] !== 7 ? n[0] > 7 : n[1] !== 14 ? n[1] > 14 : n[2] > 0;
    if (newer) {
      this.tell(
        INFORMATION,
        `Opening a file generated with a newer version than your current FET software ... file will be opened but it is recommended to update your FET software to the latest version\n\nYour FET version: 7.14.0, file version: ${v}`,
      );
    }
  }

  readMode(e: XmlElement) {
    const t = this.text(e);
    if (t === "Official" || t === "Mornings_Afternoons" || t === "Block_Planning" || t === "Terms") this.r.mode = t;
    else this.fail("Incorrect mode - it has to be Official, Mornings_Afternoons, Block_Planning, or Terms.");
  }

  small(e: XmlElement, name: string): number {
    const n = toInt(this.text(e));
    if (n <= 0) this.fail(name + " is incorrect");
    else if (n > 1000) this.fail(name + " is too large. Maximum allowed is 1000.");
    return n;
  }

  /** Days_List, Real_Days_List, Hours_List and Real_Hours_List: (name, long name) pairs. */
  names(e: XmlElement, numberTag: string, item: string, least: number, most: number, largeName: string | null, bare: boolean, longLimitByNames: boolean, hours = false): NamePair[] {
    const short: string[] = [];
    let long: string[] = [];
    let count: number | null = null;
    let tag = numberTag;
    const add = (x: XmlElement, to: string[], limitOf: string[]) => {
      if (limitOf.length >= most) {
        this.fail(`Too many ${x.name} items. Maximum allowed is ${most}.`);
        this.skip(x);
      } else {
        to.push(this.text(x));
      }
    };
    for (const x of this.children(e)) {
      if (x.name === "Number" || x.name === numberTag) {
        tag = x.name;
        count = toInt(this.text(x));
        if (count < least) this.fail(tag + " is incorrect");
        else if (count > most) this.fail(`${largeName ?? tag} is too large. Maximum allowed is ${most}.`);
      } else if (x.name === "Name" && bare) {
        add(x, short, short);
      } else if (x.name === item) {
        for (const y of this.children(x)) {
          if (y.name === "Name") add(y, short, short);
          else if (y.name === "Long_Name") add(y, long, longLimitByNames ? short : long);
          else this.other(y);
        }
      } else {
        this.other(x);
      }
    }
    if (this.error) return [];
    const differ = (what: string) => `${e.name}: ${tag} and the number of ${what} read do not correspond`;
    if (count === null) {
      this.fail(tag + " not found");
    } else if (hours && tag === "Number") {
      if (short.length !== count && short.length !== count + 1) this.fail(differ("Name"));
      long = [...long, ...Array(Math.max(count, 0)).fill("")];
    } else if (short.length !== count) {
      this.fail(differ("Name"));
    } else if (long.length && long.length !== count) {
      this.fail(differ("Long_Name"));
    }
    if (this.error) return [];
    return Array.from({ length: count! }, (_, i) => ({ name: short[i], longName: long.length ? long[i] : "" }));
  }

  /** A list of entities with unique names: text fields, and a function for the rest. */
  entities<T extends Entity>(
    e: XmlElement,
    item: string,
    what: string,
    into: Map<string, T>,
    fields: string[],
    extra?: (y: XmlElement, d: any) => boolean,
    start?: () => object,
    end?: (d: any) => boolean,
  ) {
    let added = 0;
    for (const x of this.children(e)) {
      if (x.name !== item) {
        this.other(x);
        continue;
      }
      const d: any = { name: "", longName: "", code: "", comments: "", ...(start ? start() : {}) };
      for (const y of this.children(x)) {
        if (fields.includes(y.name)) d[KEY[y.name]] = this.text(y);
        else if (!(extra && extra(y, d))) this.other(y);
      }
      if (end && end(d)) continue;
      if (into.has(d.name)) {
        this.tell(WARNING, `Duplicate ${what} ${d.name} found - ignoring`);
      } else {
        into.set(d.name, d);
        added++;
      }
    }
    if (added !== into.size) this.fail(e.name + " is incorrect");
  }

  readActivityTags(e: XmlElement) {
    const extra = (y: XmlElement, d: any) => {
      if (y.name === "Printable") {
        d.printable = this.text(y) === "true";
        return true;
      }
      return false;
    };
    this.entities(e, "Activity_Tag", "activity tag", this.r.tags, ALL, extra, () => ({ printable: true }));
  }

  readTeachers(e: XmlElement) {
    const extra = (y: XmlElement, d: any) => {
      if (y.name === "Mornings_Afternoons_Behavior") {
        const t = this.text(y);
        if (BEHAVIOR.includes(t)) d.behavior = t;
      } else if (y.name === "Target_Number_of_Hours") {
        d.target = toInt(this.text(y));
      } else if (y.name === "Qualified_Subjects") {
        for (const z of this.children(y)) {
          if (z.name !== "Qualified_Subject") {
            this.other(z);
            continue;
          }
          const t = this.text(z);
          if (d.qualified.includes(t)) this.fail(`The teacher ${d.name} has duplicate qualified subject ${t}.`);
          else if (!this.r.subjects.has(t)) {
            this.fail(
              `The teacher ${d.name} has attached an nonexistent qualified subject ${t}. Please note that starting with FET version 5.30.0 the list of subjects (tag <Subjects_List> in the .fet XML file) must appear before the list of teachers (tag <Teachers_List> in the .fet XML file)`,
            );
          } else d.qualified.push(t);
        }
      } else return false;
      return true;
    };
    const start = () => ({ behavior: ({ morocco: "Exclusive", algeria: "Unrestricted" } as Record<string, string>)[this.kind] ?? "", target: 0, qualified: [] });
    this.entities(e, "Teacher", "teacher", this.r.teachers, ALL, extra, start);
  }

  exceptions(e: XmlElement, value: string) {
    for (const x of this.children(e)) {
      if (x.name !== "Teacher") {
        this.other(x);
        continue;
      }
      const first = x.items[0];
      let name: string;
      if (typeof first === "string") {
        name = first;
        this.skip(x);
      } else {
        name = "";
        for (const y of this.children(x)) {
          if (y.name === "Name") name = this.text(y);
          else this.other(y);
        }
      }
      const t = this.r.teachers.get(name);
      if (!t) throw new NotSupported(`an exception list names a teacher (${name}) who is not in the list of teachers`);
      t.behavior = value;
    }
  }

  readExceptionsOneDay(e: XmlElement) {
    this.r.mode = "Mornings_Afternoons";
    for (const t of this.r.teachers.values()) if (t.behavior === "" || t.behavior === "Unrestricted") t.behavior = "Exclusive";
    if (this.kind !== "morocco") {
      this.tell(
        INFORMATION,
        "You are opening an old Morocco file. All the teachers will have mornings-afternoons behavior 'Exclusive mornings/afternoons' by default, and the exceptions will be recognized correctly. If this is a mistake and your file is not an old Morocco file, please report the bug. (The program detected this because your file contains the section 'Exception_Teachers_One_Day_List'.)\n\nPlease note that if you save now your file, you won't be able to open it correctly again later using the old version of FET Morocco.",
      );
    }
    this.exceptions(e, "One day exception");
  }

  // ---- students

  /** Reads a year, group or subgroup. It joins the set above it, or the list of years, when its name is read; a group or
   * subgroup with a name that was read before isn't read further, and the earlier one joins instead. */
  studentsSet(x: XmlElement, level: 0 | 1 | 2, above: RStudents[]) {
    const kinds = ["year", "group", "subgroup"];
    const s: RStudents = { level, name: "", longName: "", code: "", comments: "", number: 0, below: [], categories: [], permanent: false, separator: " ", read: new Set(), fresh: [] };
    let names = 0;
    let readc = -1;
    let metc = 0;
    if (level === 0) this.r.years.push(s);
    for (const y of this.children(x)) {
      if (y.name === "Name") {
        names++;
        if (names >= 2) this.fail(`The field 'Name' occurs more than once in the students ${kinds[level]}'s description.`);
        const t = this.text(y);
        const old = this.r.students.get(t);
        const top = above[above.length - 1];
        if (old && (level === 0 || old.level !== level)) {
          this.fail(`Trying to add ${kinds[level]} ${t}, which is already added as another ${kinds[old.level]}.`);
        } else if (old && top.read.has(t)) {
          const place = "year " + above[0].name + (level === 2 ? ", group " + above[1].name : "");
          this.fail(`Trying to add ${kinds[level]} ${t} in ${place} but it is already added.`);
        }
        if (level) {
          top.read.add(t);
          if (old) {
            for (const n of s.fresh) this.r.students.delete(n); // its subgroups that came before its name
            top.below.push(old);
            this.skip(x);
            return;
          }
          top.below.push(s);
          top.fresh.push(t);
        }
        s.name = t;
        if (!this.r.students.has(t)) this.r.students.set(t, s);
      } else if (y.name === "Long_Name") s.longName = this.text(y);
      else if (y.name === "Code") s.code = this.text(y);
      else if (y.name === "Comments") s.comments = this.text(y);
      else if (y.name === "Number_of_Students") {
        s.number = toInt(this.text(y));
        if (s.number < 0) this.fail("Number_of_Students is incorrect");
      } else if (level < 2 && y.name === ["Group", "Subgroup"][level]) {
        this.studentsSet(y, (level + 1) as 1 | 2, [...above, s]);
      } else if (level === 0 && y.name === "Number_of_Categories") {
        readc = toInt(this.text(y));
      } else if (level === 0 && y.name === "Category") {
        metc++;
        let want = -1;
        const got: string[] = [];
        for (const z of this.children(y)) {
          if (z.name === "Number_of_Divisions") want = toInt(this.text(z));
          else if (z.name === "Division") got.push(this.text(z));
          else this.other(z);
        }
        if (want === -1) {
          if (got.length) this.fail("Divisions were specified, but their number was not specified.");
        } else if (want !== got.length) {
          this.fail("The specified number of divisions is not equal to the met number of divisions.");
        } else s.categories.push(got);
      } else if (level === 0 && y.name === "Separator") s.separator = this.text(y);
      else if (level === 0 && y.name === "First_Category_Is_Permanent") s.permanent = this.text(y) === "true";
      else this.other(y);
    }
    if (level === 0) {
      if (readc === -1) {
        if (metc) this.fail("The specified number of categories was not found, but there were found specified the categories.");
      } else if (readc !== metc) {
        this.fail("The specified number of categories is not equal to the met number of categories.");
      }
    }
  }

  readStudents(e: XmlElement) {
    for (const x of this.children(e)) {
      if (x.name === "Year") this.studentsSet(x, 0, []);
      else this.other(x);
    }
  }

  // ---- activities, rooms, options

  readActivities(e: XmlElement) {
    for (const x of this.children(e)) {
      if (x.name === "Activity") this.activity(x);
      else this.other(x);
    }
  }

  activity(x: XmlElement) {
    const r = this.r;
    const a = { teachers: [] as string[], tags: [] as string[], students: [] as string[], subject: null as string | null, duration: -1, totalDuration: -1, id: -1, groupId: -1, number: null as number | null, active: true, comments: "" };
    const bad: string[] = [];
    const met: Record<string, string[]> = { Teacher: [], Activity_Tag: [], Students: [] };
    for (const y of this.children(x)) {
      const n = y.name === "Subject_Tag" ? "Activity_Tag" : y.name;
      if (n === "Weekly" || n === "Biweekly" || n === "Fortnightly") this.skip(y);
      else if (n === "Active") {
        const t = this.text(y);
        a.active = t === "yes" || t === "true" || t === "1";
        if (!a.active && !(t === "no" || t === "false" || t === "0")) {
          this.tell(WARNING, "Found activity active tag which is not 'true', 'false', 'yes', 'no', '1' or '0'. The activity will be considered not active");
        }
      } else if (n === "Comments") a.comments = this.text(y);
      else if (n in met || n === "Subject") {
        const t = this.text(y);
        const table: Record<string, [Map<string, unknown>, string, string]> = {
          Teacher: [r.teachers, "Teacher", "teachers"],
          Subject: [r.subjects, "Subject", "subjects"],
          Activity_Tag: [r.tags, "Activity tag", "activity tags"],
          Students: [r.students, "Students set", "students sets"],
        };
        const [known, what, where] = table[n];
        if (n === "Subject") a.subject = t;
        else {
          met[n].push(t);
          if (n !== "Activity_Tag" || t) (n === "Teacher" ? a.teachers : n === "Students" ? a.students : a.tags).push(t);
        }
        if (!known.has(t) && !(n === "Activity_Tag" && !t)) {
          const [line, column] = this.where();
          bad.push(`Line ${line}, column ${column}: ${what} ${t} was not found in the ${where} list.`);
        }
      } else if (n === "Duration") a.duration = toInt(this.text(y));
      else if (n === "Total_Duration") a.totalDuration = toInt(this.text(y));
      else if (n === "Id") a.id = toInt(this.text(y));
      else if (n === "Activity_Group_Id") a.groupId = toInt(this.text(y));
      else if (n === "Number_of_Students" || n === "Number_Of_Students") a.number = toInt(this.text(y));
      else this.other(y);
    }
    const twice: Record<string, number> = {};
    for (const [k, v] of Object.entries(met)) twice[k] = v.length - new Set(v).size;
    const many = ["Teacher", "Students", "Activity_Tag"].find((k) => twice[k]);
    const plural: Record<string, string> = { Teacher: "teachers", Students: "students sets", Activity_Tag: "activity tags" };
    if (a.id < 0) this.fail("Id is incorrect");
    else if (r.activities.has(a.id)) this.fail("Id is incorrect (already existing)");
    else if (a.groupId < 0) this.fail("Activity_Group_Id is incorrect");
    else if (a.duration <= 0) this.fail("Duration is incorrect");
    else if (a.subject === null) this.fail("Field Subject not met");
    else if (many) this.fail(`Activity with Id=${a.id} contains ${twice[many]} duplicate ${plural[many]} - please correct that`);
    else if (a.number !== null && a.number < 0) this.fail("Number_of_Students is incorrect");
    else if (bad.length) this.fail(`The activity with id=${a.id} contains incorrect data.\n\nAdditional details:\n` + bad.join("\n"));
    else {
      if (a.totalDuration < 0) a.totalDuration = a.duration;
      r.activities.set(a.id, a as Activity);
    }
  }

  readRooms(e: XmlElement) {
    const extra = (y: XmlElement, d: any) => {
      if (y.name === "Type" || y.name === "Equipment") this.skip(y);
      else if (y.name === "Capacity") d.capacity = toInt(this.text(y));
      else if (y.name === "Virtual") d.virtual = this.text(y) === "true" || d.virtual;
      else if (y.name === "Building") d.building = this.text(y);
      else if (y.name === "Number_of_Sets_of_Real_Rooms") d.want = toInt(this.text(y));
      else if (y.name === "Set_of_Real_Rooms") {
        d.met++;
        let want = -1;
        const got: string[] = [];
        for (const z of this.children(y)) {
          if (z.name === "Number_of_Real_Rooms") want = toInt(this.text(z));
          else if (z.name === "Real_Room") got.push(this.text(z));
          else this.other(z);
        }
        if (want === -1) {
          this.fail(`The specified number of real rooms was not found in the input file for the virtual room ${d.name}, for the set of real rooms number ${d.met}`);
          d.bad = true;
        } else if (want !== got.length) {
          this.fail("The specified number of real rooms is not equal to the met number of real rooms for the virtual room " + d.name);
          d.bad = true;
        } else d.sets.push(got);
      } else return false;
      return true;
    };
    const end = (d: any) => {
      if (!d.bad && d.virtual && d.want !== d.met) {
        d.bad = true;
        if (d.want === -1) this.fail("The specified number of sets of real rooms was not found in the input file for the virtual room " + d.name);
        else this.fail("The specified number of sets of real rooms is not equal to the met number of sets of real rooms for the virtual room " + d.name);
      }
      const refused = d.bad;
      delete d.want;
      delete d.met;
      delete d.bad;
      return refused;
    };
    const start = () => ({ building: "", capacity: MAX_CAPACITY, virtual: false, sets: [], want: -1, met: 0, bad: false });
    this.entities(e, "Room", "room", this.r.rooms, ALL, extra, start, end);
  }

  readOptions(e: XmlElement) {
    const what = "in the 'Group activities in initial order' item";
    for (const x of this.children(e)) {
      if (x.name !== "GroupActivitiesInInitialOrder") {
        this.other(x);
        continue;
      }
      let count = -1;
      const ids: number[] = [];
      let ok = true;
      let active = true;
      let comments = "";
      for (const y of this.children(x)) {
        if (y.name === "Number_of_Activities") count = toInt(this.text(y));
        else if (y.name === "Activity_Id") {
          const t = this.text(y);
          if (!this.knownId(t)) {
            this.fail(`Activity with id ${t} does not exist`);
            ok = false;
          }
          ids.push(toInt(t));
        } else if (y.name === "Active") active = this.text(y) !== "false" && active;
        else if (y.name === "Comments") comments = this.text(y);
        else this.other(y);
      }
      if (!ok) this.fail("There was at least an activity with an inexistent id");
      else if (count !== ids.length) this.fail("Number_of_Activities does not coincide with the number of Activity_Id which were read");
      else if (!ids.length) this.fail("Empty list of activity id-s " + what);
      else if (ids.length === 1) this.fail("Only one activity id " + what);
      else if (new Set(ids).size < ids.length) this.fail("Incorrect list of activity id-s " + what + " - it contains duplicates");
      else this.r.options.push({ ids, active, comments });
    }
  }

  // ---- constraints

  knownId(t: string): boolean {
    return toInt(t) > 0 && this.r.activities.has(toInt(t));
  }

  known(of: string, name: unknown): boolean {
    const r = this.r;
    const table: Record<string, Map<string, unknown>> = { Teacher: r.teachers, StudentsSet: r.students, Subject: r.subjects, ActivityTag: r.tags, Room: r.rooms, Building: r.buildings };
    return typeof name === "string" && name !== "" && table[of].has(name);
  }

  limit(v: Limit): number | null {
    const r = this.r;
    return evalLimit(v, { days: r.days.length, hours: r.hours.length, terms: r.terms, days_per_term: r.daysPerTerm, ma: r.mode === "Mornings_Afternoons" });
  }

  index(e: XmlElement, names: NamePair[], word: string): number {
    const t = this.text(e);
    const i = names.findIndex((n) => n.name === t);
    if (i >= 0) return i;
    this.stop(`${word} ${t} is nonexistent`);
  }

  constraints(e: XmlElement, part: "time" | "space", into: RConstraint[]) {
    for (const x of this.children(e)) {
      let row = null;
      for (const q of DISPATCH[part].get(x.name) ?? []) {
        if (q.when === "always" || q.when === "deprecated" || q.when === (this.oldMa ? "old" : "new")) {
          row = q;
          break;
        }
      }
      if (row === null) {
        this.other(x);
        continue;
      }
      if (row.message) this.tell(row.when === "deprecated" ? WARNING : INFORMATION, row.message);
      if (row.when === "deprecated") {
        this.skip(x);
        continue;
      }
      let c: RConstraint | null;
      try {
        const p = READERS[row.reader];
        c = p.special ? this.special(row.reader, x) : this.program(x, p);
      } catch (err) {
        if (err instanceof Fail) continue;
        throw err;
      }
      if (c === null) continue;
      const key = sameKey(c);
      if (key !== null && this.added[part].has(key)) {
        this.tell(INFORMATION, `Constraint\n${longDescription(this.describeContext(), c as Constraint)}\nnot added - must be a duplicate`);
      } else {
        into.push(c);
        if (key !== null) this.added[part].add(key);
      }
    }
  }

  describeContext() {
    return contextOf({ days: this.r.days, hours: this.r.hours, activities: [...this.r.activities.values()] });
  }

  weight(c: RConstraint) {
    const w = c.weight;
    if (w === null || w < 0) {
      const [l, col] = this.where();
      this.tell(WARNING, `XML error in line ${l}, column ${col}: The value of type 'double' (real number) is too small, invalid, or missing - it will be made 0.`);
      c.weight = 0;
    } else if (w > 100) {
      const [l, col] = this.where();
      this.tell(WARNING, `XML error in line ${l}, column ${col}: The value of type 'double' (real number) is too large, invalid, or missing - it will be made 100.`);
      c.weight = 100;
    }
  }

  /** Days and hours of one slot element, in the order read. */
  slot(e: XmlElement, days = ["Day"], hours = ["Hour"], bad = "Hour"): [number[], number[]] {
    const d: number[] = [];
    const h: number[] = [];
    for (const y of this.children(e)) {
      if (days.includes(y.name)) d.push(this.index(y, this.r.days, "Day"));
      else if (hours.includes(y.name)) h.push(this.index(y, this.r.hours, bad));
      else this.other(y);
    }
    return [d, h];
  }

  id(t: string): number {
    if (!this.knownId(t)) this.stop(`Activity with id ${t} does not exist`);
    return toInt(t);
  }

  range(x: number, lo: number, hi: number): number {
    const [l, col] = this.where();
    const s = `XML error in line ${l}, column ${col}: The value of type 'int' (integer number) is `;
    const bad = lo > hi;
    hi = Math.max(lo, hi);
    if (x < lo || x > hi) {
      const y = x < lo ? lo : hi;
      this.tell(WARNING, s + `too ${x < lo ? "small" : "large"}, invalid, or missing - it will be made ${y}.`);
      return y;
    }
    if (bad) this.tell(WARNING, s + "invalid.");
    return x;
  }

  program(e: XmlElement, p: ReaderProgram): RConstraint | null {
    const r = this.r;
    const c = newConstraint(p.creates);
    const v = c.values as Record<string, any>;
    for (const [k, s] of Object.entries(p.start)) {
      if (Array.isArray(s)) v[k] = [...s];
      else if (TYPES[p.creates].fields.find((f) => f.name === k)?.kind === "Slot") {
        const x = this.limit(s as Limit);
        v[k] = { day: x, hour: x };
      } else v[k] = this.limit(s as Limit);
    }
    const counters = [...p.counters];
    const half: Record<string, boolean> = {};
    const met = new Set<string>();
    const tags = new Set<string>();
    const ops = new Map<string, (typeof p.elements)[number]>();
    for (const o of p.elements) for (const t of o.tags) ops.set(t, o);
    for (const x of this.children(e)) {
      const o = ops.get(x.name);
      if (!o) {
        this.other(x);
        continue;
      }
      met.add(x.name);
      const op = o.op;
      const f = o.field as string;
      if (op === "fixed_weight") {
        this.skip(x);
        c.weight = Number(o.weight);
        continue;
      }
      if (op === "slots" || op === "slots_last") {
        const [d, h] = op === "slots" ? this.slot(x, o.day, o.hour, o.bad_hour) : this.slot(x);
        if (!d.length || !h.length || (op === "slots" && (d.length > 1 || h.length > 1))) this.stop(x.name + " is incorrect");
        v[f].push({ day: d[d.length - 1], hour: h[h.length - 1] });
        continue;
      }
      if (op === "slot") {
        const [d, h] = this.slot(x);
        v[f] = { day: d.length ? d[d.length - 1] : v[f].day, hour: h.length ? h[h.length - 1] : v[f].hour };
        continue;
      }
      if (op === "activity_id_set") {
        for (const y of this.children(x)) {
          if (y.name === "Number_of_Activities") counters[o.counter] = toInt(this.text(y));
          else if (y.name === "Activity_Id") v[f].push(this.id(this.text(y)));
          else this.other(y);
        }
        if (counters[o.counter] === -1) this.stop("Field Number_of_Activities not met");
        if (counters[o.counter] !== v[f].length) this.stop("The value in field Number_of_Activities is not equal to the number of Activity_Id fields which were read");
        if (!v[f].length) this.stop(o.empty_message);
        if (new Set(v[f]).size < v[f].length) this.stop(o.repeated_message);
        continue;
      }
      if (op === "slot_sets") {
        const days: number[] = [];
        const hours: number[] = [];
        for (const y of this.children(x)) {
          if (y.name === "Number_of_Selected_Time_Slots") counters[o.counter] = toInt(this.text(y));
          else if (y.name === "Selected_Time_Slot") {
            const [d, h] = this.slot(y);
            days.push(...d);
            hours.push(...h);
          } else this.other(y);
        }
        if (days.length !== hours.length) this.stop("The number of Day which were read is not equal to the number of Hour which were read");
        if (counters[o.counter] !== days.length) this.stop("Number_of_Selected_Time_Slots does not coincide with the number of Selected_Time_Slot which were read");
        v[f].push(days.map((d, i) => ({ day: d, hour: hours[i] })));
        continue;
      }
      const t = this.text(x);
      const n = toInt(t);
      const wrong = x.name + " is incorrect";
      switch (op) {
        case "weight":
          c.weight = toDouble(t);
          break;
        case "compulsory":
          c.weight = t === "yes" ? Number(o.yes_weight) : 0;
          if (f) v[f] = t === "yes";
          break;
        case "active":
          c.active = c.active && t !== "false";
          break;
        case "comments":
          c.comments = t;
          break;
        case "int":
          v[f] = n;
          break;
        case "int_plus_one":
          v[f] = n + 1;
          break;
        case "count":
          counters[o.counter] = n;
          break;
        case "int_range": {
          v[f] = n;
          const hi = o.max !== null ? this.limit(o.max) : null;
          if (n < o.min || (hi !== null && n > hi)) {
            this.fail(wrong);
            if (!o.go_on) throw new Fail();
          }
          break;
        }
        case "min_activities":
          v[f] = n;
          if (n < o.min || n > o.max) this.stop(`The minimum number of activities must be greater than or equal to 1 and less than or equal to ${o.max}.`);
          break;
        case "int_inform":
          v[f] = n;
          if (n > this.limit(o.max)!) this.tell(INFORMATION, fill(o.message, o.name_field ? [v[o.name_field], t] : [t]));
          break;
        case "int_not_zero":
          v[f] = n;
          if (n === 0) {
            this.tell(INFORMATION, o.message);
            v[f] = 1;
          }
          break;
        case "duration":
          v[f] = t ? n : -1;
          break;
        case "activity_id":
          v[f] = this.id(t);
          if ("once_message" in o && r.time.some((q) => q.type === c.type && q.values[f] === v[f])) this.stop(fill(o.once_message, [String(v[f])]));
          break;
        case "activity_ids":
          v[f].push(this.id(t));
          break;
        case "tag_count":
          counters[o.counter] = n;
          if (n < 2) this.stop(o.message);
          break;
        case "tags":
          if (o.known && !this.known("ActivityTag", t)) this.stop(`Activity tag ${t} does not exist`);
          if (tags.has(t)) this.stop(fill(o.message, [t]));
          tags.add(t);
          v[f].push(t);
          break;
        case "room_count":
          counters[o.counter] = n;
          if (n <= 0) this.stop(wrong + " (should be greater than or equal to 1)");
          break;
        case "rooms":
          if (!this.known("Room", t)) this.stop(`Room ${t} does not exist`);
          v[f].push(t);
          break;
        case "false_only":
          v[f] = v[f] && t !== "false";
          break;
        case "true_only":
          v[f] = v[f] || t === "true";
          break;
        case "true_false":
          v[f] = t === "true";
          break;
        case "yes_no":
          v[f] = t === "yes" || t === "true" || t === "1";
          if (!v[f] && !(t === "no" || t === "false" || t === "0")) this.tell(WARNING, fill(o.message, [x.name]));
          break;
        case "empty_days_old":
          v[f] = t === "true" ? 0 : r.days.length;
          break;
        case "interval_start":
        case "interval_end":
        case "day": {
          const names = op === "day" ? r.days : r.hours;
          let i: number | null = names.findIndex((q) => q.name === t);
          if (i < 0) i = null;
          if (op === "interval_end" && t === "") i = r.hours.length;
          if (i === null) {
            this.stop(op === "day" ? `Day ${t} is nonexistent` : `Hour ${t} is nonexistent` + (op === "interval_end" ? " (it is also not void, to specify end of the day)" : ""));
          }
          v[f] = i;
          break;
        }
        case "start_day":
        case "end_day":
          if (t !== "Morning" && t !== "Afternoon") this.stop(`'Interval_${op === "start_day" ? "Start" : "End"}_Day' ${t} is neither 'Morning' nor 'Afternoon'`);
          half["add_" + op] = t === "Afternoon";
          break;
        case "name":
          if (!(this.known(o.of, t) || (o.optional && t === ""))) {
            const word = ({ StudentsSet: "Students set", ActivityTag: "Activity tag" } as Record<string, string>)[o.of] ?? o.of;
            this.stop(`${word} ${t} does not exist`);
          }
          v[f] = t;
          break;
        default:
          throw new NotSupported("constraint reader operation " + op);
      }
    }
    for (const k of p.checks) {
      const q = k.check;
      const f = k.field as string;
      if (q === "weight") this.weight(c);
      else if (q === "range") v[f] = this.range(v[f], this.limit(k.min)!, this.limit(k.max)!);
      else if (q === "activity_id") {
        if (!this.knownId(String(v[f]))) this.stop(`Activity with id ${v[f]} does not exist`);
      } else if ((q === "different_ids" && new Set((k.fields as string[]).map((i) => v[i])).size < k.fields.length) || (q === "no_repeated_ids" && new Set(v[f]).size < v[f].length)) {
        this.stop("Incorrect list of activity id-s in the constraint - it contains duplicates");
      } else if (q === "count" && counters[k.counter] !== v[f].length) {
        this.stop(`${k.count_tag} does not coincide with the number of ${k.tag} which were read`);
      } else if (q === "some_ids" && !v[f].length) this.stop("Empty list of activity id-s in the constraint");
      else if (q === "more_than_one_id" && v[f].length === 1) this.stop("Only one activity id in the constraint");
      else if (q === "found" && ("part" in k ? v[f][k.part as "day" | "hour"] : v[f]) < 0) this.stop(k.label + " not found");
      else if (q === "required" && !met.has(k.tag)) this.stop(k.tag + " not found");
      else if (q === "some_rooms" && counters[k.counter] <= 0) this.stop(k.message);
      else if (q === "add_start_day" || q === "add_end_day") {
        if (!(q in half)) this.stop(`Tag 'Interval_${q === "add_start_day" ? "Start" : "End"}_Day' not met`);
        v[f] += (half[q] ? 1 : 0) * r.hours.length;
      } else if (q === "name" && !this.known(k.of, v[f])) this.stop(k.label + " name is missing or is not valid in the constraint");
    }
    if (this.error) return null;
    return c;
  }

  // ---- the special readers

  special(reader: string, e: XmlElement): RConstraint | null {
    switch (reader) {
      case "TeacherNotAvailable":
        return this.notAvailable(e, "TeacherNotAvailableTimes", "Teacher", ["Teacher_Name", "Teacher"], "Teacher", true);
      case "StudentsSetNotAvailable":
        return this.notAvailable(e, "StudentsSetNotAvailableTimes", "Students", ["Students"], "StudentsSet", true);
      case "Break":
        return this.notAvailable(e, "BreakTimes", null, [], null, true);
      case "RoomNotAvailable":
        return this.notAvailable(e, "RoomNotAvailableTimes", "Room", ["Room_Name", "Room"], "Room", false);
      case "ActivityPreferredTime":
      case "ActivityPreferredStartingTime":
        return this.preferredTime(e);
      case "ActivityPreferredRoom":
        return this.preferredRoom(e);
    }
    throw new NotSupported("constraint reader " + reader);
  }

  /** The four old constraints with one interval of one day, joined into a constraint with slots. */
  notAvailable(e: XmlElement, kind: string, field: string | null, tags: string[], of: string | null, checkWeight: boolean): RConstraint | null {
    const r = this.r;
    let name = "";
    let w: number | null = 100;
    let active = true;
    let comments = "";
    let d = -1;
    let h1 = -1;
    let h2 = -1;
    const what = of === "StudentsSet" ? "Students set" : of;
    const textual = ["Weight_Percentage", "Active", "Comments", "Day", "Start_Hour", "End_Hour", ...tags];
    for (const x of this.children(e)) {
      const t = textual.includes(x.name) ? this.text(x) : null;
      let hour = r.hours.findIndex((q) => q.name === t);
      if (hour < 0) hour = r.hours.length;
      if (x.name === "Weight_Percentage") {
        w = toDouble(t!);
        if (checkWeight && (w !== null ? w : t!.trim().startsWith("-") ? -1 : 1) < 0) this.stop("Weight percentage incorrect");
      } else if (x.name === "Active") active = active && t !== "false";
      else if (x.name === "Comments") comments = t!;
      else if (x.name === "Day") {
        d = r.days.findIndex((q) => q.name === t);
        if (d < 0) this.stop(`Day ${t} is nonexistent`);
      } else if (x.name === "Start_Hour") {
        h1 = hour;
        if (h1 === r.hours.length) this.stop(`Hour ${t} is the last hour - impossible`);
      } else if (x.name === "End_Hour") {
        h2 = hour; // an unknown hour is the end of the day
        if (h2 === 0) this.stop(`Hour ${t} is the first hour - impossible`);
      } else if (tags.includes(x.name)) {
        if (!this.known(of!, t)) this.stop(`${what} ${t} does not exist`);
        name = t!;
      } else this.other(x);
    }
    for (const [value, tag] of [[d, "Day"], [h1, "Start_Hour"], [h2, "End_Hour"]] as const) if (value < 0) this.stop("Field missing: " + tag);
    if (of && !this.known(of, name)) this.stop(what + " name is missing or is not valid in the constraint");
    const c = newConstraint(kind);
    c.weight = w;
    c.active = active;
    c.comments = comments;
    this.weight(c);
    const slots: Slot[] = [];
    for (let h = h1; h < h2; h++) slots.push({ day: d, hour: h });
    const old = [...r.time, ...r.space].filter((o) => o.type === kind && (!of || o.values[field!] === name));
    for (const o of old) {
      const have = o.values.Slots as Slot[];
      const add = slots.filter((s) => !have.some((q) => q.day === s.day && q.hour === s.hour));
      have.push(...add);
    }
    if (old.length) return null;
    c.values.Slots = slots;
    if (of) c.values[field!] = name;
    return c;
  }

  /** What the readers of one preferred starting time and one preferred room have in common. */
  preferred(e: XmlElement, kind: string, what: string, others: string[]): RConstraint {
    const c = newConstraint(kind);
    let locked = false;
    for (const k of ["Day", "Hour"]) if (k in c.values) c.values[k] = -1;
    const v = c.values as Record<string, any>;
    for (const x of this.children(e)) {
      if (x.name === "Weight") {
        this.skip(x);
        c.weight = 100;
        continue;
      }
      if (!["Weight_Percentage", "Active", "Comments", "Compulsory", "Permanently_Locked", "Activity_Id", ...others].includes(x.name)) {
        this.other(x);
        continue;
      }
      const t = this.text(x);
      if (x.name === "Weight_Percentage") c.weight = toDouble(t);
      else if (x.name === "Active") c.active = c.active && t !== "false";
      else if (x.name === "Comments") c.comments = t;
      else if (x.name === "Compulsory") c.weight = t === "yes" ? 100 : 0;
      else if (x.name === "Permanently_Locked") {
        v.PermanentlyLocked = t === "true" || t === "1" || t === "yes";
        if (!v.PermanentlyLocked && !(t === "no" || t === "false" || t === "0")) {
          this.tell(WARNING, `Found constraint activity preferred ${what} with tag permanently locked which is not 'true', 'false', 'yes', 'no', '1' or '0'. The tag will be considered false`);
        }
        locked = true;
      } else if (x.name === "Activity_Id") v.ActivityId = this.id(t);
      else this.part(c, x.name, t);
    }
    c.locked = locked;
    return c;
  }

  tellUnlocked(what: string) {
    this.tell(
      INFORMATION,
      `Found constraint activity preferred ${what}, with unspecified tag 'permanently locked' - this tag will be set to 'false' by default. You can always modify it by editing the constraint in the 'Data' menu\n\n` +
        LOCKED.replace(/%s/g, what),
    );
  }

  part(c: RConstraint, tag: string, t: string) {
    const r = this.r;
    const v = c.values as Record<string, any>;
    if (tag === "Preferred_Day" || tag === "Day" || tag === "Preferred_Hour" || tag === "Hour") {
      const isDay = tag.endsWith("Day");
      const names = isDay ? r.days : r.hours;
      const word = isDay ? "Day" : "Hour";
      const i = names.findIndex((q) => q.name === t);
      if (i < 0) this.stop(`${word} ${t} is nonexistent`);
      v[word] = i;
    } else if (tag === "Room") {
      if (!this.known("Room", t)) this.stop(`Room ${t} does not exist`);
      v.Room = t;
    } else if (tag === "Number_of_Real_Rooms") {
      c.want = toInt(t);
      if (c.want <= 0) this.stop("Number_of_Real_Rooms is incorrect (should be greater than or equal to 1)");
    } else {
      if (!this.known("Room", t) || r.rooms.get(t)!.virtual) this.stop(`Real room ${t} does not exist`);
      v.RealRooms.push(t);
    }
  }

  preferredTime(e: XmlElement): RConstraint | null {
    const c = this.preferred(e, "ActivityPreferredStartingTime", "starting time", ["Preferred_Day", "Day", "Preferred_Hour", "Hour"]);
    const v = c.values as Record<string, any>;
    if (v.Day >= 0 && v.Hour >= 0) {
      if (!c.locked) this.tellUnlocked("starting time");
    } else {
      this.tell(
        INFORMATION,
        "Found constraint activity preferred starting time, with unspecified day or hour. This constraint will be transformed into constraint activity preferred starting times (a set of times, not only one). This change is done in FET versions 5.8.1 and higher.",
      );
      const g = newConstraint("ActivityPreferredStartingTimes"); // active and comments are lost, and the weight isn't checked
      g.weight = c.weight !== null ? c.weight : Infinity;
      g.values.ActivityId = v.ActivityId;
      g.values.Slots =
        v.Day === -1 ? this.r.days.map((_, i) => ({ day: i, hour: v.Hour })) : this.r.hours.map((_, i) => ({ day: v.Day, hour: i }));
      return g;
    }
    if (!this.knownId(String(v.ActivityId))) this.stop(`Activity with id ${v.ActivityId} does not exist`);
    this.weight(c);
    delete c.locked;
    return c;
  }

  preferredRoom(e: XmlElement): RConstraint | null {
    const c = this.preferred(e, "ActivityPreferredRoom", "room", ["Room", "Number_of_Real_Rooms", "Real_Room"]);
    const v = c.values as Record<string, any>;
    if (v.RealRooms.length !== (c.want ?? 0)) this.stop("The specified number of real rooms is not equal to the read number of real rooms in constraint.");
    if (!c.locked) this.tellUnlocked("room");
    if (!this.knownId(String(v.ActivityId))) this.stop(`Activity with id ${v.ActivityId} does not exist`);
    if (!this.known("Room", v.Room)) this.stop("Room name is missing or is not valid in the constraint");
    this.weight(c);
    delete c.locked;
    delete c.want;
    return c;
  }
}

type TopReader = (this: Reader, e: XmlElement) => void;
const TOP: Record<string, TopReader> = {
  Mode(e) {
    this.readMode(e);
  },
  Institution_Name(e) {
    this.r.institution = this.text(e);
  },
  Comments(e) {
    this.r.comments = this.text(e);
  },
  Number_of_Terms(e) {
    this.r.terms = this.small(e, e.name);
  },
  Number_of_Days_Per_Term(e) {
    this.r.daysPerTerm = this.small(e, e.name);
  },
  Days_List(e) {
    this.r.days = this.names(e, "Number_of_Days", "Day", 1, 1000, null, true, false);
  },
  Real_Days_List(e) {
    this.r.realDays = this.names(e, "Number_of_Real_Days", "Real_Day", 0, 500, null, false, true);
  },
  Hours_List(e) {
    this.r.hours = this.names(e, "Number_of_Hours", "Hour", 1, 1440, "Number", true, false, true);
  },
  Real_Hours_List(e) {
    this.r.realHours = this.names(e, "Number_of_Real_Hours", "Real_Hour", 0, 2880, "Number", false, true);
  },
  Subjects_List(e) {
    this.entities(e, "Subject", "subject", this.r.subjects, ALL);
  },
  Buildings_List(e) {
    this.entities(e, "Building", "building", this.r.buildings, ALL);
  },
  Subject_Tags_List(e) {
    this.tell(INFORMATION, "Your file contains subject tags list, which is named in versions>=5.5.0 activity tags list");
    this.entities(e, "Subject_Tag", "activity tag", this.r.tags, ["Name", "Comments"], undefined, () => ({ printable: true }));
  },
  Activity_Tags_List(e) {
    this.readActivityTags(e);
  },
  Teachers_List(e) {
    this.readTeachers(e);
  },
  Exception_Teachers_One_Day_List(e) {
    this.readExceptionsOneDay(e);
  },
  Exception_Teachers_Two_Days_List(e) {
    this.exceptions(e, "Two days exception");
  },
  Exception_Teachers_Three_Days_List(e) {
    this.exceptions(e, "Three days exception");
  },
  Exception_Teachers_Four_Days_List(e) {
    this.exceptions(e, "Four days exception");
  },
  Exception_Teachers_Five_Days_List(e) {
    this.exceptions(e, "Five days exception");
  },
  Students_List(e) {
    this.readStudents(e);
  },
  Equipments_List(e) {
    this.tell(WARNING, "File contains deprecated equipments list - will be ignored");
    this.skip(e);
  },
  Activities_List(e) {
    this.readActivities(e);
  },
  Rooms_List(e) {
    this.readRooms(e);
  },
  Timetable_Generation_Options_List(e) {
    this.readOptions(e);
  },
  Time_Constraints_List(e) {
    this.constraints(e, "time", this.r.time);
  },
  Space_Constraints_List(e) {
    this.constraints(e, "space", this.r.space);
  },
};

function toModel(r: Rules): FetModel {
  const sets: StudentsSet[] = [];
  const seen = new Map<string, RStudents>();
  const visit = (s: RStudents) => {
    const had = seen.get(s.name);
    if (had) {
      if (had !== s) throw new NotSupported(`two different students sets are named ${s.name}`);
      return;
    }
    seen.set(s.name, s);
    sets.push({
      level: s.level,
      name: s.name,
      longName: s.longName,
      code: s.code,
      comments: s.comments,
      number: s.number,
      below: s.below.map((b) => b.name),
      categories: s.categories,
      permanent: s.permanent,
      separator: s.separator,
    });
    for (const b of s.below) visit(b);
  };
  for (const y of r.years) visit(y);
  const finish = (c: RConstraint): Constraint => ({
    type: c.type,
    weight: c.weight === Infinity ? "inf" : c.weight,
    active: c.active,
    comments: c.comments,
    values: c.values,
  });
  return {
    mode: r.mode,
    institution: r.institution,
    comments: r.comments,
    terms: r.terms,
    daysPerTerm: r.daysPerTerm,
    days: r.days,
    hours: r.hours,
    realDays: r.realDays,
    realHours: r.realHours,
    subjects: [...r.subjects.values()],
    activityTags: [...r.tags.values()],
    teachers: [...r.teachers.values()],
    studentsSets: sets,
    years: r.years.map((y) => y.name),
    activities: [...r.activities.values()].map((a) => ({
      id: a.id,
      groupId: a.groupId,
      teachers: a.teachers,
      subject: a.subject,
      tags: a.tags,
      students: a.students,
      duration: a.duration,
      totalDuration: a.totalDuration,
      number: a.number,
      active: a.active,
      comments: a.comments,
    })),
    buildings: [...r.buildings.values()],
    rooms: [...r.rooms.values()],
    timeConstraints: r.time.map(finish),
    spaceConstraints: r.space.map(finish),
    initialOrder: r.options,
  };
}

/** Reads the bytes of a .fet file. */
export function readFet(data: Uint8Array | string): ReadResult {
  let text: string;
  if (typeof data === "string") text = data;
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      return { ok: false, error: "The file is not UTF-8 text, so it can't be a .fet file.", messages: [] };
    }
  }
  const reader = new Reader(text);
  try {
    const r = reader.read();
    if (!r) return { ok: false, error: reader.messages[reader.messages.length - 1]?.text ?? "The file can't be read.", messages: reader.messages };
    return { ok: true, model: toModel(r), messages: reader.messages };
  } catch (err) {
    if (err instanceof XmlError) {
      reader.pos = err.position;
      const [line, column] = reader.where();
      return { ok: false, error: `Not well-formed XML at line ${line}, column ${column}: ${err.message}`, messages: reader.messages };
    }
    if (err instanceof NotSupported) {
      return { ok: false, notSupported: true, error: "Not supported yet: " + err.message, messages: reader.messages };
    }
    throw err;
  }
}

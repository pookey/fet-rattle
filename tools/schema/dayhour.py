"""Writes app/src/edit/dayhour.ts: what FET 7.14.0 does to each constraint when the number of days or hours changes.

Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.

The original has, for each of the 357 constraint types, three small functions in engine/timeconstraint.cpp and
engine/spaceconstraint.cpp: hasWrongDayOrHour, canRepairWrongDayOrHour and repairWrongDayOrHour. DaysForm::ok and
HoursForm::ok (interface/daysform.cpp, hoursform.cpp) call them. This turns each body into TypeScript, line by line, with the
class's members renamed to the fields of tools/schema/schema.json. It knows only the few kinds of statement that these
bodies use, and stops on anything else, so that a new release with other code can't be translated wrongly.

    python3 tools/schema/dayhour.py           # write; --check only compares
"""
import re
import sys
from pathlib import Path

import extract

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "app" / "src" / "edit" / "dayhour.ts"
KINDS = ("hasWrongDayOrHour", "canRepairWrongDayOrHour", "repairWrongDayOrHour")
# Kinds whose value is a number, a slot or a list of slots, and so can be wrong or repaired.
NUMBERS = {"Int", "Day", "Hour", "Duration", "IntervalStart", "IntervalEnd", "RealIntervalStart", "RealIntervalEnd", "ActivityId", "Bool"}


def bodies(cpp):
    out = {}
    for kind in KINDS:
        for m in re.finditer(r"^(?:bool|int) (\w+)::" + kind + r"\(Rules& r\)\n\{\n(.*?)\n\}$", cpp, re.S | re.M):
            text = re.sub(r"/\*.*?\*/", "", m.group(2), flags=re.S)
            text = re.sub(r"//[^\n]*", "", text)
            out.setdefault(m.group(1), {})[kind] = text
    return out


def translate(c, body, members, counts):
    """The body as TypeScript, for a function of (s, r): s holds the constraint's members, r the timetable's size."""
    t = body
    for drop in (r"Q_UNUSED\(r\);", r"setRulesModifiedAndOtherThings\(&r\);", r"r\.internalStructureComputed\s*=\s*false;"):
        t = re.sub(drop, "", t)
    t = re.sub(r"\bconst QList<int>\s*&\s*(\w+)\s*=", r"const \1 =", t)
    t = re.sub(r"\bQList<QList<int>>\s+(\w+);", r"const \1: number[][] = [];", t)
    t = re.sub(r"\bQList<int>\s+(\w+);", r"const \1: number[] = [];", t)
    t = re.sub(r"\bint\s+(\w+)\s*=", r"let \1 =", t)
    t = re.sub(r"\bthis->", "", t)
    t = re.sub(r"\bhasWrongDayOrHour\(r\)", "t.wrong(s, r, t)", t)
    t = re.sub(r"\.count\(\)", ".length", t)
    t = re.sub(r"\.append\(", ".push(", t)
    t = re.sub(r"\.at\((\w+)\)", r"[\1]", t)
    t = t.replace("MORNINGS_AFTERNOONS", '"Mornings_Afternoons"').replace("!=", "!==").replace("==", "===").replace("!===", "!==").replace("====", "===")
    locals_ = set(re.findall(r"\b(?:let|const)\s+(\w+)", t))
    if locals_ & set(members):
        raise SystemExit("%s: a local has a member's name: %s" % (c, locals_ & set(members)))
    # Whole-number division: in these bodies only by 2, of a product or a name.
    t = re.sub(r"((?:\b[\w.]+\s*\*\s*)*\b[\w.]+)\s*/\s*2\b", r"Math.trunc((\1) / 2)", t)

    def name(m):
        w = m.group(0)
        before = t[: m.start()]
        if before.endswith(".") or w in locals_ or w in WORDS or w.isdigit():
            return w
        if w in members or w in counts:
            return "s." + w
        raise SystemExit("%s: unknown name %s in\n%s" % (c, w, body))

    t = re.sub(r"\b[A-Za-z_]\w*\b", name, t)
    for w in re.findall(r"\br\.(\w+)", t):
        if w not in ("nHoursPerDay", "nDaysPerWeek", "nDaysPerTerm", "mode"):
            raise SystemExit("%s: r.%s" % (c, w))
    lines = [x.strip() for x in t.split("\n") if x.strip()]
    return lines


WORDS = {"r", "t", "wrong", "s", "return", "true", "false", "if", "else", "for", "let", "const", "number", "assert", "Math", "trunc", "length", "push",
         "nHoursPerDay", "nDaysPerWeek", "nDaysPerTerm", "mode", "Mornings_Afternoons"}


def counts_of(c, text, fields):
    """Members such as nPreferredTimeSlots that only count a list: the body asserts that they do, X==list.count()."""
    out = {}
    lists = {m for f in fields if f.kind in ("Slots", "SlotSets", "ActivityIds") for m in f.members}
    for x, y in re.findall(r"assert\((\w+)\s*==\s*(\w+)\.count\(\)\)", text):
        if y in lists and x not in lists:
            out[x] = y
    return out


def main():
    x = extract.Extract()
    found = {}
    for part in ("time", "space"):
        found.update(bodies((extract.ENGINE / (part + "constraint.cpp")).read_text(encoding="utf-8")))
    parts = []
    for c, t in x.types.items():
        b = found.get(c)
        if not b or set(b) != set(KINDS):
            raise SystemExit("%s: missing %s" % (c, set(KINDS) - set(b or {})))
        fields = t["fields"]
        members = {}
        for f in fields:
            if f.kind in NUMBERS or f.kind in ("Slots", "SlotSets", "Slot"):
                for i, m in enumerate(f.members):
                    members[m] = (f, i)
        counts = counts_of(c, "\n".join(b.values()), fields)
        code = [translate(c, b[k], members, counts) for k in KINDS]
        unpack = []
        for m, (f, i) in members.items():
            if not any(re.search(r"\bs\.%s\b" % m, "\n".join(k)) for k in code):
                continue
            unpack.append([m, f.name, f.kind, i])
        for n, lst in counts.items():
            f, i = members[lst]
            unpack.append([n, f.name, "Count", i])
        parts.append((c[10:], unpack, code))
    ts = [HEADER]
    shared = {}  # body -> function name, so that the many identical bodies are written once

    def fn(kind, lines):
        key = (kind, tuple(lines))
        if key not in shared:
            shared[key] = "%s%d" % (kind[0], len(shared))
            ts.append("function %s(s: S, r: R, t: DayHour): boolean {" % shared[key])
            ts.extend("  " + line for line in lines)
            ts.append("}")
        return shared[key]

    table = []
    for name, unpack, code in parts:
        names = [fn(k, lines) for k, lines in zip(("wrong", "canRepair", "repair"), code)]
        table.append("  %s: { members: %s, wrong: %s, canRepair: %s, repair: %s }," % (
            name, "[" + ", ".join("[%s]" % ", ".join('"%s"' % v if isinstance(v, str) else str(v) for v in u) for u in unpack) + "]", *names))
    ts.append("\nexport const DAY_HOUR: Record<string, DayHour> = {")
    ts.extend(table)
    ts.append("};\n")
    text = "\n".join(ts)
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != text:
            print("differs:", OUT.name)
            sys.exit(1)
        return
    OUT.write_text(text, encoding="utf-8")
    print("%7d %s, %d types" % (len(text), OUT.name, len(parts)))


HEADER = """// Generated by tools/schema/dayhour.py from FET 7.14.0 (Liviu Lalescu, Volker Dirr and contributors; AGPL-3.0). Do not edit.
// For each constraint type: hasWrongDayOrHour, canRepairWrongDayOrHour and repairWrongDayOrHour of engine/timeconstraint.cpp and
// engine/spaceconstraint.cpp, line by line. s holds the members that they use, unpacked from the constraint's values as
// `members` says: [member, field, kind, which part of the field].
// t is the type's own entry, for t.wrong. r is unused in a few.
import { assert, type DayHour, type R, type S } from "./dayhour-run.js";
"""

if __name__ == "__main__":
    main()

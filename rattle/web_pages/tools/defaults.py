#!/usr/bin/env python3
"""Writes web_pages/src/defaults.rt: the values that the original's dialogs to add a constraint start with, where the table's starting
values (the reader's) differ, read from `AddOrModifyTimeConstraint::AddOrModifyTimeConstraint` (`addormodifytimeconstraint.cpp` 235) and
`AddOrModifySpaceConstraint::AddOrModifySpaceConstraint` (`addormodifyspaceconstraint.cpp` 221).

    python3 -B rattle/web_pages/tools/defaults.py upstream/fet-7.14.1/src/interface rattle/model_schema/src rattle/web_pages/src/defaults.rt

Each dialog has one `spinBox` and one `checkBox`; here they are matched with the type's field of that kind when it has only one
(numbers of kind Int, and truths). A value set under a condition other than adding a constraint or the timetable's mode, or with an
expression not in EXPRESSIONS, is left out and printed, and so is a type with more than one field of the kind.

The port is AGPL-3.0, derived from FET by Liviu Lalescu, Volker Dirr and contributors.
"""
import pathlib
import re
import sys

EXPRESSIONS = {
    "gt.rules.nHoursPerDay": "Limit::Hours",
    "gt.rules.nDaysPerWeek": "Limit::Days",
    "gt.rules.nDaysPerWeek*gt.rules.nHoursPerDay": "Limit::Slots",
    "gt.rules.nDaysPerWeek/2": "Limit::HalfDays",
    "2*gt.rules.nHoursPerDay": "Limit::TwiceHours",
    "gt.rules.nHoursPerDay*2": "Limit::TwiceHours",
    "gt.rules.nDaysPerWeek-1": "Limit::DaysLessOne",
    "gt.rules.nDaysPerWeek*gt.rules.nHoursPerDay/2": "Limit::HalfSlots",
    "gt.rules.nTerms": "Limit::Terms",
    "gt.rules.nTerms-1": "Limit::TermsLessOne",
    "gt.rules.nDaysPerTerm*gt.rules.nHoursPerDay": "Limit::SlotsPerTerm",
}
# Only in mornings and afternoons, where it is what DaysByMode gives.
HALVES_ONLY = {"gt.rules.nDaysPerWeek/2-1": "Limit::DaysByMode"}
HALVES = "gt.rules.mode==MORNINGS_AFTERNOONS"


def schema(folder):
    out, name = {}, None
    for f in sorted(pathlib.Path(folder).glob("rows_*.rt")):
        for line in f.read_text().splitlines():
            m = re.match(r'        name: b"(\w+)",', line)
            if m:
                name = m.group(1)
                out[name] = []
            m = re.search(r"Field \{ name: b\"\w+\", kind: FieldKind::(\w+),", line)
            if m and name:
                out[name].append(m.group(1))
    return out


def camel(enum):
    return "".join(w.capitalize() for w in enum[len("CONSTRAINT_"):].split("_"))


def blocks(text):
    """(names, lines) for each block of case labels of the constructor's first switch."""
    lines = text.split("\n")
    out, names, body = [], [], None
    for line in lines:
        m = re.match(r"\t\tcase (CONSTRAINT_\w+):", line)
        if m:
            if body is not None and body:
                out.append((names, body))
                names, body = [], None
            names.append(camel(m.group(1)))
            body = []
            continue
        if re.match(r"\t\tdefault:", line):
            break
        if body is not None:
            body.append(line)
    if names:
        out.append((names, body))
    return out


def value(expr, mode):
    expr = expr.replace(" ", "")
    if mode == "halves" and expr in HALVES_ONLY:
        return HALVES_ONLY[expr]
    if re.fullmatch(r"-?\d+", expr):
        return "Limit::Number(%s)" % expr
    return EXPRESSIONS.get(expr)


def sets(body, widget, method):
    """For each mode ('other', 'halves'), the value given in adding; None if it can't be told."""
    stack, found, unclear = [], {}, False
    last_popped = None
    for line in body:
        t = line.strip()
        m = re.match(r"(\}\s*)?else\s*if\((.*)\)\s*\{?$", t)
        if m:
            unclear = unclear or widget + "->" in "".join(body)
        if t.startswith("}"):
            if stack:
                last_popped = stack.pop()
        m = re.match(r"(?:\}\s*)?if\((.*)\)\s*\{$", t)
        if m:
            stack.append(m.group(1).replace(" ", ""))
        elif re.match(r"(?:\}\s*)?else\s*\{$", t):
            stack.append("!" + (last_popped or "?"))
        elif t.endswith("{") and not t.startswith("//"):
            stack.append("{")
        m = re.match(r"%s->%s\((.*)\);" % (widget, method), t)
        if m:
            modes = {"other", "halves"}
            for c in stack:
                if c in ("{", "oldtc==nullptr"):
                    continue
                if c == "!oldtc==nullptr":
                    modes = set()
                elif c == HALVES or c == "!gt.rules.mode!=MORNINGS_AFTERNOONS":
                    modes &= {"halves"}
                elif c == "!" + HALVES or c == "gt.rules.mode!=MORNINGS_AFTERNOONS":
                    modes &= {"other"}
                else:
                    return None
            for mode in modes:
                found[mode] = m.group(1)
    if unclear:
        return None
    return found


def main(interface, schema_dir, out):
    rows = schema(schema_dir)
    entries, skipped = [], []
    for name, start in (("addormodifytimeconstraint.cpp", "AddOrModifyTimeConstraint::AddOrModifyTimeConstraint("),
                        ("addormodifyspaceconstraint.cpp", "AddOrModifySpaceConstraint::AddOrModifySpaceConstraint(")):
        text = (pathlib.Path(interface) / name).read_text(encoding="utf-8")
        text = text[text.index(start):]
        text = text[:text.index("\n\t\tdefault:") + 20]
        text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
        text = re.sub(r"//[^\n]*", "", text)
        for names, body in blocks(text):
            for widget, method, kind, convert in (("spinBox", "setValue", "Int", value),
                                                  ("checkBox", "setChecked", "Bool", lambda e, m: {"true": "true", "false": "false"}.get(e))):
                found = sets(body, widget, method)
                if found is None:
                    skipped.append("%s: %s set under a condition" % (names[0], widget))
                    continue
                if not found:
                    continue
                for n in names:
                    if n not in rows:
                        skipped.append("%s: not in the table" % n)
                        continue
                    places = [i for i, k in enumerate(rows[n]) if k == kind]
                    if len(places) != 1:
                        skipped.append("%s: %d fields of kind %s" % (n, len(places), kind))
                        continue
                    vals = {}
                    for mode in ("other", "halves"):
                        e = found.get(mode)
                        v = convert(e, mode) if e is not None else None
                        if e is not None and v is None:
                            skipped.append("%s: %s(%s)" % (n, widget, e))
                        vals[mode] = v
                    if vals["other"] is None and vals["halves"] is None:
                        continue
                    if kind == "Int":
                        vals = {k: ("Some(Start::Int(%s))" % v if v else "None") for k, v in vals.items()}
                    else:
                        vals = {k: ("Some(Start::Bool(%s))" % v if v else "None") for k, v in vals.items()}
                    entries.append((n, places[0], vals["other"], vals["halves"]))
    w = ["//! Generated by `tools/defaults.py` from the original's dialogs to add a constraint (`addormodifytimeconstraint.cpp` 235,",
         "//! `addormodifyspaceconstraint.cpp` 221): do not edit. The value that the dialog's spin box or check box starts with, for each mode",
         "//! (other modes, then mornings and afternoons); `None` where the dialog sets none.",
         "//!",
         "//! Derived from FET 7.14.1 by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.",
         "",
         "use model_schema::{Limit, Start};",
         "",
         "#[derive(Drop)]",
         "pub struct Default {",
         "    pub name: &'static [u8],",
         "    pub field: usize,",
         "    pub other: Option<Start>,",
         "    pub halves: Option<Start>,",
         "}",
         "",
         "pub const DEFAULTS: [Default; %d] = [" % len(entries)]
    for n, f, o, h in entries:
        w.append('    Default { name: b"%s", field: %d, other: %s, halves: %s },' % (n, f, o, h))
    w.append("];")
    pathlib.Path(out).write_text("\n".join(w) + "\n")
    print("%d defaults; left out:" % len(entries))
    for s in skipped:
        print("  ", s)


if __name__ == "__main__":
    main(*sys.argv[1:4])

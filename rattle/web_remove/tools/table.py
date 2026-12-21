#!/usr/bin/env python3
"""Writes web_remove/src/table.rt from the original's `Rules::updateConstraintsAfterRemoval` (rules.cpp 13402) and the constraint table.

    python3 -B rattle/web_remove/tools/table.py upstream/fet-7.14.0/src/engine/rules.cpp rattle/model_schema/src rattle/web_remove/src/table.rt

Each case of the original's switch says when a constraint goes: a name or id that no longer exists (or, if it may be empty, one that is
given and no longer exists), or a list that, once what no longer exists is taken out of it, has fewer than some number left. The
members of the C++ class are matched with the table's fields by their kind, in order. A case that this can't read stops the script.

The port is AGPL-3.0, derived from FET by Liviu Lalescu, Volker Dirr and contributors.
"""
import pathlib
import re
import sys

KINDS = {
    "existingTeachersNames": ["Teacher"],
    "permanentStudentsHash": ["Students"],
    "existingSubjectsNames": ["Subject"],
    "existingActivityTagsNames": ["ActivityTag"],
    "existingRoomsNames": ["Room"],
    "existingBuildingsNames": ["Building"],
    "existingActivitiesIds": ["ActivityId"],
}
LISTS = {"existingActivityTagsNames": ["ActivityTags"], "existingRoomsNames": ["Rooms", "RealRooms"]}
ID_LISTS = ["ActivityIds", "ActivityIdSet"]


def schema(folder):
    out, name, space = {}, None, None
    for f in sorted(pathlib.Path(folder).glob("rows_*.rt")):
        for line in f.read_text().splitlines():
            m = re.match(r'        name: b"(\w+)",', line)
            if m:
                name = m.group(1)
                out[name] = {"fields": []}
            m = re.match(r"        space: (true|false),", line)
            if m and name:
                out[name]["space"] = m.group(1) == "true"
            m = re.search(r'Field \{ name: b"\w+", kind: FieldKind::(\w+), tag: b"[^"]*", count_tag: b"[^"]*", optional: (true|false)', line)
            if m and name:
                out[name]["fields"].append(m.group(1))
    return out


def camel(enum):
    return "".join(w.capitalize() for w in enum[len("CONSTRAINT_"):].split("_"))


def fields_of(rows, name, kinds):
    return [i for i, k in enumerate(rows[name]["fields"]) if k in kinds]


def read_case(rows, name, body):
    """(must, lists, all_lists) for one case."""
    must, lists, all_lists = [], [], False
    used = {}
    for m in re.finditer(r'(\(c->(\w+)!=""\s*&&\s*)?!(\w+)\.contains\(c->(\w+)\)', body):
        optional, kind, member = m.group(1) is not None, m.group(3), m.group(4)
        places = fields_of(rows, name, KINDS[kind])
        key = (kind, member)
        if key not in used:
            used[key] = len([k for k in used if k[0] == kind])
        n = used[key]
        if n >= len(places):
            raise SystemExit("%s: no field for %s %s" % (name, kind, member))
        must.append((places[n], optional))
    for m in re.finditer(r"for\(const QString& \w+ : std::as_const\(c->(\w+)\)\)\s*if\((\w+)\.contains", body):
        member, kind = m.group(1), m.group(2)
        places = fields_of(rows, name, LISTS[kind])
        if len(places) != 1:
            raise SystemExit("%s: %d list fields for %s" % (name, len(places), member))
        c = re.search(r"c->%s\.count\(\)\s*(<\s*(\d)|==\s*0)" % member, body)
        least = int(c.group(2)) if c.group(2) else 1
        lists.append((places[0], least))
    if "removeUseless" in body:
        places = fields_of(rows, name, ID_LISTS)
        if not places:
            raise SystemExit("%s: removeUseless without a list of ids" % name)
        conds = re.findall(r"c->(n_activities|\w+\.count\(\)|\w+\.isEmpty\(\))\s*(<\s*(\d))?", body.split("removeUseless", 1)[1])
        conds = [c for c in conds if "tagsList" not in c[0] and "activityTagsList" not in c[0]]
        least = None
        for what, _, n in conds:
            least = 1 if what.endswith("isEmpty()") else int(n)
            break
        if least is None:
            raise SystemExit("%s: no count after removeUseless" % name)
        if len(places) > 1:
            all_lists = "&&" in re.search(r"if\(([^)]*Ids[^;]*)\)\s*to", body).group(1)
        for p in places:
            lists.append((p, least))
    if not must and not lists:
        raise SystemExit("%s: nothing read from %r" % (name, body[:200]))
    return must, lists, all_lists


def main(rules_cpp, schema_dir, out):
    lines = pathlib.Path(rules_cpp).read_text(encoding="utf-8").split("\n")
    start = next(i for i, l in enumerate(lines) if l.startswith("void Rules::updateConstraintsAfterRemoval"))
    end = next(i for i in range(start, len(lines)) if lines[i] == "}")
    text = "\n".join(lines[start:end])
    space_at = text.find("for(SpaceConstraint* sc")
    rows = schema(schema_dir)
    out_rows = []
    for m in re.finditer(r"\n\t\t\tcase (CONSTRAINT_\w+):(.*?)(?=\n\t\t\tcase |\n\t\t\tdefault)", text, re.S):
        enum, body = m.group(1), m.group(2)
        space = m.start() > space_at
        name = camel(enum)
        if name not in rows:
            raise SystemExit("%s: not in the table as %s" % (enum, name))
        if rows[name]["space"] != space:
            raise SystemExit("%s: in the wrong list" % enum)
        must, lists, all_lists = read_case(rows, name, body)
        out_rows.append((name, must, lists, all_lists))
    w = ["//! Generated by `tools/table.py` from `Rules::updateConstraintsAfterRemoval` (`rules.cpp` 13402): do not edit.",
         "//! For each type of constraint that the original looks at after a removal: the fields that must name what exists (and whether",
         "//! an empty one is let be), the lists from which what no longer exists is taken, with how many must be left, and whether the",
         "//! constraint goes only when all its lists are too short. A type that isn't here is left as it is, as in the original.",
         "//!",
         "//! Derived from FET 7.14.0 by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.",
         "",
         "#[derive(Drop)]",
         "pub struct Rule {",
         "    pub name: &'static [u8],",
         "    pub must: &'static [(usize, bool)],",
         "    pub lists: &'static [(usize, usize)],",
         "    pub all_lists: bool,",
         "}",
         "",
         "pub const RULES: [Rule; %d] = [" % len(out_rows)]
    for name, must, lists, all_lists in out_rows:
        w.append('    Rule { name: b"%s", must: &[%s], lists: &[%s], all_lists: %s },' % (
            name, ", ".join("(%d, %s)" % (f, "true" if o else "false") for f, o in must),
            ", ".join("(%d, %d)" % l for l in lists), "true" if all_lists else "false"))
    w.append("];")
    pathlib.Path(out).write_text("\n".join(w) + "\n")
    print("%d types" % len(out_rows))


if __name__ == "__main__":
    main(*sys.argv[1:4])

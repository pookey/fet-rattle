#!/usr/bin/env python3
"""Extracts the constraint schema and the programs that read constraints from FET 7.14.1's C++ source, as JSON.

  tools/schema/extract.py            write schema.json, reading.json and coverage.txt
  tools/schema/extract.py --check    fail if the checked-in files differ

Any C++ that the templates don't know stops the run, so nothing is skipped silently. README.md explains the files."""
import json
import pathlib
import re
import sys

sys.dont_write_bytecode = True
from classes import constructor_values, parse_header, parse_writers, switch_true, type_names
from cxx import literal
from failures import parse_failures, parse_inactive
from descriptions import parse_descriptions
from readers import BY_HAND, parse_dispatch, parse_readers

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
ENGINE = ROOT / "upstream/fet-7.14.1/src/engine"

MEMBERS = {  # the original's members that mean the same get one name here
    "teacherName": "Teacher", "teacher": "Teacher", "p_teacherName": "Teacher", "students": "Students", "studentsName": "Students",
    "p_studentsName": "Students", "subjectName": "Subject", "p_subjectName": "Subject", "activityTagName": "ActivityTag",
    "p_activityTagName": "ActivityTag", "activityTag": "ActivityTag", "activityId": "ActivityId", "p_activityId": "ActivityId",
    "roomName": "Room", "room": "Room", "activitiesIds": "ActivityIds", "firstActivitiesIdsList": "FirstActivityIds",
    "activitiesAIds": "FirstActivityIds", "secondActivitiesIdsList": "SecondActivityIds", "activitiesBIds": "SecondActivityIds",
    "tagsList": "ActivityTags", "activityTagsNames": "ActivityTags", "activityTagsList": "ActivityTags", "roomsNames": "Rooms",
    "preferredRealRoomsNames": "RealRooms", "days": "Slots", "hours": "Slots", "days_L": "Slots", "hours_L": "Slots",
    "p_days_L": "Slots", "p_hours_L": "Slots", "selectedDays": "Slots", "selectedHours": "Slots", "oDays": "ExceptionSlots",
    "oHours": "ExceptionSlots", "selectedDays1": "FirstSlots", "selectedHours1": "FirstSlots", "selectedDays2": "SecondSlots",
    "selectedHours2": "SecondSlots", "day1": "FirstSlot", "hour1": "FirstSlot", "day2": "SecondSlot", "hour2": "SecondSlot",
    "startHour": "IntervalStart", "endHour": "IntervalEnd", "maxActivityTags": "MaxTags",
}
COUNTS = {"n_activities": "ActivityIds", "nPreferredStartingTimes_L": "Slots", "p_nPreferredTimeSlots_L": "Slots"}
WHO = {"Teacher": "Teacher", "Students": "Students", "Subject": "Subject", "ActivityTag": "ActivityTag", "FirstActivityTag": "ActivityTag",
       "SecondActivityTag": "ActivityTag", "Room": "Room", "Building": "Building"}
TEXTUAL_KINDS = {"Teacher", "Students", "Subject", "ActivityTag", "Room", "Building"}
TEXTUAL = {"Teacher", "Students", "Subject", "ActivityTag", "Room", "Building", "ActivityTags", "Rooms"}
LIMITS = {
    "nDaysPerWeek": "days", "nDaysPerWeek-1": "days-1", "nDaysPerWeek/2": "days/2", "nHoursPerDay": "hours", "2*nHoursPerDay": "2*hours",
    "nDaysPerWeek*nHoursPerDay": "days*hours", "nDaysPerWeek*nHoursPerDay/2": "days*hours/2", "nDaysPerTerm*nHoursPerDay": "days_per_term*hours",
    "nTerms": "terms", "nTerms-1": "terms-1", "MAX_ACTIVITIES": 500000, "MAX_TOTAL_SUBGROUPS": 30000, "MAX_ROOMS": 30000,
}
CATEGORIES = [("Basic|Break", "Basic"), ("Teacher", "Teachers"), ("Students", "Students"), ("ActivityTag", "ActivityTags"),
              ("Activit|Subactivities|Max|Min|Two|Three", "Activities"), ("Subject", "Subjects"), ("Room", "Rooms"), ("Building", "Buildings")]


def category(name):
    for pat, c in CATEGORIES:
        if re.match(pat, name):
            return c
    raise SystemExit("no category for " + name)


def field_name(member):
    if member in MEMBERS:
        return MEMBERS[member]
    return member[0].upper() + member[1:]


def limit(s):
    """A bound as a number, as an expression of the timetable's size, or None."""
    if s is None:
        return None
    return int(s) if re.fullmatch(r"-?\d+", s) else LIMITS[s]


class Field:
    def __init__(self, name, kind, tag, members, count_tag="", skip_negative=False):
        self.name, self.kind, self.tag, self.members = name, kind, tag, members
        self.count_tag, self.skip_negative = count_tag, skip_negative
        self.optional, self.default, self.min, self.max = False, None, None, None


def make_fields(cls, steps):
    out = []
    for key, g in steps:
        f = g.get("f")
        tag, skip = g.get("t"), key == "int_if"
        if key in ("slots", "slot_sets", "slot_pair"):
            name = "SlotSets" if key == "slot_sets" else field_name(g["d"])
            if key != "slot_sets" and field_name(g["h"]) != name:
                raise SystemExit("%s: %s and %s" % (cls, g["d"], g["h"]))
            kind = {"slots": "Slots", "slot_sets": "SlotSets", "slot_pair": "Slot"}[key]
            out.append(Field(name, kind, tag, [g["d"], g["h"]], g.get("ct", "")))
            continue
        name = field_name(f)
        if key in ("ids", "names", "names_if_any"):
            kind = {"ActivityIds": "ActivityIds", "ActivityTags": "ActivityTags", "Rooms": "Rooms", "RealRooms": "RealRooms"}[name]
        elif key == "id_set":
            kind = "ActivityIdSet"
        elif key == "text":
            kind = WHO[name]
        elif key in ("start", "end", "real_start", "real_end"):
            kind = {"start": "IntervalStart", "end": "IntervalEnd", "real_start": "RealIntervalStart", "real_end": "RealIntervalEnd"}[key]
            tag = "Interval_Start_Hour" if "start" in key else "Interval_End_Hour"
        elif key in ("int", "int_if"):
            kind = "ActivityId" if name.endswith("ActivityId") else "Int"
        else:
            kind = {"bool": "Bool", "day": "Day", "hour": "Hour", "duration": "Duration"}[key]
        out.append(Field(name, kind, tag, [f], g.get("ct", ""), skip))
    if len({x.name for x in out}) != len(out):
        raise SystemExit(cls + ": two fields have the same name")
    return out


class Extract:
    def __init__(self):
        self.types = {}  # class -> dict, in the original's order
        self.missing = []
        for part, space in (("time", False), ("space", True)):
            cpp = (ENGINE / (part + "constraint.cpp")).read_text(encoding="utf-8")
            numbers, classes, declared = parse_header((ENGINE / (part + "constraint.h")).read_text(encoding="utf-8"))
            writers, names = parse_writers(cpp), type_names(cpp)
            base = {"TimeConstraint", "SpaceConstraint"}
            weight = {}
            for c, values in constructor_values(cpp, weight).items():
                for k, v in values.items():
                    if k in classes[c][1]:
                        classes[c][1][k] = (classes[c][1][k][0], v)
            for c, v in weight.items():
                if float(v) != (100 if "BasicCompulsory" in c else 0):
                    raise SystemExit("%s: weight %s" % (c, v))
            for c in declared:
                if c not in base and c not in writers:
                    self.missing.append("%s: class without getXmlDescription" % c)
            for n in numbers:
                if n not in names.values() and not n.startswith("CONSTRAINT_GENERIC"):
                    self.missing.append("%s: number without class" % n)
            modes = [switch_true(cpp, r"^bool \w+Constraint::canBeUsedIn%sMode" % m) for m in ("Official", "MorningsAfternoons", "BlockPlanning", "Terms")]
            any_weight = switch_true(cpp, r"^bool \w+ConstraintCanHaveAnyWeight")
            for c in sorted(writers, key=lambda c: numbers[names[c]]):
                n = names[c]
                self.types[c] = {"space": space, "number": numbers[n], "fields": make_fields(c, writers[c]), "members": classes[c][1],
                                 "modes": [(n in s) == v for s, v in modes], "any_weight": (n in any_weight[0]) == any_weight[1]}
            text = parse_descriptions(cpp, space, self.position, lambda c: [f.kind in TEXTUAL for f in self.types[c]["fields"]])
            for c, (short, long) in text.items():
                self.types[c]["short"], self.types[c]["long"] = short, long
            failures, inactive = parse_failures(cpp), parse_inactive(cpp)
            for c in writers:
                self.types[c]["failures"], self.types[c]["inactive"] = failures[c], inactive[c]
                if len(text.get(c, ())) != 2:
                    self.missing.append(c + ": no description")
        rules = (ENGINE / "rules.cpp").read_text(encoding="utf-8")
        self.readers = parse_readers(rules)
        self.dispatch = parse_dispatch(rules)
        self.defaults()
        for c in self.types:
            if c[10:] not in self.readers:
                self.missing.append(c + ": no reader")
        for r, p in self.readers.items():
            if p and p["space"] != self.types[p["head_class"]]["space"]:
                raise SystemExit("time and space mixed: " + r)
            if p:
                self.program(r, p)

    def position(self, cls, member):
        for i, f in enumerate(self.types[cls]["fields"]):
            if member in f.members or COUNTS.get(member) == f.name:
                return i
        raise SystemExit("%s has no field for %s" % (cls, member))

    def defaults(self):
        for name, p in self.readers.items():
            if p:
                p["head_class"] = next(g["cls"] for k, g in p["head"] if k == "new")
        for c, t in self.types.items():
            for f in t["fields"]:
                if f.kind not in ("Int", "Bool", "Day", "Hour", "Duration", "ActivityId", "Slot", "IntervalStart", "IntervalEnd", "RealIntervalStart", "RealIntervalEnd"):
                    continue
                v = {t["members"][m][1] for m in f.members}
                if len(v) != 1:
                    raise SystemExit("%s: defaults of %s" % (c, f.members))
                v = v.pop()
                if v is None and f.name == "AllowAMAMException":
                    v = "false"  # has no initial value in the original; reading requires it
                if v not in ("true", "false") and not re.fullmatch(r"-?\d+", v or ""):
                    raise SystemExit("%s: default %s of %s" % (c, v, f.members))
                f.default = {"true": 1, "false": 0}.get(v) if v in ("true", "false") else int(v)
            p = self.readers.get(c[10:])
            if not p:
                continue
            by = {}
            for tag, alt, op, g in p["branches"]:
                if "f" not in g:
                    continue
                f = t["fields"][self.position(c, g["f"])] if op != "false_only" or g["f"] != "active" else None
                if f is None:
                    continue
                if op.endswith("_opt"):
                    f.optional = True
                if op in ("int_lt0", "int_0_half", "int_0_half_go_on"):
                    f.min = "0"
                if op in ("int_1_days", "int_1_half", "int_1_term", "int_min_activities", "int_positive"):
                    f.min = "1"
                f.max = {"int_0_half": "nDaysPerWeek/2", "int_0_half_go_on": "nDaysPerWeek/2", "int_1_half": "nDaysPerWeek/2", "int_1_days": "nDaysPerWeek",
                         "int_1_term": "nDaysPerTerm*nHoursPerDay", "int_min_activities": "MAX_ACTIVITIES"}.get(op, f.max)
            for op, g in p["tail"]:
                if op in ("int", "int_mode"):
                    f = t["fields"][self.position(c, g["f"])]
                    f.min, f.max = g["lo"], g.get("hi", "BY_MODE")

    def program(self, name, p):
        """A reader as data: p["json"]. Every operation and check is explained in README.md."""
        cls = p["head_class"]
        fields = self.types[cls]["fields"]
        ref = lambda m: fields[self.position(cls, m)].name
        counts, start = {}, {}
        loop = {}  # a C++ counter of items -> the field with the items
        for k, g in p["head"]:
            if k == "init":
                if g["f"] in COUNTS or re.match("n_|nPref|p_nPref", g["f"]):
                    counts["cn." + g["f"]] = int(g["v"])
                else:
                    start[ref(g["f"])] = value(g["v"])
            elif k == "n123":
                start[ref(g["f"])] = ["N1", "N2", "N3"]
            elif k in ("decl1", "assign"):
                counts[g["a"]] = int(g["v"])
            elif k == "decl0":
                counts[g["a"]] = 0
            elif k == "decl2":
                counts[g["a"]], counts[g["b"]] = int(g["v"]), int(g["w"])
        used = []

        def count(v):
            if v not in counts:
                m = v[3:] if v.startswith("cn.") else None
                d = self.types[cls]["members"].get(m or "", (None, None))[1]
                if d is None:
                    raise SystemExit("%s: counter %s" % (name, v))
                counts[v] = int(d)
            if v not in used:
                used.append(v)
            return used.index(v)

        ranges = {"int_lt0": (0, None), "int_0_half": (0, "nDaysPerWeek/2"), "int_0_half_go_on": (0, "nDaysPerWeek/2"), "int_1_days": (1, "nDaysPerWeek"),
                  "int_1_half": (1, "nDaysPerWeek/2"), "int_1_term": (1, "nDaysPerTerm*nHoursPerDay"), "int_positive": (1, None)}
        elements, seen = [], set()
        for tag, alt, op, g in p["branches"]:
            f = g.get("f")
            if op == "int" and (f in COUNTS or f.startswith("n_")):
                op, g = "count", {"c": "cn." + f}
            text = {"message": literal(g["msg"])} if "msg" in g else {}
            if op == "weight_old":
                r = {"op": "fixed_weight", "weight": int(g["n"])}
            elif op == "weight" or op == "comments":
                r = {"op": op}
            elif op == "false_only" and f == "active":
                r = {"op": "active"}
            elif op == "compulsory":
                r = {"op": "compulsory", "yes_weight": 100}
            elif op == "compulsory_cisd":
                r = {"op": "compulsory", "yes_weight": 95, "field": ref(f)}
            elif op in ("int", "false_only", "true_only", "true_false", "duration", "day", "empty_days_old", "interval_start", "interval_end"):
                r = {"op": op, "field": ref(f)}
            elif op == "int_plus1":
                r = {"op": "int_plus_one", "field": ref(f)}
            elif op == "int_zero1":
                r = {"op": "int_not_zero", "field": ref(f), **text}
            elif op == "count":
                r = {"op": "count", "counter": count(g["c"])}
            elif op in ranges:
                r = {"op": "int_range", "field": ref(f), "min": ranges[op][0], "max": limit(ranges[op][1])}
                if op.endswith("go_on"):
                    r["go_on"] = True  # it reports the number but reads on, so that a later error can replace this one
            elif op == "int_min_activities":
                r = {"op": "min_activities", "field": ref(f), "min": 1, "max": limit("MAX_ACTIVITIES")}
            elif op in ("int_warn_who", "int_warn"):
                r = {"op": "int_inform", "field": ref(f), "max": limit(g["lim"]), "name_field": ref(g["w"]) if "w" in g else None, **text}
            elif op in ("id", "id_list"):
                r = {"op": "activity_id" if op == "id" else "activity_ids", "field": ref(f)}
                if "n" in g:
                    loop[g["n"]] = ref(f)
            elif op == "id_preferred_day":
                r = {"op": "activity_id", "field": ref(f), "once_message": text["message"]}
            elif op == "tag_count":
                r = {"op": "tag_count", "counter": count(g["c"]), **text}
            elif op in ("tag_list", "tag_list_unchecked"):
                r = {"op": "tags", "field": ref(f), "known": op == "tag_list", **text}
            elif op == "room_count":
                r = {"op": "room_count", "counter": count(g["c"])}
            elif op == "room_list":
                r = {"op": "rooms", "field": ref(f)}
            elif op in ("yes_no", "yes_no_arg"):
                r = {"op": "yes_no", "field": ref(f), **text}
            elif op in ("start_day", "end_day"):
                r = {"op": op}
            elif op in ("slot", "slot_day_word", "slot_last"):
                loop[g["i"]] = ref(g["d"])
                r = {"op": "slots", "field": ref(g["d"])}
                if op == "slot_last":
                    r = {"op": "slots_last", "field": ref(g["d"])}
                else:
                    r["day"] = [g["dt"]] + (["Day"] if "alt" in g and g["dt"] != "Day" else [])
                    r["hour"] = [g["ht"]] + (["Hour"] if "alt" in g and g["ht"] != "Hour" else [])
                    r["bad_hour"] = "Hour" if op == "slot" else "Day"
            elif op == "slot_pair":
                r = {"op": "slot", "field": ref(g["d"])}
            elif op == "id_set":
                r = {"op": "activity_id_set", "field": ref(f), "counter": count(g["c"]), "empty_message": literal(g["empty"]), "repeated_message": literal(g["dup"])}
            elif op == "slot_sets":
                r = {"op": "slot_sets", "field": ref(g["d"]), "counter": count("tsc")}
            elif op.startswith("name_"):
                opt = op.endswith("_opt")
                r = {"op": "name", "field": ref(f), "of": op[5:-4] if opt else op[5:], "optional": opt}
            else:
                raise SystemExit("%s: %s" % (name, op))
            names = [t for t in (tag, alt) if t]
            if seen & set(names):
                raise SystemExit("%s reads %s twice" % (name, tag))
            seen |= set(names)
            elements.append({"tags": names, **r})
        checks = []
        for op, g in p["tail"]:
            f = g.get("f")
            if op == "return":
                continue
            if op == "weight":
                r = {"check": "weight"}
            elif op in ("int", "int_mode"):
                r = {"check": "range", "field": ref(f), "min": limit(g["lo"]), "max": limit(g["hi"]) if op == "int" else "days_by_mode"}
            elif op == "id":
                r = {"check": "activity_id", "field": ref(f)}
            elif op in ("unique2", "unique3"):
                r = {"check": "different_ids", "fields": [ref(g[k]) for k in ("f", "g", "k") if k in g]}
            elif op in ("count", "count_sets"):
                a, b = g["x"], g.get("y")
                if f:
                    n = ref(f)
                else:
                    if "cn." + b in counts or b in COUNTS:
                        b = "cn." + b
                    if b in loop:
                        a, b = b, a
                    if a not in loop or counts.get(a) != 0:
                        raise SystemExit("%s: count of %s and %s" % (name, a, b))
                    n, a = loop[a], b
                r = {"check": "count", "counter": count(a), "field": n, "count_tag": g["a"], "tag": g["b"]}
            elif op in ("empty_ids", "one_id", "unique_ids"):
                r = {"check": {"empty_ids": "some_ids", "one_id": "more_than_one_id", "unique_ids": "no_repeated_ids"}[op], "field": ref(f)}
            elif op == "found":
                fl = fields[self.position(cls, f)]
                r = {"check": "found", "field": fl.name, "label": literal(g["tag"])}
                if fl.kind == "Slot":
                    r["part"] = "day" if f == fl.members[0] else "hour"
            elif op == "cisd":
                start[ref(f)] = True  # only its own elements change it, so a start value is the same
                continue
            elif op == "amam":
                r = {"check": "required", "tag": g["tag"]}
            elif op == "some_rooms":
                r = {"check": "some_rooms", "counter": count(g["c"]), "message": literal(g["msg"])}
            elif op in ("start_day", "end_day"):
                r = {"check": "add_" + op, "field": ref(f)}
            elif op.startswith("name_"):
                label = {"FirstActivityTag": "First activity tag", "SecondActivityTag": "Second activity tag"}.get(ref(f))
                r = {"check": "name", "field": ref(f), "of": op[5:], "label": g.get("label") or label or {"StudentsSet": "Students set", "ActivityTag": "Activity tag"}.get(op[5:], op[5:])}
            else:
                raise SystemExit("%s: %s" % (name, op))
            checks.append(r)
        p["json"] = {"creates": cls[10:], "start": start, "counters": [counts[u] for u in used], "elements": elements, "checks": checks}


def value(v):
    return {"true": True, "false": False}[v] if v in ("true", "false") else limit(v)


def field_json(f):
    r = {"name": f.name, "kind": f.kind, "tag": f.tag}
    if f.count_tag:
        r["count_tag"] = f.count_tag
    if f.kind in TEXTUAL_KINDS:
        r["optional"] = f.optional
    if f.default is not None:
        r["default"] = bool(f.default) if f.kind == "Bool" else f.default
    if f.kind == "Int":
        r["min"] = limit(f.min)
        r["max"] = "days_by_mode" if f.max == "BY_MODE" else limit(f.max)
    if f.skip_negative:
        r["skip_negative"] = True
    return r


def label(short, long):
    """The type's name in English; where the short description starts with the constraint's values, the long one's first line."""
    s = short.split(", WP:")[0]
    if "{" not in s:
        return s
    lines = long.split("\n")
    return lines[1] if lines[0] in ("Time constraint", "Space constraint") else lines[0]


def schema_json(x):
    out = []
    for c, t in x.types.items():
        long = t["long"].split("\n")
        out.append({"name": c[10:], "xml_name": c, "space": t["space"], "number": t["number"], "category": category(c[10:]),
                    "modes": [m for m, ok in zip(("Official", "Mornings_Afternoons", "Block_Planning", "Terms"), t["modes"]) if ok],
                    "any_weight": t["any_weight"], "skipped_for_inactive_activities": t["inactive"], "fields": [field_json(f) for f in t["fields"]],
                    "label": label(t["short"], t["long"]), "long_label": long[1] if long[0] in ("Time constraint", "Space constraint") else long[0],
                    "short_description": t["short"], "long_description": t["long"],
                    "failures": [{"fail": f, "title": a, "text": b} for f, a, b in t["failures"]]})
    return out


def reading_json(x):
    entries = {"time": [], "space": []}
    for space, tag, when, msg, reader in x.dispatch:
        entries["space" if space else "time"].append({"tag": tag, "when": when, "reader": reader or None, "message": msg or None})
    readers = {n: p["json"] if p else {"special": True} for n, p in x.readers.items()}
    return {"elements": entries, "readers": readers}


def dump(v, depth=0):
    """JSON with one line for anything short, so that a change shows up as a small difference."""
    flat = json.dumps(v, ensure_ascii=False)
    if not v or not isinstance(v, (dict, list)) or depth and len(flat) + 2 * depth <= 150:
        return flat
    pad = "  " * (depth + 1)
    if isinstance(v, dict):
        return "{\n" + ",\n".join(pad + json.dumps(k, ensure_ascii=False) + ": " + dump(w, depth + 1) for k, w in v.items()) + "\n" + pad[2:] + "}"
    return "[\n" + ",\n".join(pad + dump(w, depth + 1) for w in v) + "\n" + pad[2:] + "]"


NOTE = "Generated by tools/schema/extract.py from FET 7.14.1 (Liviu Lalescu, Volker Dirr and contributors; AGPL-3.0). Do not edit. Explained in tools/schema/README.md."


def coverage(x):
    time = [c for c, t in x.types.items() if not t["space"]]
    space = [c for c, t in x.types.items() if t["space"]]
    plain = {r[4] for r in x.dispatch}
    s = "Constraint types of FET 7.14.1 covered by the schema\n\ntime: %d of 275\nspace: %d of 82\nreaders: %d as data, %d special (%s)\nelement names: %d\n" % (
        len(time), len(space), sum(1 for p in x.readers.values() if p), len(BY_HAND), ", ".join(BY_HAND), len(x.dispatch))
    s += "deprecated elements, ignored with a warning: %s\n" % ", ".join(r[1] for r in x.dispatch if r[2] == "deprecated")
    s += "readers that no element uses: %s\n" % (", ".join(sorted(set(x.readers) - plain)) or "none")
    s += "not covered: %s\n" % ("; ".join(x.missing) or "none")
    s += "\nnumber, type, fields\n"
    for c, t in x.types.items():
        s += "%d %s: %s\n" % (t["number"], c, ", ".join("%s(%s)" % (f.tag, f.kind) for f in t["fields"]))
    return s


def main():
    x = Extract()
    if x.missing:
        print("\n".join(x.missing))
    files = {"schema.json": dump({"note": NOTE, "constraints": schema_json(x)}) + "\n", "reading.json": dump({"note": NOTE, **reading_json(x)}) + "\n",
             "coverage.txt": coverage(x)}
    bad = 0
    for name, text in files.items():
        p = HERE / name
        if "--check" in sys.argv:
            if not p.exists() or p.read_text(encoding="utf-8") != text:
                print("differs:", name)
                bad = 1
        else:
            p.write_text(text, encoding="utf-8")
            print("%7d %s" % (len(text), name))
    sys.exit(bad or bool(x.missing))


if __name__ == "__main__":
    main()

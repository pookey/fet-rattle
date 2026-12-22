#!/usr/bin/env python3
"""Random timetables that can be written and read again, for the comparison of the port with the original.

  tools/schema/random_rules.py WORK COUNT [SEED] [--percent]

Makes COUNT .fet files in WORK/in, as the original writes them, and has the original (the docker image fet-readwrite:7.14.1,
tools/schema/reference/build.sh) read and write each into WORK/out. Then `verify_port.py --pack WORK ARCHIVE` packs them for the
port. Each file is checked as it is made, with model.py: it must read with no message and write back the same bytes; a part that
doesn't is made again or left out, and the number of those is printed. So the files are ones that `Writable` should accept, and for
each of them the original has to give back the file it read. That is printed too.

With --percent, texts can have `%`, `%1` and `%2` in them. The port's descriptions then differ from the original's on purpose
(docs/design/model.md: the original fills `%1`, `%2` one after the other, so it replaces them in names too).

Names, texts, counts, numbers and weights are random; so are the constraints, of any type, with values that the dialogs allow
(the `min` and `max` of schema.json). What is left out: the generator's own checks (computeInternalStructure), and constraints
that refer to each other.

Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0."""
import pathlib
import random
import subprocess
import sys

sys.dont_write_bytecode = True
import model

IMAGE = "fet-readwrite:7.14.1"
MODES = ("Official", "Mornings_Afternoons", "Block_Planning", "Terms")
BEHAVIOURS = ("Unrestricted", "Exclusive", "One day exception", "Two days exception", "Three days exception", "Four days exception", "Five days exception")
LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
SPECIAL = ["&", "<", ">", '"', "'", " ", "é", "ß", "日本", "€", "\t", "\n", "-", "/", "#"]
PERCENT = ["%", "%1", "%2"]


class Random:
    def __init__(self, seed, percent):
        self.g = random.Random(seed)
        self.used = set()
        self.special = SPECIAL + PERCENT if percent else SPECIAL

    def chance(self, p):
        return self.g.random() < p

    def text(self, most=12):
        """Any text that a file keeps: letters, XML's special characters, other scripts, tabs and line feeds."""
        if self.chance(0.2):
            return ""
        out = ""
        for _ in range(self.g.randint(1, most)):
            out += self.g.choice(self.special) if self.chance(0.15) else self.g.choice(LETTERS)
        return out

    def name(self, prefix):
        """A name that isn't taken, with no space at either end."""
        while True:
            body = self.text(8).strip()
            name = prefix + (body if body else str(self.g.randint(0, 999)))
            if name not in self.used:
                self.used.add(name)
                return name

    def some(self, items, least=0, most=4):
        items = list(items)
        n = min(len(items), self.g.randint(least, most))
        return self.g.sample(items, n)


def entity(r, prefix):
    return {"Name": r.name(prefix), "Long_Name": r.text(), "Code": r.text(5), "Comments": r.text()}


def base(r):
    """Everything but the constraints."""
    mode = r.g.choice(MODES)
    rules = model.Rules(mode)
    rules.institution, rules.comments = r.text(), r.text(30)
    if mode == "Terms":
        rules.terms, rules.days_per_term = r.g.randint(1, 4), r.g.randint(1, 3)
    days = r.g.randint(1, 4) * 2 if mode == "Mornings_Afternoons" else r.g.randint(1, 7)
    hours = r.g.randint(1, 8)
    rules.days = [(r.name("d"), r.text()) for _ in range(days)]
    rules.hours = [(r.name("h"), r.text()) for _ in range(hours)]
    if mode == "Mornings_Afternoons":
        rules.real_days = [(r.name("rd"), r.text()) for _ in range(days // 2)]
        rules.real_hours = [(r.name("rh"), r.text()) for _ in range(hours * 2)]
    for _ in range(r.g.randint(1, 4)):
        d = entity(r, "s")
        rules.subjects[d["Name"]] = d
    for _ in range(r.g.randint(0, 4)):
        d = entity(r, "t")
        d["Printable"] = r.chance(0.7)
        rules.tags[d["Name"]] = d
    for _ in range(r.g.randint(0, 4)):
        d = entity(r, "T")
        d["Behavior"] = r.g.choice(BEHAVIOURS)
        d["Target"] = r.g.randint(0, 40)
        d["Qualified"] = r.some(rules.subjects)
        rules.teachers[d["Name"]] = d
    sets = []

    def students(level):
        s = entity(r, ("Y", "G", "S")[level])
        s["Level"], s["Number"], s["Below"] = level, r.g.randint(0, 60), []
        sets.append(s["Name"])
        if level == 0:
            s["Categories"] = [[r.text(4) for _ in range(r.g.randint(1, 3))] for _ in range(r.g.randint(0, 2))]
            s["Permanent"], s["Separator"] = r.chance(0.5), r.g.choice((" ", "/", "-", ""))
        if level < 2:
            s["Below"] = [students(level + 1) for _ in range(r.g.randint(0, 3))]
        return s

    rules.years = [students(0) for _ in range(r.g.randint(0, 3))]
    ids = list(range(1, r.g.randint(0, 14) + 1))
    r.g.shuffle(ids)
    for i in ids:
        duration = r.g.randint(1, 3)
        rules.activities[i] = {"Teacher": r.some(rules.teachers, 0, 2), "Subject": r.g.choice(list(rules.subjects)), "Activity_Tag": r.some(rules.tags, 0, 2),
                               "Students": r.some(sets, 0, 3), "Duration": duration, "Total_Duration": duration, "Id": i, "Group": 0,
                               "Number": r.g.randint(0, 40) if r.chance(0.3) else None, "Active": r.chance(0.85), "Comments": r.text()}
    for _ in range(r.g.randint(0, 3)):
        d = entity(r, "B")
        rules.buildings[d["Name"]] = d
    real = []
    for _ in range(r.g.randint(0, 5)):
        d = entity(r, "R")
        d["Building"] = r.g.choice([""] + list(rules.buildings))
        d["Capacity"], d["Virtual"], d["Sets"] = r.g.randint(1, 30000), False, []
        rules.rooms[d["Name"]] = d
        real.append(d["Name"])
    if len(real) >= 2:
        for _ in range(r.g.randint(0, 2)):
            d = entity(r, "V")
            d["Building"], d["Capacity"], d["Virtual"] = "", r.g.randint(1, 100), True
            d["Sets"] = [r.some(real, 1, 3) for _ in range(r.g.randint(2, 3))]
            rules.rooms[d["Name"]] = d
    for _ in range(r.g.randint(0, 2)):
        if len(ids) >= 2:
            rules.options.append((r.some(ids, 2, 4), r.chance(0.5), r.text()))
    return rules, sets, ids


def bound(x, rules, default):
    """A limit of schema.json, for these rules."""
    if x is None:
        return default
    if isinstance(x, int):
        return x
    days, hours = len(rules.days), len(rules.hours)
    names = {"days": days, "hours": hours, "terms": rules.terms, "days_per_term": rules.days_per_term,
             "days_by_mode": days // 2 - 1 if rules.mode == "Mornings_Afternoons" else days - 1}
    return max(0, eval(x.replace("/", "//"), {}, names))


def value(r, f, rules, sets, ids):
    """A value of a field, as model.py keeps it. None if there is nothing to choose from."""
    kind, days, hours = f["kind"], len(rules.days), len(rules.hours)
    names = {"Teacher": list(rules.teachers), "Students": sets, "Subject": list(rules.subjects), "ActivityTag": list(rules.tags),
             "Room": list(rules.rooms), "Building": list(rules.buildings), "ActivityTags": list(rules.tags), "Rooms": list(rules.rooms),
             "RealRooms": [n for n, d in rules.rooms.items() if not d["Virtual"]]}
    slot = lambda: (r.g.randrange(days), r.g.randrange(hours))
    if kind == "Int":
        least = bound(f.get("min"), rules, 0)
        return r.g.randint(least, max(least, bound(f.get("max"), rules, least + 10)))
    if kind == "Duration":
        return r.g.randint(0, 3)
    if kind == "Bool":
        return r.chance(0.5)
    if kind in ("ActivityId",):
        return r.g.choice(ids) if ids else None
    if kind in ("ActivityIds", "ActivityIdSet"):
        return r.some(ids, 2, 5) if len(ids) >= 2 else None
    if kind in ("Teacher", "Students", "Subject", "ActivityTag", "Room", "Building"):
        if f.get("optional") and r.chance(0.3):
            return ""
        return r.g.choice(names[kind]) if names[kind] else None
    if kind in ("ActivityTags", "Rooms", "RealRooms"):
        least = 2 if kind == "ActivityTags" else 1
        return r.some(names[kind], least, 4) if len(names[kind]) >= least else None
    if kind == "Day":
        return r.g.randrange(days)
    if kind == "Hour":
        return r.g.randrange(hours)
    if kind == "IntervalStart":
        return r.g.randrange(hours)
    if kind == "IntervalEnd":
        return r.g.randint(0, hours)
    if kind == "RealIntervalStart":
        return r.g.randrange(2 * hours)
    if kind == "RealIntervalEnd":
        return r.g.randint(0, 2 * hours)
    if kind == "Slot":
        return slot()
    if kind == "Slots":
        return sorted(set(slot() for _ in range(r.g.randint(1, 5))))
    if kind == "SlotSets":
        return [sorted(set(slot() for _ in range(r.g.randint(1, 4)))) for _ in range(r.g.randint(1, 3))]
    raise ValueError("no values for " + kind)


def weight(r, c):
    if c["name"] in ("BasicCompulsoryTime", "BasicCompulsorySpace") or not c["any_weight"] or r.chance(0.2):
        return 100.0
    return r.g.choice((0.0, 50.0, 99.5, r.g.randint(0, 100000000) / 1000000))


def constraint(r, c, rules, sets, ids):
    values = {}
    for f in c["fields"]:
        v = value(r, f, rules, sets, ids)
        if v is None:
            return None
        values[f["name"]] = v
    return {"type": c["name"], "weight": weight(r, c), "active": r.chance(0.85), "comments": r.text(), "values": values}


def fits(rules):
    """Whether model.py reads it with no message, and writes it back the same."""
    text = rules.write()
    x = model.Reader(text.encode())
    try:
        again = x.read()
    except model.Fail:
        return False
    return again is not None and not x.messages and again.write() == text


def make(seed, tries, percent=False):
    r = Random(seed, percent)
    for _ in range(50):
        rules, sets, ids = base(r)
        if fits(rules):
            break
        tries["base"] += 1
    else:
        raise SystemExit("seed %d: no base that fits; the generator is wrong" % seed)
    types = list(model.TYPES.values())
    for _ in range(r.g.randint(0, 25)):
        c = r.g.choice(types)
        for _ in range(5):
            made = constraint(r, c, rules, sets, ids)
            if made is None:
                tries["nothing to name"] += 1
                break
            into = rules.space if c["space"] else rules.time
            into.append(made)
            if fits(rules):
                tries["constraints"] += 1
                break
            into.pop()
            tries["made again"] += 1
    return rules.write()


def main():
    work, count = pathlib.Path(sys.argv[1]).resolve(), int(sys.argv[2])
    numbers = [a for a in sys.argv[3:] if not a.startswith("--")]
    seed, percent = int(numbers[0]) if numbers else 1, "--percent" in sys.argv
    source, out = work / "in", work / "out"
    for d in (source, out):
        d.mkdir(parents=True, exist_ok=True)
        for f in d.iterdir():
            if f.is_file():
                f.unlink()
    tries = {"base": 0, "constraints": 0, "made again": 0, "nothing to name": 0}
    for i in range(count):
        (source / ("random-%d.fet" % i)).write_bytes(make(seed * 1000003 + i, tries, percent).encode())
    print("made %d files: %s" % (count, ", ".join("%s %d" % kv for kv in tries.items())), flush=True)
    subprocess.run(["docker", "run", "--rm", "--network", "none", "--cpus", "2", "-v", "%s:/in:ro" % source, "-v", "%s:/out" % out, IMAGE, "/in", "/out", "text"], check=True)
    same = 0
    for f in sorted(source.glob("*.fet")):
        status = (out / (f.stem + ".status")).read_text().strip()
        written = out / (f.stem + ".fet")
        if status == "exit 0" and written.exists() and written.read_bytes() == f.read_bytes():
            same += 1
        else:
            print("the original doesn't give back %s: %s" % (f.name, status))
    print("the original gives back %d of %d files as they were" % (same, count))
    sys.exit(same != count)


if __name__ == "__main__":
    main()

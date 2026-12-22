#!/usr/bin/env python3
"""Makes test files for same_search.py: FET's examples with a few random extra constraints, mostly of types that no example has.

  python3 oracle/bench/random_cases.py FOLDER COUNT [SEED]

It adds 2 to 9 constraints to an example, and activity tags, buildings and rooms where the constraints need some. Many of the files
are impossible, and FET refuses those at once or completes no step, so more files are needed than comparisons.
Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0."""
import collections, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "schema"))
sys.dont_write_bytecode = True
import model  # noqa: E402
import random_rules  # noqa: E402

EXAMPLES = ROOT / "upstream" / "fet-7.14.0" / "examples"
SIZES = range(20_000, 700_000)
CONSTRAINTS = [t for t in model.TYPES.values() if re.match("Students|Teacher|Room|Building|Activit", t["name"])]
any_value = random_rules.value


def mild_value(r, f, rules, sets, ids):
    """Limits from the upper half most of the time, so that more of the files can be solved."""
    if f["kind"] != "Int":
        return any_value(r, f, rules, sets, ids)
    least = random_rules.bound(f.get("min"), rules, 0)
    most = max(least, random_rules.bound(f.get("max"), rules, least + 10))
    return r.g.randint(least if r.chance(0.35) else (least + most) // 2, most)


random_rules.value = mild_value


def students_names(sets):
    for s in sets:
        yield s["Name"]
        yield from students_names(s.get("Below", []))


def read(path):
    try:
        return model.Reader(path.read_bytes()).read()
    except model.Fail:
        return None


def add(rules, kind, made):
    (rules.space if kind["space"] else rules.time).append(made)


def add_tags(r, rules):
    while len(rules.tags) < 3:
        d = random_rules.entity(r, "t")
        d["Printable"] = True
        rules.tags[d["Name"]] = d
    if r.chance(0.6):
        for a in rules.activities.values():
            if not a["Activity_Tag"] and r.chance(0.6):
                a["Activity_Tag"] = [r.g.choice(list(rules.tags))]


def add_rooms(r, rules, sets, ids):
    for _ in range(r.g.randint(15, 40)):
        d = random_rules.entity(r, "R")
        d.update(Building="", Capacity=30000, Virtual=False, Sets=[])
        rules.rooms[d["Name"]] = d
    kind = model.TYPES["ActivityPreferredRooms"]
    field = {f["kind"]: f["name"] for f in kind["fields"]}
    for i in ids:
        if r.chance(0.6):
            made = random_rules.constraint(r, kind, rules, sets, ids)
            made.update(active=True, weight=100.0)
            made["values"][field["ActivityId"]] = i
            made["values"][field["Rooms"]] = r.g.sample(list(rules.rooms), r.g.randint(4, 15))
            add(rules, kind, made)


def add_buildings(r, rules):
    for _ in range(3):
        d = random_rules.entity(r, "B")
        rules.buildings[d["Name"]] = d
    for d in rules.rooms.values():
        if not d["Virtual"]:
            d["Building"] = r.g.choice(list(rules.buildings))


def add_constraints(r, rules, sets, ids):
    kinds = [t for t in CONSTRAINTS if rules.mode in t["modes"]]
    if rules.mode == "Mornings_Afternoons" and r.chance(0.5):
        kinds = [t for t in kinds if "Official" not in t["modes"]]
    if r.chance(0.5):
        kinds = [t for t in kinds if re.search("Change|Gaps|Hours|Interval|Afternoon|Span", t["name"])]
    for _ in range(r.g.randint(2, 9)):
        kind = r.g.choice(kinds)
        made = random_rules.constraint(r, kind, rules, sets, ids)
        if made is not None:
            made["active"] = True
            made["weight"] = 100.0 if made["weight"] == 100.0 or r.chance(0.6) else r.g.choice((99.5, 95.0, 70.0))
            add(rules, kind, made)


def make(r, examples):
    modes = sorted(examples)
    mode = r.g.choices(modes, [{"Official": 4, "Mornings_Afternoons": 6}.get(m, 2) for m in modes])[0]
    rules = read(r.g.choice(examples[mode]))
    if rules is None:
        return None
    ids, sets = list(rules.activities), list(dict.fromkeys(students_names(rules.years)))
    add_tags(r, rules)
    if r.chance(0.6):
        if len(rules.rooms) < 5:
            add_rooms(r, rules, sets, ids)
        add_buildings(r, rules)
    add_constraints(r, rules, sets, ids)
    return rules.write()


def main():
    out, count, seed = pathlib.Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 1
    out.mkdir(parents=True, exist_ok=True)
    examples = collections.defaultdict(list)
    for path in sorted(EXAMPLES.rglob("*.fet")):
        if path.stat().st_size in SIZES:
            m = re.search(rb"<Mode>([^<]*)", path.read_bytes()[:3000])
            examples[m[1].decode() if m else "Official"].append(path)
    made = tried = 0
    while made < count:
        tried += 1
        text = make(random_rules.Random(seed * 1000003 + tried, False), examples)
        if text is not None:
            made += 1
            (out / ("random-%d-%d.fet" % (seed, made))).write_text(text, encoding="utf-8", newline="")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Picks about 40 varied solved cases that together cover as many constraint types as possible, keeps their
main output files compressed under golden/cases/<id>/, and writes golden/coverage.json.

Run after `run.sh run` and before `run.sh manifest`. Standard library only.
  golden_select.py [--count 40] [--max-seconds 30]
"""
import argparse, glob, gzip, json, os, re, sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import run as runmod  # noqa: E402

SRC = os.path.join(ROOT, "upstream", "fet-7.14.0", "src", "engine")
KEEP = [  # files kept in full (relative to the run folder), compressed
    "out/timetables/{stem}/{stem}_activities.xml",
    "out/timetables/{stem}/{stem}_soft_conflicts.txt",
    "out/logs/initial_order.txt",
    "out/timetables/{stem}/{stem}_random_seed_before.txt",
    "out/timetables/{stem}/{stem}_random_seed_after.txt",
    "out/timetables/{stem}/{stem}_data_and_timetable.fet",
]


def all_types():
    t, s = [], []
    for fn, lst in (("timeconstraint.h", t), ("spaceconstraint.h", s)):
        for line in open(os.path.join(SRC, fn), encoding="utf-8", errors="replace"):
            m = re.match(r"class (Constraint\w+)\s*:\s*public (Time|Space)Constraint", line)
            if m:
                lst.append(m.group(1))
    return t, s


def active_types(path):
    """Constraint element names with <Active>true</Active> (or no Active element) in a .fet file; None if unreadable."""
    try:
        root = ET.parse(path).getroot()
    except Exception:
        return None
    found = set()
    for lst in root.iter():
        if lst.tag in ("Time_Constraints_List", "Space_Constraints_List"):
            for c in lst:
                if not c.tag.startswith("Constraint"):
                    continue
                act = c.find("Active")
                if act is not None and (act.text or "").strip().lower() == "false":
                    continue
                found.add(c.tag)
    return found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=40)
    ap.add_argument("--max-seconds", type=float, default=30.0)
    a = ap.parse_args()
    time_types, space_types = all_types()
    known = set(time_types) | set(space_types)
    tag = runmod.tag_of("A", "default", 1)
    rows = []
    for f in runmod.example_files():
        if f.startswith("cases/"):
            continue  # hand-made cases are reported separately
        cid = runmod.case_id(f)
        p = os.path.join(runmod.WORK, cid, tag, "result.json")
        if not os.path.isfile(p):
            continue
        r = json.load(open(p))
        types = active_types(runmod.source_path(f))
        rows.append({"id": cid, "file": f, "outcome": r["outcome"], "wall": r["wall_seconds"], "types": types})
    solved = [r for r in rows if r["outcome"] == "solved" and r["types"] is not None and r["wall"] <= a.max_seconds]
    # types seen in any readable example, solved or not
    seen_anywhere = {}
    for r in rows:
        for t in (r["types"] or []):
            seen_anywhere.setdefault(t, []).append((r["id"], r["outcome"]))
    chosen, covered = [], set()
    pool = list(solved)
    # greedy: most new types first; ties: faster, then name (so the choice is reproducible)
    while pool and len(chosen) < a.count:
        pool.sort(key=lambda r: (-len((r["types"] - covered) & known), r["wall"], r["id"]))
        best = pool.pop(0)
        if not ((best["types"] - covered) & known) and len(chosen) >= 1:
            # nothing new left: fill with variety, favouring a different top folder than already chosen
            tops = {c["file"].split("/")[0] for c in chosen}
            fresh = [r for r in [best] + pool if r["file"].split("/")[0] not in tops]
            if fresh:
                best = fresh[0]
                pool = [r for r in pool if r is not best]
        chosen.append(best)
        covered |= best["types"]
    out_cases = os.path.join(runmod.GOLDEN, "cases")
    os.makedirs(out_cases, exist_ok=True)
    kept = []
    for r in chosen:
        run_dir = os.path.join(runmod.WORK, r["id"], tag)
        stem = os.path.basename(r["file"])[:-4]
        d = os.path.join(out_cases, r["id"])
        os.makedirs(d, exist_ok=True)
        for pat in KEEP:
            rel = pat.format(stem=stem)
            src = os.path.join(run_dir, rel)
            if not os.path.isfile(src):
                continue
            data = open(src, "rb").read()
            data = runmod.normalize.normalize(rel, data)
            with gzip.GzipFile(os.path.join(d, rel.replace("/", "__") + ".gz"), "wb", mtime=0) as g:
                g.write(data)
        kept.append(r["id"])
    cov = {
        "chosen": [{"id": r["id"], "file": r["file"], "new_types": sorted((r["types"] & known))} for r in chosen],
        "time_types_total": len(time_types), "space_types_total": len(space_types),
        "covered_by_chosen": sorted(covered & known),
        "not_covered_by_chosen_but_in_an_example": {
            t: seen_anywhere[t] for t in sorted((set(seen_anywhere) & known) - covered)},
        "in_no_example_at_all": sorted(known - set(seen_anywhere)),
        "names_in_examples_not_in_source": sorted(set(seen_anywhere) - known),
    }
    with open(os.path.join(runmod.GOLDEN, "coverage.json"), "w") as fh:
        json.dump(cov, fh, indent=1, sort_keys=True)
    print("chosen %d, covering %d of %d types; %d types in no example" % (
        len(chosen), len(covered & known), len(known), len(cov["in_no_example_at_all"])))


if __name__ == "__main__":
    main()

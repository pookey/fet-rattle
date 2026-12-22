#!/usr/bin/env python3
"""The app's check beside FET: is this timetable impossible, and why? The app's worker runs it (app/src/engine/possible.ts).

  why.py FILE.fet --fet FET-CL [--prove 20] [--explain 60]

Prints JSON lines. First {"stage": "proved"} as soon as there is a proof, then one result:
  {"outcome": "impossible", "rules": [{"part": "time" or "space", "index": N, "type": T}, ...], "activities": [ids], "smallest": bool}
      index counts the constraints of that part in the file, from 0. smallest: every rule and activity listed is needed.
  {"outcome": "unknown"}                   no proof in the time given. The timetable may be possible or not
  {"outcome": "unsupported", "why": ...}   the file uses something that solve.py doesn't model
  {"outcome": "disagreed"}                 FET found a timetable for the reason alone, so the reason is wrong, and so may the proof be

The last one is an independent check of every claim: FET gets the file with only the rules and activities of the reason switched on.
If the reason is right it can't place them. FET not finding a timetable is no proof either, but a small file that is possible takes it no time.

Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

import explain as E
from problem import Problem, Unsupported

PARTS = {"time": "Time_Constraints_List", "space": "Space_Constraints_List"}


def switch(e, on):
    a = e.find("Active")
    if a is None:
        a = ET.SubElement(e, "Active")
    a.text = "true" if on else "false"


def fet_places(p, rules, activities, fet, seconds=3):
    """Whether FET finds a timetable for these activities under these rules (elements) alone. Changes p.root."""
    keep = {id(e) for e in rules}
    for part in PARTS.values():
        for e in p.root.find(part):
            if e.tag[10:] not in E.ALWAYS:
                switch(e, id(e) in keep)
    for a in p.root.find("Activities_List").findall("Activity"):
        switch(a, int(a.findtext("Id")) in activities)
    with tempfile.TemporaryDirectory(prefix="reason-") as d:
        ET.ElementTree(p.root).write(d + "/reason.fet", encoding="utf-8", xml_declaration=True)
        r = subprocess.run([fet, "--inputfile=" + d + "/reason.fet", "--outputdir=" + d + "/out", "--timelimitseconds=%d" % seconds,
                            "--htmllevel=0"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd=d, timeout=seconds + 30)
        return "Generation successful" in r.stdout.decode("utf-8", "replace")


def say(**what):
    print(json.dumps(what), flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("--fet", required=True)
    ap.add_argument("--prove", type=float, default=20)
    ap.add_argument("--explain", type=float, default=60)
    a = ap.parse_args()
    try:                                                                           # if memory runs out, Linux ends this and not FET
        with open("/proc/self/oom_score_adj", "w") as f:
            f.write("1000")
    except OSError:
        pass
    try:
        p = Problem(a.file)
        r = E.explain(p, a.prove, 1, a.explain, lambda: say(stage="proved"))
    except Unsupported as e:
        return say(outcome="unsupported", why=str(e))
    if r is None:
        return say(outcome="unknown")
    where = {id(e): (part, n) for part, tag in PARTS.items() for n, e in enumerate(p.root.find(tag))}
    chosen = [(p.time + p.space)[n] for n in r["constraints"]]
    # The rules that explain.py always keeps, such as the one that nobody is in two places at once, can't be changed, so they aren't listed.
    rules = [dict(zip(("part", "index"), where[id(e)]), type=k) for k, _, e in chosen]
    if fet_places(p, [e for _, _, e in chosen], set(r["activities"]), a.fet):
        return say(outcome="disagreed", rules=rules, activities=r["activities"])
    say(outcome="impossible", rules=rules, activities=r["activities"], smallest=r["smallest_sure"])


if __name__ == "__main__":
    sys.exit(main())

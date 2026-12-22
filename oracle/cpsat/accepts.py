#!/usr/bin/env python3
"""The other direction of check.py: does solve.py's model accept a timetable that FET made? If not, the model asks too much. Research prototype.

  accepts.py FILE.fet FET-OUTPUT-FOLDER [--explain]
"""
import glob
import json
import sys
import xml.etree.ElementTree as ET

from problem import Problem
from solve import Builder, solve


def fets_times(p, out):
    """{activity: (day, hour)} from FET's *_activities.xml."""
    return {i: t for i, (t, _) in fets_timetable(p, out).items()}


def fets_timetable(p, out):
    """{activity: ((day, hour), room or None)}"""
    f = [x for x in glob.glob(out + "/**/*activities.xml", recursive=True)]
    got = {}
    for a in ET.parse(f[0]).getroot().findall("Activity"):
        if a.findtext("Day") and a.findtext("Hour"):
            got[int(a.findtext("Id"))] = ((p.dayno[a.findtext("Day")], p.hourno[a.findtext("Hour")]), a.findtext("Room") or None)
    return got


def wrong_rooms(p, got):
    """Activities whose room in FET's timetable the model wouldn't allow."""
    b = Builder(p, soft=False)
    return [(i, r) for i, (_, r) in got.items() if r not in b.option.get(i, {None: 0})]


def main():
    path, out = sys.argv[1:3]
    p = Problem(path)
    fix = fets_times(p, out)
    r = solve(path, 60, 2, fix=fix)
    bad = wrong_rooms(p, fets_timetable(p, out))
    print(json.dumps({"accepted": r["outcome"], "activities": len(fix), "rooms_refused": bad[:10]}))
    if r["outcome"] == "impossible" and "--explain" in sys.argv:
        kinds = sorted({k for k, _, _ in p.time + p.space})
        for k in kinds:                                                # which kind of constraint, left out, makes it acceptable
            import solve as S
            real = S.Problem

            def without(path, k=k):
                q = real(path)
                q.time, q.space = [c for c in q.time if c[0] != k], [c for c in q.space if c[0] != k]
                return q
            S.Problem = without
            try:
                if solve(path, 60, 2, fix=fix)["outcome"] == "solved":
                    print("refused because of", k)
            finally:
                S.Problem = real
    return 0 if r["outcome"] == "solved" and not bad else 1


if __name__ == "__main__":
    sys.exit(main())

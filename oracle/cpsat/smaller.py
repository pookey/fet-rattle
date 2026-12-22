#!/usr/bin/env python3
"""Checks what explain.py relies on: taking lessons away never makes a solvable timetable impossible. Research prototype.

  smaller.py [--seconds 100] [--part 0/4]

For FET's own examples that FET solves: no lessons at all, the lessons of four teachers or classes, and a random half of all lessons. FET's
timetable without the other lessons solves each of them, so "impossible" is a fault in solve.py or explain.py. Prints each one.
"""
import argparse
import json
import os
import random
import sys
import time

import explain
from problem import Problem, Unsupported

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seconds", type=float, default=100)
    ap.add_argument("--part", default="0/1", help="I/N: every Nth example from the Ith on, to run several at once")
    a = ap.parse_args()
    i, n = map(int, a.part.split("/"))
    cases = [c for c in json.load(open(ROOT + "/oracle/golden/manifest.json"))["cases"] if c["outcome"] == "solved" and not c["id"].startswith("cases__")]
    t0, tests, files, wrong = time.monotonic(), 0, 0, 0
    for c in cases[i::n]:
        if time.monotonic() - t0 > a.seconds:
            break
        rng = random.Random(c["id"])
        try:
            p = Problem(ROOT + "/upstream/fet-7.14.1/examples/" + c["file"])
            if len(p.acts) > 600:                                                  # the large ones are slow and add little
                continue
            people = [set(v) for v in [*p.of_teacher.values(), *p.of_sub.values()] if v]
            for ids in [set(), *rng.sample(people, min(4, len(people))), set(rng.sample(sorted(p.acts), len(p.acts) // 2))]:
                tests += 1
                if explain.impossible(p, None, ids, 2, 1):
                    wrong += 1
                    print("WRONG", c["id"], len(ids), "lessons")
        except Unsupported:
            continue
        files += 1
    print("%d files, %d tests, %d wrong" % (files, tests, wrong))
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())

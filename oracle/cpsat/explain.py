#!/usr/bin/env python3
"""Why is a timetable impossible? Research prototype.

  explain.py FILE.fet [--limit 60]

First proves that no timetable exists, then takes constraints and activities away for as long as it stays impossible. What is left is a small
reason: without any one part of it there would be no proof ("smallest_sure"; false if some test ran out of time).
Taking an activity away must never make the rest harder, so a rule that needs lessons (a minimum, or no gaps) counts only while all of its
lessons are still there. Constraints under 100% count only where FET has a rule that holds at any weight, such as no more than two lessons of a set in one day.
"""
import argparse
import json
import sys
import time

import problem
import solve as S

ALWAYS = {"BasicCompulsoryTime", "BasicCompulsorySpace"}


class Reduced(problem.Problem):
    """The problem with only some of its constraints (by position) and activities."""
    keep = None         # set of positions in time + space, or None for all
    only = None         # set of activity ids, or None for all

    def __init__(self, full):
        self.__dict__.update(full.__dict__)
        self.full = full
        both = [("t", c) for c in full.time] + [("s", c) for c in full.space]
        if self.keep is not None:
            both = [x for n, x in enumerate(both) if n in self.keep or x[1][0] in ALWAYS]
        self.time, self.space = [c for q, c in both if q == "t"], [c for q, c in both if q == "s"]
        if self.only is not None:
            self.gone = frozenset(full.acts) - self.only
            self.acts = {i: a for i, a in full.acts.items() if i in self.only}
            self.of_teacher = {t: [i for i in v if i in self.only] for t, v in full.of_teacher.items()}
            self.of_sub = {t: [i for i in v if i in self.only] for t, v in full.of_sub.items()}

    def all_of(self, who):
        return self.full.all_of(who)


def impossible(full, keep, only, limit, workers=4):
    Reduced.keep, Reduced.only = keep, only
    p = Reduced(full)
    b = S.Builder(p, soft=False)
    s = S.cp_model.CpSolver()
    s.parameters.num_workers, s.parameters.max_time_in_seconds = workers, limit
    st = s.solve(b.m)
    return {S.cp_model.INFEASIBLE: True, S.cp_model.UNKNOWN: None}.get(st, False)


def shrink(items, test):
    """Drops blocks, large ones first, while test(rest) stays True."""
    items, size, unsure = list(items), max(1, len(items) // 2), False
    while True:
        i = 0
        while i < len(items):
            rest = items[:i] + items[i + size:]
            r = test(set(rest))
            if r:
                items = rest
            else:
                unsure |= r is None
                i += size
        if size == 1:
            return items, unsure
        size = max(1, size // 2)


def explain(full, limit=60, workers=1, budget=120, proved=None):
    """None if a timetable exists or can't be ruled out, else {"proof_s", "constraints": [positions], "activities": [ids], ...}.
    proved is called as soon as the proof is there. One teacher's or class's lessons are tried first: a clash is usually there, and small sets are quick to shrink."""
    t0 = time.monotonic()
    r = impossible(full, None, None, limit, workers)
    first = time.monotonic() - t0
    if not r:
        return None
    if proved:
        proved()
    both = full.time + full.space
    hard = [n for n, (k, w, _) in enumerate(both) if k not in ALWAYS]
    people = sorted({frozenset(v) for v in [*full.of_teacher.values(), *full.of_sub.values()] if v}, key=lambda v: (len(v), sorted(v)))
    acts, each, who = set(full.acts), max(1.0, min(10.0, 3 * first)), "several people"
    for ids in people:
        if time.monotonic() - t0 > budget / 2:
            break
        if impossible(full, None, set(ids), 1, workers):
            acts, each, who = set(ids), 1.0, "one person or class"
            break
    test = lambda ns, ids: impossible(full, set(ns), set(ids), each if time.monotonic() - t0 < budget else 0.01, workers)   # noqa: E731
    kinds, u0 = shrink(sorted({both[n][0] for n in hard}), lambda ks: test([n for n in hard if both[n][0] in ks], acts))
    keep, u1 = shrink([n for n in hard if both[n][0] in kinds], lambda ns: test(ns, acts))
    acts, u2 = shrink(sorted(acts), lambda ids: test(keep, ids))
    keep, u3 = shrink(keep, lambda ns: test(ns, acts))
    return {"proof_s": round(first, 2), "explain_s": round(time.monotonic() - t0, 2), "where": who, "smallest_sure": not (u0 or u1 or u2 or u3),
            "constraints": keep, "activities": acts}


def words(full, n):
    """One constraint in short. Slots are counted, not listed."""
    k, w, e = (full.time + full.space)[n]
    text = ["%s=%s" % (x.tag, x.text) for x in e if len(x) == 0 and x.text and x.tag not in ("Active", "Weight_Percentage", "Activity_Id")]
    ids = [x.text for x in e.findall("Activity_Id")]
    return "%s %g%%: %s%s" % (k, w, "; ".join(text), "; activities " + ", ".join(ids) if ids else "")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("--limit", type=float, default=60)
    ap.add_argument("--workers", type=int, default=1)
    a = ap.parse_args()
    full = problem.Problem(a.file)
    r = explain(full, a.limit, a.workers)
    if r is None:
        print("no proof that it is impossible")
        return 1
    print(json.dumps({k: v for k, v in r.items() if k not in ("constraints", "activities")}))
    for n in r["constraints"]:
        print(" ", words(full, n))
    for i in r["activities"]:
        x = full.acts[i]
        print("  activity %d: %s, teachers %s, students %s, %d h" % (i, x.subject, x.teachers, x.students, x.dur))
    return 0


if __name__ == "__main__":
    sys.exit(main())

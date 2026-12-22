#!/usr/bin/env python3
"""Makes timetables that are impossible for a known reason, and sees who notices. Research prototype.

  impossible.py --fet FET-CL --out RESULTS.jsonl [--files 10] [--limit 30] [--workers 4]

From FET's own examples that it solves, each changed in one way:
  days      a teacher of one set of n lessons that must be on different days is left with n - 1 days
  shared    two teachers of one class need h hours with it between them, and are both left with the same h - 1 hours. Each alone would fit
  shared3   the same with three teachers
FET notices if it refuses the file or says that it is impossible. solve.py notices if it proves it. explain.py then gives the reason.
"""
import argparse
import itertools
import json
import os
import random
import sys
import tempfile
import time
import xml.etree.ElementTree as ET

import explain
import hybrid as H
import solve as S
from check import sub
from problem import Problem, Unsupported

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")


def shut(p, teacher, keep):
    """Adds that the teacher is there at the slots in keep only."""
    c = ET.SubElement(p.root.find("Time_Constraints_List"), "ConstraintTeacherNotAvailableTimes")
    sub(c, "Weight_Percentage", 100)
    sub(c, "Teacher", teacher)
    away = [(d, h) for d in range(p.D) for h in range(p.H) if (d, h) not in keep]
    sub(c, "Number_of_Not_Available_Times", len(away))
    for d, h in away:
        x = ET.SubElement(c, "Not_Available_Time")
        sub(x, "Day", p.days[d])
        sub(x, "Hour", p.hours[h])
    sub(c, "Active", "true")
    sub(c, "Comments", "")


def there(p, teacher):
    """The teacher's slots that the file leaves open. FET takes only one not-available constraint a teacher, so the old one goes."""
    open_ = {(d, h) for d in range(p.D) for h in range(p.H)}
    part = p.root.find("Time_Constraints_List")
    for c in part.findall("ConstraintTeacherNotAvailableTimes"):
        if c.findtext("Teacher") == teacher and (c.findtext("Active") or "true") == "true":
            open_ -= p.slots(c, "Not_Available_Time")
            part.remove(c)
    for c in part.findall("ConstraintBreakTimes"):
        open_ -= p.slots(c, "Break_Time")
    return open_


def spoil(p, how, rng):
    """Changes p.root. Returns a description, or None if the file has nothing suitable."""
    if how == "days":
        sets = []
        for k, w, e in p.time:
            ids = p.ids(e) if k == "MinDaysBetweenActivities" and w >= 100 else []
            both = set.intersection(*[set(p.acts[i].teachers) for i in ids]) if ids else ()
            if 3 <= len(ids) <= p.D and both:
                sets.append((ids, sorted(both)[0]))
        rng.shuffle(sets)
        for ids, t in sets:
            days = sorted(rng.sample(range(p.D), len(ids) - 1))
            hours = sum(p.acts[i].dur for i in p.of_teacher[t])
            keep = {s for s in there(p, t) if s[0] in days}
            if len(keep) >= hours + 2:                                             # else FET sees at once that the hours don't fit
                shut(p, t, keep)
                return "%s: %d lessons on different days, there on %d" % (t, len(ids), len(days))
            return None
        return None
    n = 2 if how == "shared" else 3
    options = []
    for s, ids in p.of_sub.items():
        ts = {}
        for i in ids:
            a = p.acts[i]
            if len(a.teachers) == 1 and len(p.of_teacher[a.teachers[0]]) <= 14:
                ts.setdefault(a.teachers[0], []).append(i)
        # Teachers all of whose lessons are with this class, so that the change can't be impossible in a simpler way.
        ts = {t: sum(p.acts[i].dur for i in v) for t, v in ts.items() if len(v) == len(p.of_teacher[t])}
        options += [(s, c, sum(ts[t] for t in c)) for c in itertools.combinations(sorted(ts), n) if sum(ts[t] for t in c) >= n + 2]
    options.sort(key=str)
    rng.shuffle(options)
    for s, c, need in options:
        common = set.intersection(*[there(p, t) for t in c])
        if len(common) < need - 1:
            return None
        keep = set(rng.sample(sorted(common), need - 1))
        for t in c:
            shut(p, t, keep)
        return "%s: %d hours with %s, there at the same %d" % (", ".join(c), need, s[1], need - 1)
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fet", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--files", type=int, default=10, help="for each kind")
    ap.add_argument("--limit", type=float, default=30)
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    cases = [c for c in json.load(open(ROOT + "/oracle/golden/manifest.json"))["cases"]
             if c["outcome"] == "solved" and c["wall_seconds"] < 60 and not c["id"].startswith("cases__")]
    with open(a.out, "w") as out:
        for how in ("days", "shared", "shared3"):
            rng, n = random.Random(how), 0
            order = list(cases)
            rng.shuffle(order)
            for c in order:
                if n == a.files:
                    break
                try:
                    p = Problem(ROOT + "/upstream/fet-7.14.0/examples/" + c["file"])
                    S.Builder(p, soft=False)
                except Unsupported:
                    continue
                what = spoil(p, how, rng)
                if not what:
                    continue
                n += 1
                with tempfile.TemporaryDirectory(prefix="impossible-") as d:
                    f = d + "/x.fet"
                    ET.ElementTree(p.root).write(f, encoding="utf-8", xml_declaration=True)
                    t0 = time.monotonic()
                    runs = [H.Fet(a.fet, f, a.limit, rng) for _ in range(a.workers)]
                    while any(r.p.poll() is None for r in runs) and time.monotonic() - t0 < a.limit + 5:
                        time.sleep(0.05)
                    text, took = runs[0].text(), round(time.monotonic() - t0, 2)
                    fet = ("SOLVED" if any("Generation successful" in r.text() for r in runs) else
                           "no answer" if "Time exceeded" in text else "noticed: " + " ".join(text.split())[-300:])
                    for r in runs:
                        r.close()
                    s = S.solve(f, a.limit, a.workers)
                    e = explain.explain(Problem(f), a.limit) if s["outcome"] == "impossible" else None
                row = {"kind": how, "id": c["id"], "what": what, "fet": fet, "fet_s": took, "solver": s["outcome"], "solver_s": s["seconds"]}
                if e:
                    row.update(explain_s=e["explain_s"], reason_constraints=len(e["constraints"]), reason_activities=len(e["activities"]))
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
                out.flush()


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Compares ways to find a timetable, each with the same number of processors and the same time. Research prototype.

  compare.py --fet FET-CL --out RESULTS.jsonl [--methods fet hybrid cpsat race] [--limit 60] [--workers 4] [--seeds 1] [--cases ID-PART ...]

  fet      that many runs of fet-cl at once with different seeds; the first to finish wins
  hybrid   hybrid.py
  cpsat    solve.py, with that many workers, soft constraints left out
  race     fet with half of the processors and cpsat with the other half, side by side; the first to finish wins
One case at a time, so leave the machine idle. Every timetable that hybrid or cpsat finds is confirmed by FET (check.py), and that time isn't
counted. "soft" is FET's own conflicts total for the timetable. Cases already in RESULTS.jsonl are skipped.
Without --cases: the golden cases in the Official and Terms modes that took the recorded run of FET at least --slow seconds, or timed out.
"""
import argparse
import json
import os
import random
import subprocess
import sys
import tempfile
import time

import check
import hybrid as H
import solve as S
from problem import Problem, Unsupported

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")


def fet_race(path, fet, limit, workers, seed):
    rng, t0 = random.Random(seed), time.monotonic()
    runs = [H.Fet(fet, path, limit, rng) for _ in range(workers)]
    try:
        while time.monotonic() - t0 < limit + 5:
            for f in runs:
                if f.p.poll() is not None and "Generation successful" in f.text():
                    s = round(time.monotonic() - t0, 2)
                    return {"outcome": "solved", "seconds": s, "soft": check.soft_total(f.d + "/out")}
            if all(f.p.poll() is not None for f in runs):
                break
            time.sleep(0.05)
        return {"outcome": "unknown", "seconds": round(time.monotonic() - t0, 2)}
    finally:
        for f in runs:
            f.close()


def race(path, fet, limit, workers, seed):
    rng, t0, half = random.Random(seed), time.monotonic(), workers // 2
    with tempfile.TemporaryDirectory(prefix="race-") as d:
        out = d + "/times.json"
        runs = [H.Fet(fet, path, limit, rng) for _ in range(workers - half)]
        solver = subprocess.Popen([sys.executable, os.path.join(os.path.dirname(os.path.abspath(S.__file__)), "solve.py"), path, "--limit", str(limit),
                                   "--workers", str(half), "--seed", str(seed), "--out", out], stdout=subprocess.PIPE, text=True)
        answer = None
        try:
            while time.monotonic() - t0 < limit + 5:
                took = round(time.monotonic() - t0, 2)
                for f in runs:
                    if f.p.poll() is not None and "Generation successful" in f.text():
                        return {"outcome": "solved", "by": "fet", "seconds": took, "soft": check.soft_total(f.d + "/out")}
                if answer is None and solver.poll() is not None:
                    answer = json.loads(solver.stdout.read().splitlines()[-1])
                    if answer["outcome"] == "impossible":
                        return {"outcome": "impossible", "by": "cpsat", "seconds": took}
                    if answer["outcome"] == "solved":
                        return {"outcome": "solved", "by": "cpsat", "seconds": took, "placed": {int(k): v for k, v in json.load(open(out)).items()}}
                if answer is not None and all(f.p.poll() is not None for f in runs):
                    break
                time.sleep(0.05)
            return {"outcome": "unknown", "seconds": round(time.monotonic() - t0, 2)}
        finally:
            solver.kill()
            solver.wait()
            for f in runs:
                f.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fet", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--methods", nargs="+", default=["fet", "hybrid", "cpsat"])
    ap.add_argument("--limit", type=float, default=60)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--seeds", type=int, nargs="+", default=[1])
    ap.add_argument("--slow", type=float, default=10)
    ap.add_argument("--start", type=float, default=8)
    ap.add_argument("--cases", nargs="+")
    a = ap.parse_args()
    cases = [c for c in json.load(open(ROOT + "/oracle/golden/manifest.json"))["cases"] if not c["id"].startswith("cases__")]
    if a.cases:
        cases = [c for c in cases if any(x in c["id"] for x in a.cases)]
    else:
        cases = [c for c in cases if c["outcome"] == "timed out" or c["wall_seconds"] >= a.slow]
    done = {(r["id"], r["method"], r["seed"]) for r in map(json.loads, open(a.out))} if os.path.exists(a.out) else set()
    with open(a.out, "a") as out:
        for seed in a.seeds:
            for c in cases:
                path = ROOT + "/upstream/fet-7.14.0/examples/" + c["file"]
                try:
                    S.Builder(Problem(path), soft=False)
                except Unsupported:
                    continue
                for how in a.methods:
                    if (c["id"], how, seed) in done:
                        continue
                    if how == "fet":
                        r = fet_race(path, a.fet, a.limit, a.workers, seed)
                    elif how == "hybrid":
                        r = H.hybrid(path, a.fet, a.limit, a.start, a.workers, seed)
                    elif how == "race":
                        r = race(path, a.fet, a.limit, a.workers, seed)
                    else:
                        r = S.solve(path, a.limit, a.workers, seed)
                    placed = r.pop("placed", None)
                    if placed:
                        v = check.check(path, placed, a.fet, 60)
                        r["valid"], r["soft"] = v["valid"], v["soft"]
                        if not v["valid"]:
                            r["message"] = v["message"][-400:]
                    r.update(id=c["id"], method=how, seed=seed, limit=a.limit, recorded=c["outcome"], recorded_s=c["wall_seconds"])
                    out.write(json.dumps(r) + "\n")
                    out.flush()


if __name__ == "__main__":
    sys.exit(main())

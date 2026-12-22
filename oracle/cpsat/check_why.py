#!/usr/bin/env python3
"""Tests why.py, the app's check, on examples whose answer is known.

  check_why.py --fet FET-CL [--prove 10] [--jobs 4] [--files 8]

  possible     every example that FET solves (oracle/golden): why.py must never say impossible
  impossible   examples spoiled by impossible.py: it should say impossible, and never disagreed
Prints each wrong answer, and what the answers were.
"""
import argparse
import json
import os
import random
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import impossible as I
from problem import Problem, Unsupported

HERE = os.path.dirname(os.path.abspath(__file__))


def ask(path, a):
    r = subprocess.run([sys.executable, HERE + "/why.py", path, "--fet", a.fet, "--prove", str(a.prove)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    lines = r.stdout.splitlines()
    return json.loads(lines[-1]) if r.returncode == 0 and lines else {"outcome": "failed", "why": r.stderr[-300:]}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fet", required=True)
    ap.add_argument("--prove", type=float, default=10)
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--files", type=int, default=8, help="spoiled files of each kind")
    a = ap.parse_args()
    examples = I.ROOT + "/upstream/fet-7.14.1/examples/"
    cases = [c for c in json.load(open(I.ROOT + "/oracle/golden/manifest.json"))["cases"] if c["outcome"] == "solved" and not c["id"].startswith("cases__")]
    wrong = 0
    with tempfile.TemporaryDirectory(prefix="check-why-") as d, ThreadPoolExecutor(a.jobs) as pool:
        work = [("possible", c["id"], examples + c["file"]) for c in cases]
        for how in ("days", "shared", "shared3"):
            rng, n, order = random.Random(how), 0, list(cases)
            rng.shuffle(order)
            for c in order:
                if n == a.files:
                    break
                try:
                    p = Problem(examples + c["file"])
                    I.S.Builder(p, soft=False)
                except Unsupported:
                    continue
                if I.spoil(p, how, rng):
                    n += 1
                    f = "%s/%s-%d.fet" % (d, how, n)
                    ET.ElementTree(p.root).write(f, encoding="utf-8", xml_declaration=True)
                    work.append(("impossible", how + " " + c["id"], f))
        said = Counter()
        for (kind, name, _), r in zip(work, pool.map(lambda w: ask(w[2], a), work)):
            said[kind, r["outcome"]] += 1
            if r["outcome"] in ("failed", "disagreed") or kind == "possible" and r["outcome"] == "impossible":
                wrong += 1
                print("WRONG", kind, name, json.dumps(r)[:600])
    for k, n in sorted(said.items()):
        print("%-11s %-12s %d" % (*k, n))
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())

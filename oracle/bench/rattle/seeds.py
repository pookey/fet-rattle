#!/usr/bin/env python3
"""How much sooner would the first of several searches with different seeds finish?   seeds.py PROGRAM SEEDS original|learning DUMP...

It runs speed_search's program on each dump with SEEDS different seeds, and counts the calls of `random_swap` that each run needs, so a busy machine
doesn't matter. For K searches at once, it prints the mean of all runs divided by the mean of the first to finish, over groups of K runs."""
import random, re, subprocess, sys, tempfile

program, seeds, kind = sys.argv[1], int(sys.argv[2]), sys.argv[3]
print("%-34s%10s%10s" % ("calls of random_swap", "mean", "worst") + "".join("%9s" % f"{k} seeds" for k in (2, 4, 8)))
rng = random.Random(1)
for path in sys.argv[4:]:
    text = open(path).read()
    head, calls = re.match(r"\s*(?:\d+\s+){6}", text).end(), []
    rest = re.sub(r"\A(?:\d+\s+){6}", "", text[head:])
    for _ in range(seeds):
        with tempfile.NamedTemporaryFile("w", suffix=".dump") as f:
            f.write(text[:head] + " ".join(str(rng.randrange(1, 4294944443)) for _ in range(6)) + "\n" + rest)
            f.flush()
            out = subprocess.run([program, f.name, "20000", "2000000000", kind], capture_output=True, text=True).stdout.split("\n")
        if out[0] == "placed":
            calls.append(int(out[1].split()[1]))
    gains = []
    for k in (2, 4, 8):
        firsts = [min(rng.sample(calls, k)) for _ in range(20000)]
        gains.append(sum(calls) / len(calls) / (sum(firsts) / len(firsts)))
    print("%-34s%10d%10d" % (path.split("/")[-1][-33:-5], sum(calls) / len(calls), max(calls)) + "".join("%9.2f" % g for g in gains)
          + ("" if len(calls) == seeds else f"  only {len(calls)} of {seeds} finished"))

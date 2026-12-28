"""native.py REPEATS NAME=PROGRAM ... -- FILE.dump ...: best time in ms of each program on each school, in turns, on processor CPU (3).
The first program's result is the reference, and one that differs gets a `!`. Files are dumps of version 2; for a newer one, change its first number to 2:
the constraints that version 2 hasn't got are then left out. Part of a port of FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0."""
import os, subprocess, sys

cut = sys.argv.index("--")
programs = [x.split("=", 1) for x in sys.argv[2:cut]]
sums = [0.0] * len(programs)
print("%-34s" % "ms" + "".join("%14s" % name for name, _ in programs))
for path in sys.argv[cut + 1:]:
    best, results = [float("inf")] * len(programs), [""] * len(programs)
    for _ in range(int(sys.argv[1])):
        for i, (_, program) in enumerate(programs):
            out = subprocess.run(["taskset", "-c", os.environ.get("CPU", "3"), program, path, "1000000000", "20000"], capture_output=True, text=True)
            if not out.stderr.strip():
                sys.exit(f"{program} {path}: {out.stdout[:200]}")
            best[i], results[i] = min(best[i], int(out.stderr.split()[0]) / 1e6), out.stdout
    print("%-34s" % os.path.basename(path)[-34:] + "".join("%13.1f%s" % (t, " " if r == results[0] else "!") for t, r in zip(best, results)))
    sums = [s + t for s, t in zip(sums, best)]
print("%-34s" % "sum" + "".join("%13.1f " % s for s in sums))

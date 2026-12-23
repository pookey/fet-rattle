#!/usr/bin/env python3
"""Checks that the patched FET makes exactly the search that stock FET makes, also where neither finds a timetable in time.

  oracle/bench/bench.sh build stock-trace patched-trace
  oracle/bench/bench.sh same [FILE.fet or folder ...] [--patched patched-trace] [--seconds 1.5] [--seed 1234567] [--cpus 0,1,2,3] [--limit 60]

Stock searches for --seconds of CPU time, then the patched program makes the same number of steps, and the hashes of all they did
must be equal (trace.py). With no files it takes all of FET's examples. random_cases.py makes files with rare constraints.
--patched names another build to compare with stock, such as single-shorter-loops-trace (build.sh).
A file is left out, and counted, if stock refuses it or completes no step within --limit seconds.

Exit code: 0 all the same, 1 some differ, 2 nothing could be compared."""
import argparse, concurrent.futures, math, os, pathlib, queue, re, statistics, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
BIN = ROOT / "oracle" / "work" / "bench" / "bin"
TRACE = re.compile(rb"TRACE steps (\d+) calls (-?\d+) hash (\d+) cpu ([0-9.e+-]+)")


def run(build, file, seed, cpu, limit, **stop):
    """(steps, calls, hash) and the CPU seconds, or None if the program made no trace."""
    env = dict(PATH="/usr/bin:/bin", **stop)
    seeds = ["--randomseed%s=%d" % (s, seed + i) for i, s in enumerate(("s10", "s11", "s12", "s20", "s21", "s22"))]
    with tempfile.TemporaryDirectory(prefix="fetsame-") as d:
        cmd = [str(BIN / build / "fet-cl"), "--inputfile=" + str(file), "--outputdir=" + d + "/out", "--htmllevel=0"] + seeds
        try:
            out = subprocess.run(cmd, env=env, cwd=d, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=limit,
                                 preexec_fn=lambda: os.sched_setaffinity(0, {cpu})).stdout
        except subprocess.TimeoutExpired:
            return None
    m = TRACE.search(out)
    return (m.groups()[:3], float(m[4])) if m else None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="*", type=pathlib.Path, default=[ROOT / "upstream" / "fet-7.14.1" / "examples"])
    ap.add_argument("--patched", default="patched-trace")
    ap.add_argument("--seconds", type=float, default=1.5)
    ap.add_argument("--seed", type=int, default=1234567)
    ap.add_argument("--limit", type=float, default=60)
    ap.add_argument("--cpus", type=lambda s: [int(x) for x in s.split(",")], default=[0, 1, 2, 3])
    a = ap.parse_args()
    files = [f.resolve() for p in a.files for f in (sorted(p.rglob("*.fet")) if p.is_dir() else [p])]
    free = queue.Queue()
    for c in a.cpus:
        free.put(c)

    def compare(file):
        cpu = free.get()
        try:
            stock = run("stock-trace", file, a.seed, cpu, a.limit, FET_SECS=str(a.seconds))
            if stock is None:
                return file, None, None
            # twice the time and more, so that only a program that is stuck is stopped
            return file, stock, run(a.patched, file, a.seed, cpu, a.limit * 2 + 60, FET_STEPS=stock[0][0].decode())
        finally:
            free.put(cpu)

    same, different, left_out, speedups = 0, 0, 0, []
    with concurrent.futures.ThreadPoolExecutor(len(a.cpus)) as pool:
        for file, stock, patched in pool.map(compare, files):
            if stock is None:
                left_out += 1
                print("left out:", file)
            elif patched is None or patched[0] != stock[0]:
                different += 1
                print("DIFFERENT:", file, stock[0], patched and patched[0], flush=True)
            else:
                same += 1
                if patched[1] > 0.2:
                    speedups.append(stock[1] / patched[1])
    print("%d the same, %d different, %d left out" % (same, different, left_out))
    if speedups:
        print("single runs, so a rough measure: %.2f times as fast (geometric mean of %d files, from %.2f to %.2f)"
              % (math.exp(statistics.fmean(map(math.log, speedups))), len(speedups), min(speedups), max(speedups)))
    return 1 if different else 0 if same else 2


if __name__ == "__main__":
    sys.exit(main())

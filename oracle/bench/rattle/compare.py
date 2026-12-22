#!/usr/bin/env python3
"""Times programs on the same schools, and checks that they give the same results:

  compare.py REPEATS SECONDS FILE_LIST NAME=KIND:PATH [NAME=KIND:PATH ...]

FILE_LIST has a line for each school: its .fet file, its .dump, its .result, and with rooms its .rooms (the first from FET, the others as
dump_one.sh leaves them). KIND is `fet`, for a fet-cl of build_ref.sh, which runs in the container BENCHBOX (docker exec), or `rattle` or `learning`,
for the program of speed_search or generate_trial with FET's own search or the smarter one. The time is what `Generate::generate` or `generate` takes,
without reading the file. Each program runs REPEATS times, in turns, on processor CPU (3), and the smallest time counts. If the first program is out of
time after SECONDS, its number of rounds is the limit for the others. A result that differs from the first program's gets a `!`."""
import os, subprocess, sys, tempfile

SEEDS = [f"--randomseeds{n}={v}" for n, v in zip((10, 11, 12, 20, 21, 22), (1234567, 2345678, 3456789, 4567890, 5678901, 6789012))]
CPU = ["taskset", "-c", os.environ.get("CPU", "3")]


def run_fet(path, school, rounds, seconds):
    with tempfile.TemporaryDirectory(dir=os.environ.get("TMP_SHARED")) as d:
        env = [f"FET_TRIAL_RESULT={d}/result"] + ([f"FET_TRIAL_ROUNDS={rounds}"] if rounds else [])
        if len(school) > 3:
            env.append(f"FET_TRIAL_ROOMS={d}/rooms")
        out = subprocess.run(["docker", "exec", os.environ.get("BENCHBOX", "benchbox"), "env", *env, *CPU, path, "--inputfile=" + school[0],
                              f"--outputdir={d}/out", f"--timelimitseconds={seconds}", *SEEDS], capture_output=True, text=True)
        try:
            result = open(d + "/result").read()
        except FileNotFoundError:
            return None, "no result: " + (out.stderr or out.stdout)[-200:]
        return float(out.stderr.split("trial: ")[1].split(" s")[0]), result


def run_rattle(path, school, rounds, kind):
    args = [path, school[1], str(rounds or 1000000000), "2000000000"]
    if kind != "port":
        args += ["learning" if kind == "learning" else "original", *school[3:4]]
    out = subprocess.run([*CPU, *args], capture_output=True, text=True)
    return int(out.stderr.split()[-1]) / 1e9, out.stdout


def same(a, b):
    """A search that was stopped says so differently in the two languages, so only its counts and random state are compared."""
    a, b = a.split("\n"), b.split("\n")
    if a[0] in ("timeout", "too long") and b[0] in ("timeout", "too long"):
        return set(a[1:]) & set(b[1:]) - {""} != set()
    return a == b


def main():
    repeats, seconds = int(sys.argv[1]), int(sys.argv[2])
    schools = [line.split() for line in open(sys.argv[3]) if line.strip()]
    programs = [(name, *rest.split(":", 1)) for name, rest in (x.split("=", 1) for x in sys.argv[4:])]
    print("%-34s%9s" % ("ms", "rounds") + "".join("%12s" % name for name, _, _ in programs))
    sums = [0.0] * len(programs)
    for school in schools:
        best, results, rounds = [None] * len(programs), [None] * len(programs), 0
        for _ in range(repeats):
            for i, (name, kind, path) in enumerate(programs):
                time, result = run_fet(path, school, rounds, seconds * 10 if rounds else seconds) if kind == "fet" else run_rattle(path, school, rounds, kind)
                if time is None:
                    sys.exit(f"{school[0]} {name}: {result}")
                if i == 0 and not rounds and result.startswith("timeout"):
                    rounds = int(result.split("\n")[1].split()[0])
                    time, result = run_fet(path, school, rounds, seconds * 10)
                best[i] = time if best[i] is None else min(best[i], time)
                results[i] = result
        label = os.path.basename(school[1])[-33:].removesuffix(".dump")
        print("%-34s%9s" % (label, rounds or results[0].split("\n")[1].split()[0])
              + "".join("%12s" % ("%.2f%s" % (t * 1000, "" if same(results[0], r) else "!")) for t, r in zip(best, results)), flush=True)
        sums = [s + t for s, t in zip(sums, best)]
    print("%-43s" % "sum" + "".join("%12.2f" % (s * 1000) for s in sums))


main()

#!/usr/bin/env python3
"""Times fet-cl builds against the stock build and checks that they give the same results. Standard library only.

Normally run through bench.sh, which supplies Qt:

  bench.sh run time  --candidate NAME [NAME ...] [--set quick|long|CASE-ID ...] [--seeds 2] [--repeats 3] [--cpus 0]
  bench.sh run check --candidate NAME [NAME ...] [--cpus 0,1,2,3] [--shard 1/2]
  bench.sh run record --old 7.14.0 --new 7.14.1 [--cpus 0,1,2,3] [--write]

NAME is a folder in oracle/work/bench/bin/ holding `fet-cl` (build.sh puts it there) and, optionally, `env` with
lines KEY=VALUE set for the run, such as LD_PRELOAD for another allocator. NAME=PATH gives any other fet-cl binary.

time   For each case, seed and repeat, runs stock and every candidate one after the other on the same CPU, in an order
       that rotates, and compares CPU time (user + system). The first seed is the golden runs' seed set A. FET makes the
       same search for the same seeds, so each pair does the same work and only the speed differs. Every output file
       must match stock's, and the golden hashes for seed set A.
       A speedup of 1.25 means that stock takes 1.25 times as long. The overall figure is the geometric mean over the
       cases of the median pair, with a 95% interval from resampling the pairs (none with fewer than 5 pairs a case).
       "best" is the same mean for each build's quickest run of each case and seed. Other work on the machine only ever
       adds time, so on a shared machine "best" is the steadier figure.
       To see the noise, give stock a second time: --candidate again=oracle/work/bench/bin/stock/fet-cl
check  Runs every solved golden case (examples and oracle/cases) once with seed set A and compares every output file
       with the golden hashes. It measures nothing, so it may use all CPUs.
record For a new release of FET that searches as the old one did. Runs every solved or refused golden case with the new
       stock build, and compares each output file with the golden hash after putting the old version number back. If only
       that number differs in all of them, --write updates oracle/golden: the hashes and the kept files. Cases that the
       original didn't solve in time stopped on the clock and can't be repeated, so they keep their old hashes, marked
       "recorded_with"; they get --probe seconds here, to see that the new release still starts on them.

Exit code: 0 all results the same, 1 some differ, 2 usage or missing files.
"""
import argparse, concurrent.futures, gzip, json, math, os, platform, queue, random, shutil, statistics, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
ORACLE = os.path.dirname(HERE)
sys.path.insert(0, ORACLE)
import run as oracle_run  # noqa: E402  the golden runs' cases, seeds, options and hashing

BIN = os.path.join(ORACLE, "work", "bench", "bin")
MANIFEST = os.path.join(ORACLE, "golden", "manifest.json")

# Solved golden cases, chosen to differ in school, size, mode and constraints.
SETS = {
    "quick": [  # 3 to 12 s each when the golden results were recorded
        "FET-5-official__Greece__Vartholomio__2008-2009",
        "FET-5-official__Namibia__by-Bobby__set-7-2016__ConcordiaY2016T2a",
        "FET-5-official__Hungary__Varosmajori_Gimnazium_Budapest__vmg-20180901b-9",
        "FET-5-terms__1__terms-example-2",
        "exams__by-Benahmed-Abdelkrim__3__test_Benahmed8",
        "mornings-afternoons__by-Eric-Carolus__MHS_July_MA",
        "FET-5-official__Italy__2009__liceo-scientifico",
        "FET-5-official__Spain__1-school__school",
        "FET-5-official__anonymous__2__2017__lk-example",
    ],
    "long": [  # 14 to 36 s each
        "official__by-Volker-Dirr__German_subact_constr",
        "FET-5-official__Hong-Kong__secondary-school-1__Yew-Chung-Intl-School__2008-09-difficult",
        "FET-5-official__Saudi-Arabia__Arabic_Saudi_1",
        "FET-5-official__Romania__Pedagogic-High-School-Tg-Mures__2007-2008_sem1-d-test-students-max-span-per-day",
        "FET-5-official__Belize__Sacred-Heart-College__shc-2013__shc-2013-more-difficult",
        "mornings-afternoons__Morocco__1__farabi432",
        "FET-5-official__Egypt__Dakahlia__institution-2012-2013",
    ],
}


def seeds_for(n):
    """n seed sets: the golden runs' set A, then fixed pseudo-random ones."""
    rng = random.Random(7140)
    out = [oracle_run.SEEDSETS["A"]]
    while len(out) < n:
        out.append([rng.randrange(1, 4294944443) for _ in range(6)])
    return out[:n]


class Build:
    def __init__(self, spec):
        self.name, _, path = spec.partition("=")
        self.path = os.path.abspath(path) if path else os.path.join(BIN, self.name, "fet-cl")
        if not os.path.isfile(self.path):
            sys.exit("no fet-cl for %s at %s" % (self.name, self.path))
        self.env = {"PATH": "/usr/bin:/bin"}
        envfile = os.path.join(os.path.dirname(self.path), "env")
        if os.path.isfile(envfile):
            for line in open(envfile):
                if "=" in line:
                    k, v = line.strip().split("=", 1)
                    self.env[k] = v


def run_once(build, rel, seeds, cpu, limit, read=None):
    """One run of fet-cl in a temporary folder, held to one CPU. read(folder), if given, is added to the result as "read"."""
    d = tempfile.mkdtemp(prefix="fetbench-")
    try:
        os.mkdir(os.path.join(d, "in"))
        inp = os.path.join(d, "in", os.path.basename(rel))
        shutil.copyfile(oracle_run.source_path(rel), inp)
        cmd = [build.path, "--inputfile=" + inp, "--outputdir=" + os.path.join(d, "out"),
               "--timelimitseconds=%d" % limit, "--exportcsv=true"]
        cmd += ["--randomseed%s=%d" % kv for kv in zip(["s10", "s11", "s12", "s20", "s21", "s22"], seeds)]
        with open(os.path.join(d, "stdout.txt"), "wb") as out:
            t0 = time.monotonic()
            p = subprocess.Popen(cmd, stdout=out, stderr=subprocess.STDOUT, env=build.env, cwd=d,
                                 preexec_fn=lambda: os.sched_setaffinity(0, {cpu}))
            _, status, ru = os.wait4(p.pid, 0)
            wall = time.monotonic() - t0
        p.returncode = os.waitstatus_to_exitcode(status)
        text = open(os.path.join(d, "stdout.txt"), "rb").read().decode("utf-8", "replace")
        outcome, _ = oracle_run.classify(p.returncode, text, False)
        hashes = {k: v["sha256"] for k, v in oracle_run.hash_tree(d).items()}
        return {"outcome": outcome, "cpu": ru.ru_utime + ru.ru_stime, "wall": wall, "rss_kb": ru.ru_maxrss, "hashes": hashes,
                "read": read(d) if read else None}
    finally:
        shutil.rmtree(d, ignore_errors=True)


def differences(got, want):
    return sorted(k for k in set(got) | set(want) if got.get(k) != want.get(k))


def on_cpus(cpus, jobs):
    """Yields job(cpu) for each job, one at a time on each CPU."""
    free = queue.Queue()
    for c in cpus:
        free.put(c)

    def work(job):
        cpu = free.get()
        try:
            return job(cpu)
        finally:
            free.put(cpu)

    with concurrent.futures.ThreadPoolExecutor(max_workers=len(cpus)) as ex:
        for f in concurrent.futures.as_completed([ex.submit(work, j) for j in jobs]):
            yield f.result()


def interval(per_case):
    """Geometric mean over cases of each case's median ratio, with a 95% bootstrap interval over the pairs."""
    def overall(groups):
        return math.exp(statistics.fmean(math.log(statistics.median(g)) for g in groups))
    rng = random.Random(1)
    draws = sorted(overall([[rng.choice(g) for _ in g] for g in per_case]) for _ in range(2000))
    if min(len(g) for g in per_case) < 5:
        return overall(per_case), None, None
    return overall(per_case), draws[50], draws[1949]


def best(rows, name):
    """Geometric mean over cases and seeds of stock's quickest run against this build's quickest run."""
    quickest = {}
    for r in rows:
        for b in ("stock", name):
            k = (r["case"], r["seed"], b)
            quickest[k] = min(quickest.get(k, math.inf), r["runs"][b]["cpu"])
    return math.exp(statistics.fmean(math.log(quickest[c, s, "stock"] / t) for (c, s, b), t in quickest.items() if b == name))


def cmd_time(a, golden):
    builds = [Build("stock")] + [Build(c) for c in a.candidate]
    ids = [i for s in a.set for i in SETS.get(s, [s])]
    unknown = [i for i in ids if i not in golden]
    if unknown:
        sys.exit("unknown case: " + ", ".join(unknown))
    seedsets = seeds_for(a.seeds)
    bad = []

    def unit(cid, si, rep):
        def job(cpu):
            res = {}
            k = (si + rep) % len(builds)
            for b in builds[k:] + builds[:k]:
                res[b.name] = run_once(b, golden[cid]["file"], seedsets[si], cpu, a.timelimit)
            return cid, si, rep, res
        return job

    units = [unit(c, s, r) for r in range(a.repeats) for s in range(a.seeds) for c in ids]
    rows = []
    for n, (cid, si, rep, res) in enumerate(on_cpus(a.cpus, units), 1):
        stock = res["stock"]
        line = "[%d/%d] %s seed %d:" % (n, len(units), cid[-45:], si)
        if any(r["outcome"] == "timed out" for r in res.values()):
            print(line, "timed out, left out", flush=True)  # it stops on the clock, so there is nothing to compare
            continue
        if si == 0 and golden[cid]["outcome"] == "solved":  # the recorded run of any other case stopped on the clock
            want = {k: v["sha256"] for k, v in golden[cid]["outputs"].items()}
            if differences(stock["hashes"], want):
                bad.append("stock differs from golden: %s" % cid)
        for b in builds:
            line += "  %s %.2f" % (b.name, res[b.name]["cpu"])
            diff = differences(res[b.name]["hashes"], stock["hashes"])
            if diff:
                bad.append("%s differs from stock: %s seed %d: %d files, %s" % (b.name, cid, si, len(diff), diff[0]))
        print(line, flush=True)
        rows.append({"case": cid, "seed": si, "repeat": rep,
                     "runs": {k: {f: v[f] for f in ("cpu", "wall", "rss_kb")} for k, v in res.items()}})
    if not rows:
        sys.exit("no run finished")

    cases = [c for c in ids if any(r["case"] == c for r in rows)]
    summary = {}
    print("\n%-22s %8s %17s %8s %10s %9s" % ("build", "speedup", "95% interval", "best", "CPU s", "peak MB"))
    for b in builds:
        ratios = [[r["runs"]["stock"]["cpu"] / r["runs"][b.name]["cpu"] for r in rows if r["case"] == c] for c in cases]
        mid, lo, hi = interval(ratios)
        cpu = sum(r["runs"][b.name]["cpu"] for r in rows)
        rss = max(r["runs"][b.name]["rss_kb"] for r in rows) / 1024
        summary[b.name] = {"speedup": mid, "low": lo, "high": hi, "best": best(rows, b.name), "cpu_seconds": cpu, "peak_mb": rss,
                           "by_case": {c: statistics.median(g) for c, g in zip(cases, ratios)}}
        span = "%.3f - %.3f" % (lo, hi) if lo else "-"
        print("%-22s %8.3f %17s %8.3f %10.1f %9.0f" % (b.name, mid, span, best(rows, b.name), cpu, rss))
    if a.json:
        with open(a.json, "w") as fh:
            json.dump({"machine": machine(), "seeds": a.seeds, "repeats": a.repeats, "summary": summary,
                       "problems": bad, "rows": rows}, fh, indent=1)
    return report(bad)


def cmd_check(a, golden):
    builds = [Build(c) for c in a.candidate]
    part, parts = (int(x) for x in a.shard.split("/"))
    solved = sorted((c for c in golden.values() if c["outcome"] == "solved"), key=lambda c: -c["wall_seconds"])[part - 1::parts]
    bad, slow, same = [], [], 0

    def unit(b, c):
        return lambda cpu: (b, c, run_once(b, c["file"], oracle_run.SEEDSETS["A"], cpu, a.timelimit))

    for b, c, r in on_cpus(a.cpus, [unit(b, c) for c in solved for b in builds]):
        if r["outcome"] == "timed out":
            slow.append("%s: %s" % (b.name, c["id"]))
            continue
        diff = differences(r["hashes"], {k: v["sha256"] for k, v in c["outputs"].items()})
        if diff:
            bad.append("%s differs from golden: %s: %d files, %s" % (b.name, c["id"], len(diff), diff[0]))
        else:
            same += 1
    print("%d runs the same as golden, %d different, %d timed out" % (same, len(bad), len(slow)))
    for s in slow:
        print("TIMED OUT", s)
    return report(bad)


def cmd_record(a, golden):
    build = Build("stock")
    old, new = a.old.encode(), a.new.encode()
    kept = os.path.join(ORACLE, "golden", "cases")
    bad, files = [], 0

    def read(d):
        """Of every output file: its size and hash, its hash with the old version number, and its text if golden/cases keeps it."""
        out = {}
        for rel, now in oracle_run.hash_tree(d).items():
            with open(os.path.join(d, rel), "rb") as fh:
                data = oracle_run.normalize.normalize(rel, fh.read())
            out[rel] = {**now, "as_old": oracle_run.sha256(data.replace(new, old)), "data": data}
        return out

    def unit(c):
        limit = a.probe if c["outcome"] == "timed out" else a.timelimit
        return lambda cpu: (c, run_once(build, c["file"], oracle_run.SEEDSETS["A"], cpu, limit, read))

    kept_files = {}
    for c, r in on_cpus(a.cpus, [unit(c) for c in sorted(golden.values(), key=lambda c: -c["wall_seconds"])]):
        if c["outcome"] == "timed out":
            if r["outcome"] not in ("timed out", "solved"):
                bad.append("%s: was timed out, now %s" % (c["id"], r["outcome"]))
            c.setdefault("recorded_with", a.old)
            continue
        if r["outcome"] != c["outcome"]:
            bad.append("%s: was %s, now %s" % (c["id"], c["outcome"], r["outcome"]))
            continue
        diff = differences({k: v["as_old"] for k, v in r["read"].items()}, {k: v["sha256"] for k, v in c["outputs"].items()})
        if diff:
            bad.append("%s: %d files, %s" % (c["id"], len(diff), diff[0]))
            continue
        files += len(r["read"])
        c["outputs"] = {k: {"sha256": v["sha256"], "bytes": v["bytes"]} for k, v in r["read"].items()}
        folder = os.path.join(kept, c["id"])
        for name in os.listdir(folder) if os.path.isdir(folder) else []:
            kept_files[os.path.join(folder, name)] = next(v["data"] for k, v in r["read"].items() if k.replace("/", "__") + ".gz" == name)
    print("%d output files the same but for the version number; %d cases with a problem" % (files, len(bad)))
    if a.write and not bad:
        for path, data in kept_files.items():
            with open(path, "rb") as fh:
                if gzip.decompress(fh.read()) == data:
                    continue
            with gzip.GzipFile(path, "wb", mtime=0) as g:
                g.write(data)
        with open(MANIFEST) as fh:
            manifest = json.load(fh)
        manifest["cases"] = [golden[c["id"]] for c in manifest["cases"]]
        manifest["original"] = manifest["original"].replace(a.old, a.new)
        with open(MANIFEST, "w") as fh:
            json.dump(manifest, fh, indent=1, sort_keys=True)
        print("wrote oracle/golden")
    return report(bad)


def report(bad):
    for b in sorted(set(bad)):
        print("DIFFERENT", b)
    if not bad:
        print("Every compared output file is the same.")
    return 1 if bad else 0


def machine():
    model = platform.machine()
    for line in open("/proc/cpuinfo"):
        if line.startswith("model name"):
            model = line.split(":", 1)[1].strip()
            break
    return "%s, %d CPUs, %s" % (model, os.cpu_count(), platform.release())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("time")
    t.add_argument("--set", nargs="+", default=["quick"], help="quick, long, or case ids of oracle/golden/manifest.json")
    t.add_argument("--seeds", type=int, default=2)
    t.add_argument("--repeats", type=int, default=3)
    t.add_argument("--json", help="also write every measurement to this file")
    c = sub.add_parser("check")
    c.add_argument("--shard", default="1/1", help="run only part N of M, as N/M")
    r = sub.add_parser("record")
    r.add_argument("--old", required=True, help="the version that the golden results have now")
    r.add_argument("--new", required=True, help="the version of the stock build")
    r.add_argument("--probe", type=int, default=5)
    r.add_argument("--write", action="store_true")
    r.add_argument("--timelimit", type=int, default=900)
    r.add_argument("--cpus", type=lambda s: [int(x) for x in s.split(",")], default=[0])
    for p in (t, c):
        p.add_argument("--candidate", nargs="+", required=p is c, default=[])
        p.add_argument("--timelimit", type=int, default=600)
        p.add_argument("--cpus", type=lambda s: [int(x) for x in s.split(",")], default=[0],
                       help="CPUs to use, one run at a time on each; for timing, leave the others idle")
    a = ap.parse_args()
    golden = {c["id"]: c for c in json.load(open(MANIFEST))["cases"]}
    return {"time": cmd_time, "check": cmd_check, "record": cmd_record}[a.cmd](a, golden)


if __name__ == "__main__":
    sys.exit(main())

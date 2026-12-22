#!/usr/bin/env python3
"""Compares fet-cl builds that search differently, and checks the timetables they make. Standard library only.

  bench.sh search compare --builds patched search [--set held-out|tuning|CASE-ID ...] [--seeds 5] [--limit 100] [--jobs 4] [--out FILE]
  bench.sh search check   --builds search         [--set ...] [--seeds 1] [--limit 60] [--jobs 4]

compare  Runs each build on each case with the same seeds, up to --limit CPU seconds. Such builds give different timetables and luck
         matters a lot, so a single pair means nothing. The figure for a case is the CPU time spent per timetable found: all runs'
         CPU time, including those that gave up, divided by the number solved. A case that a build never solves counts as half solved.
         The speedup is the geometric mean over the cases against the first build, with a 95% interval from resampling the seeds.
         "soft" is the total of FET's soft conflicts against the first build's (below 1 is better), over cases that both solve.
check    Solves each case, then checks the timetable twice:
         1. here, from the .fet file: every active activity is placed inside the day, and no teacher, subgroup or real room has two
            at once. (No other constraint.)
         2. with the `patched` build, whose search is stock FET's: it gets the timetable with all times and rooms fixed, and has to
            accept it. That covers every constraint of weight 100%. Those with a lower weight may be broken, as in stock FET.
         For each timetable it also moves one lesson onto another of the same teacher, and both checks have to refuse that.

BUILD is a folder in oracle/work/bench/bin/. Exit code: 0 all well, 1 a check failed.
"""
import argparse, concurrent.futures, glob, json, math, os, random, re, resource, shutil, statistics, subprocess, sys, tempfile
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import run as oracle_run  # noqa: E402

BIN = os.path.join(os.path.dirname(HERE), "work", "bench", "bin")
CASES = json.load(open(os.path.join(HERE, "search_cases.json")))
GOLDEN = {c["id"]: c for c in json.load(open(os.path.join(os.path.dirname(HERE), "golden", "manifest.json")))["cases"]}


def solve(build, inp, out, seed, limit, may_refuse=False):
    """One run of fet-cl. Returns whether it found a timetable, its CPU time and its text."""
    rng = random.Random(9000 + seed)
    cmd = [os.path.join(BIN, build, "fet-cl"), "--inputfile=" + inp, "--outputdir=" + out, "--htmllevel=0",
           "--timelimitseconds=%d" % (3 * limit)]
    cmd += ["--randomseeds%s=%d" % (k, rng.randrange(1, 4294944443)) for k in ("10", "11", "12", "20", "21", "22")]
    with open(out + ".txt", "wb") as text:
        p = subprocess.Popen(cmd, stdout=text, stderr=subprocess.STDOUT, env={"PATH": "/usr/bin:/bin"},
                             preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_CPU, (limit, limit + 2)))
        _, status, ru = os.wait4(p.pid, 0)
    p.returncode = os.waitstatus_to_exitcode(status)
    text = open(out + ".txt", "rb").read().decode("utf-8", "replace")
    solved = "Generation successful" in text
    if not solved and not may_refuse and p.returncode != -24 and "Time exceeded" not in text:  # -24: SIGXCPU, the limit
        print("warning: %s stopped with %d: %s" % (build, p.returncode, text[-300:]), file=sys.stderr)
    return solved, ru.ru_utime + ru.ru_stime


def output(out, name):
    return glob.glob(os.path.join(out, "timetables", "*", "*_" + name))[0]


def in_folder(f):
    d = tempfile.mkdtemp(prefix="fetsearch-")
    try:
        return f(d)
    finally:
        shutil.rmtree(d, ignore_errors=True)


def compare_one(job):
    build, case, seed, limit = job

    def work(d):
        shutil.copyfile(oracle_run.source_path(GOLDEN[case]["file"]), d + "/x.fet")
        solved, cpu = solve(build, d + "/x.fet", d + "/o", seed, limit)
        r = {"build": build, "case": case, "seed": seed, "solved": solved, "cpu": round(cpu, 2)}
        if solved:
            text = open(output(d + "/o", "soft_conflicts.txt"), encoding="utf-8").read()
            r["soft"] = float(re.search(r"Total soft conflicts: *([\d.]+)", text).group(1))
        return r
    return in_folder(work)


def cost(runs):
    return sum(r["cpu"] for r in runs) / max(sum(r["solved"] for r in runs), 0.5)


def cmd_compare(a, cases):
    jobs = [(b, c, s, a.limit) for s in range(a.first_seed, a.first_seed + a.seeds) for c in cases for b in a.builds]
    rows = []
    with concurrent.futures.ThreadPoolExecutor(a.jobs) as ex:
        for r in ex.map(compare_one, jobs):
            rows.append(r)
            print(json.dumps(r), file=a.out or sys.stderr, flush=True)
    by = {(r["build"], r["case"], r["seed"]): r for r in rows}
    seeds = sorted({r["seed"] for r in rows})
    base, rng = a.builds[0], random.Random(1)
    print("%-22s %8s %15s %10s %6s" % ("build", "speedup", "95% interval", "solved", "soft"))
    for b in a.builds:
        def speedup(pick):
            return math.exp(statistics.fmean(
                math.log(cost([by[base, c, s] for s in p]) / cost([by[b, c, s] for s in p])) for c in cases for p in [pick()]))
        draws = sorted(speedup(lambda: [rng.choice(seeds) for _ in seeds]) for _ in range(1000))
        soft = [0, 0]
        for c in cases:
            pair = [[by[x, c, s]["soft"] for s in seeds if by[x, c, s]["solved"]] for x in (base, b)]
            if all(pair):
                soft = [t + statistics.fmean(p) for t, p in zip(soft, pair)]
        mine = [r for r in rows if r["build"] == b]
        print("%-22s %8.2f %7.2f - %5.2f %5d/%-4d %6.3f" % (b, speedup(lambda: seeds), draws[25], draws[974],
              sum(r["solved"] for r in mine), len(mine), soft[1] / soft[0] if soft[0] else 1))
    for c in cases:
        print("%-60s" % c[-60:], "  ".join("%s %.1f s (%d/%d)" % (b, cost([by[b, c, s] for s in seeds]),
              sum(by[b, c, s]["solved"] for s in seeds), len(seeds)) for b in a.builds))
    return 0


def placements(out):
    return {x.findtext("Id"): (x.findtext("Day"), x.findtext("Hour"), x.findtext("Room") or "", tuple(r.text for r in x.findall("Real_Room")))
            for x in ET.parse(output(out, "activities.xml")).getroot().iter("Activity")}


def clashes(fet, placed):
    """Activities that are not placed, run past the day's end or share a teacher, subgroup or real room at one time."""
    t = ET.parse(fet).getroot()
    hours = [h.findtext("Name") for h in t.find("Hours_List").findall("Hour")]
    subgroups = {}  # of each year, group and subgroup; a set without parts is its own subgroup
    for y in t.find("Students_List").findall("Year"):
        of_year = set()
        for g in y.findall("Group"):
            part = {s.findtext("Name") for s in g.findall("Subgroup")} or {g.findtext("Name")}
            subgroups.setdefault(g.findtext("Name"), set()).update(part)
            for s in part:
                subgroups.setdefault(s, {s})
            of_year |= part
        subgroups[y.findtext("Name")] = of_year or {y.findtext("Name")}
    virtual = {r.findtext("Name") for r in t.iter("Room") if r.findtext("Virtual") == "true"}
    used, bad = {}, []
    for x in t.find("Activities_List").findall("Activity"):
        if x.findtext("Active") != "true":
            continue
        i = x.findtext("Id")
        if i not in placed or not placed[i][0]:
            bad.append("%s is not placed" % i)
            continue
        day, hour, room, real = placed[i]
        first, duration = hours.index(hour), int(x.findtext("Duration"))
        if first + duration > len(hours):
            bad.append("%s runs past the end of the day" % i)
        who = {("teacher", y.text) for y in x.findall("Teacher")}
        who |= {("students", s) for y in x.findall("Students") for s in subgroups[y.text]}
        who |= {("room", r) for r in (real if room in virtual else (room,) if room else ())}
        for w in who:
            for h in range(first, first + duration):
                if used.setdefault((w, day, h), i) != i:
                    bad.append("%s and %s share %s %s" % (used[w, day, h], i, *w))
    return bad


def two_of_a_teacher(fet, placed):
    """Two activities of one teacher at different times."""
    of = {}
    for x in ET.parse(fet).getroot().find("Activities_List").findall("Activity"):
        if x.findtext("Active") == "true":
            for y in x.findall("Teacher"):
                i, j = of.setdefault(y.text, x.findtext("Id")), x.findtext("Id")
                if placed[i][:2] != placed[j][:2]:
                    return i, j
    return None


def check_one(job):
    build, case, seed, limit = job

    def work(d):
        shutil.copyfile(oracle_run.source_path(GOLDEN[case]["file"]), d + "/x.fet")
        if not solve(build, d + "/x.fet", d + "/o", seed, limit)[0]:
            return case, False, []
        placed = placements(d + "/o")
        bad = clashes(d + "/x.fet", placed)[:3]
        fixed = output(d + "/o", "data_and_timetable.fet")
        if not solve("patched", fixed, d + "/again", 1, 60)[0]:
            bad.append("FET does not accept the timetable")
        elif any(placements(d + "/again")[i][:2] != p[:2] for i, p in placed.items()):
            bad.append("FET moved a lesson whose time was fixed")
        pair = two_of_a_teacher(d + "/x.fet", placed)
        if pair:
            i, j = pair
            if not clashes(d + "/x.fet", {**placed, j: placed[i][:2] + placed[j][2:]}):
                bad.append("the clash check did not see a planted clash")
            tree = ET.parse(fixed)
            for c in tree.getroot().iter("ConstraintActivityPreferredStartingTime"):
                if c.findtext("Activity_Id") == j:
                    for tag, value in zip(("Day", "Hour"), placed[i]):
                        (c.find("Preferred_" + tag) if c.find(tag) is None else c.find(tag)).text = value
            tree.write(d + "/planted.fet", encoding="UTF-8", xml_declaration=True)
            if solve("patched", d + "/planted.fet", d + "/planted", 1, 5, may_refuse=True)[0]:
                bad.append("FET accepted a planted clash")
        return case, True, bad
    return in_folder(work)


def cmd_check(a, cases):
    jobs = [(b, c, s, a.limit) for b in a.builds for s in range(a.first_seed, a.first_seed + a.seeds) for c in cases]
    solved = failed = 0
    with concurrent.futures.ThreadPoolExecutor(a.jobs) as ex:
        for case, ok, bad in ex.map(check_one, jobs):
            solved += ok
            failed += bool(bad)
            for b in bad:
                print("WRONG %s: %s" % (case, b), flush=True)
    print("%d runs, %d solved in time, %d timetables wrong" % (len(jobs), solved, failed))
    return 1 if failed or not solved else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["compare", "check"])
    ap.add_argument("--builds", nargs="+", required=True)
    ap.add_argument("--set", nargs="+", default=["held-out"], help=", ".join(CASES) + ", or case ids of oracle/golden/manifest.json")
    ap.add_argument("--seeds", type=int, default=5)
    ap.add_argument("--first-seed", type=int, default=101)
    ap.add_argument("--limit", type=int, default=100)
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--out", type=argparse.FileType("w"), help="write every run to this file instead of to stderr")
    a = ap.parse_args()
    cases = [c for s in a.set for c in CASES.get(s, [s])]
    return {"compare": cmd_compare, "check": cmd_check}[a.cmd](a, cases)


if __name__ == "__main__":
    sys.exit(main())

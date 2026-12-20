#!/usr/bin/env python3
"""Does the original give the same result for the same input and seeds? (Task 1b, step 3.)

For each chosen solved case: the primary run (seedset A, Qt's default random hash seed) plus 2 more with the default,
and 3 runs with QT_HASH_SEED=0. All outputs are compared after oracle/normalize.py. Writes golden/stability.json.
Folders of runs are deleted when all runs of a case agree; they are kept when they differ.

  stability.py run [--count 36] [--max-seconds 12] [--workers 2]
  stability.py report                 # recompute golden/stability.json from the run folders
"""
import argparse, concurrent.futures, json, os, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import run as runmod  # noqa: E402

PRIMARY = runmod.tag_of("A", "default", 1)
RUNS = [("default", 1), ("default", 2), ("default", 3), ("0", 1), ("0", 2), ("0", 3)]


def load(cid, tag):
    p = os.path.join(runmod.WORK, cid, tag, "result.json")
    return json.load(open(p)) if os.path.isfile(p) else None


def candidates(count, max_seconds):
    cov_path = os.path.join(runmod.GOLDEN, "coverage.json")
    order = []
    if os.path.isfile(cov_path):
        order = [c["id"] for c in json.load(open(cov_path))["chosen"]]
    rows = []
    for f in runmod.example_files():
        cid = runmod.case_id(f)
        r = load(cid, PRIMARY)
        if r and r["outcome"] == "solved" and r["wall_seconds"] <= max_seconds:
            rows.append((cid, r["wall_seconds"]))
    fast = {cid: w for cid, w in rows}
    chosen = [c for c in order if c in fast]
    for cid, _w in sorted(rows, key=lambda x: (x[1], x[0])):
        if len(chosen) >= count:
            break
        if cid not in chosen:
            chosen.append(cid)
    return chosen[:max(count, len(chosen))] if len(chosen) < count else chosen


def analyse(cid):
    runs = {}
    for hs, rep in RUNS:
        tag = runmod.tag_of("A", hs, rep)
        r = load(cid, tag)
        if r:
            runs[tag] = r
    if len(runs) < len(RUNS):
        return None
    ref_tag = PRIMARY
    ref = runs[ref_tag]
    diffs = {}
    for tag, r in runs.items():
        if tag == ref_tag:
            continue
        d = []
        if r["outcome"] != ref["outcome"]:
            d.append("outcome %s vs %s" % (r["outcome"], ref["outcome"]))
        for k in sorted(set(r["outputs"]) | set(ref["outputs"])):
            a, b = ref["outputs"].get(k), r["outputs"].get(k)
            if (a or {}).get("sha256") != (b or {}).get("sha256"):
                d.append(k)
        if d:
            diffs[tag] = d
    def same(group):
        tags = [runmod.tag_of("A", hs, rep) for hs, rep in RUNS if hs == group]
        def sig(r):  # normalised hashes only: "bytes" is the raw size, which differs when a stripped time has another length
            return {k: v["sha256"] for k, v in r["outputs"].items()}
        base = runs[tags[0]]
        return all(sig(runs[t]) == sig(base) and runs[t]["outcome"] == base["outcome"] for t in tags)
    return {"id": cid, "file": ref["file"], "outcome": ref["outcome"],
            "identical_across_all_6_runs": not diffs,
            "identical_within_default_hash_seed": same("default"),
            "identical_within_hash_seed_0": same("0"),
            "differences_from_primary": diffs,
            "wall_seconds": [runs[t]["wall_seconds"] for t in sorted(runs)]}


def write_report():
    rows = []
    for f in runmod.example_files():
        cid = runmod.case_id(f)
        a = analyse(cid)
        if a:
            rows.append(a)
    summ = {
        "cases": len(rows),
        "identical_across_all_6_runs": sum(1 for r in rows if r["identical_across_all_6_runs"]),
        "identical_within_default_hash_seed": sum(1 for r in rows if r["identical_within_default_hash_seed"]),
        "identical_within_hash_seed_0": sum(1 for r in rows if r["identical_within_hash_seed_0"]),
    }
    json.dump({"summary": summ, "seeds": runmod.SEEDSETS["A"], "runs": [list(x) for x in RUNS], "cases": rows},
              open(os.path.join(runmod.GOLDEN, "stability.json"), "w"), indent=1, sort_keys=True)
    print(json.dumps(summ))
    for r in rows:
        if not r["identical_across_all_6_runs"]:
            print("DIFFERS:", r["id"], {t: d[:4] for t, d in r["differences_from_primary"].items()})
    return rows


def cmd_run(a):
    ids = candidates(a.count, a.max_seconds)
    print("%d cases" % len(ids), flush=True)
    jobs = []
    for cid in ids:
        f = load(cid, PRIMARY)["file"]
        for hs, rep in RUNS:
            if (hs, rep) == ("default", 1):
                continue
            if a.resume and load(cid, runmod.tag_of("A", hs, rep)):
                continue
            jobs.append((cid, f, hs, rep))
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(a.workers, runmod.MAX_WORKERS)) as ex:
        futs = [ex.submit(runmod.run_one, f, "A", hs, rep, 60, True) for cid, f, hs, rep in jobs]
        for fu in concurrent.futures.as_completed(futs):
            r = fu.result()
            done += 1
            print("[%d/%d] %-9s %5.1fs %s %s" % (done, len(jobs), r["outcome"], r["wall_seconds"], r["tag"], r["id"]), flush=True)
    rows = write_report()
    for cid in ids:  # tidy: drop outputs of the extra runs when everything agrees
        a2 = analyse(cid)
        if a2 and a2["identical_across_all_6_runs"]:
            for hs, rep in RUNS:
                if (hs, rep) != ("default", 1):
                    d = os.path.join(runmod.WORK, cid, runmod.tag_of("A", hs, rep))
                    for sub in ("out", "out-current", "out-highest"):
                        shutil.rmtree(os.path.join(d, sub), ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--count", type=int, default=36)
    r.add_argument("--max-seconds", type=float, default=12.0)
    r.add_argument("--workers", type=int, default=2)
    r.add_argument("--resume", action="store_true")
    sub.add_parser("report")
    a = ap.parse_args()
    if a.cmd == "run":
        cmd_run(a)
    else:
        write_report()


if __name__ == "__main__":
    main()

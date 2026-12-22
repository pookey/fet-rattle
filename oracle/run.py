#!/usr/bin/env python3
"""Runs the original FET 7.14.1 command-line program (image fet-oracle:7.14.1) over the example files.

Standard library only. Each run gets its own folder under oracle/work/<id>/<tag>/ with the input copy
in `in/`, the original's output in `out/` (and `out-current/`, `out-highest/` which the original writes
beside it when generation is impossible or times out), plus `result.json` (outcome, seconds, hashes).

  run.py run   [--ids GLOB ...] [--seedset A] [--hashseed default|0] [--rep 1] [--timelimit 60] [--workers 2]
  run.py manifest                      # builds golden/manifest.json from the primary runs (seedset A, default, rep 1)

Resource rules (CLAUDE.md): 2 CPUs per container, at most 2 containers at once.
"""
import argparse, concurrent.futures, fnmatch, hashlib, json, os, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import normalize  # noqa: E402

EXAMPLES = os.path.join(ROOT, "upstream", "fet-7.14.1", "examples")
WORK = os.path.join(HERE, "work")
GOLDEN = os.path.join(HERE, "golden")
IMAGE = "fet-oracle:7.14.1"
# Six seed components: s10 s11 s12 (each < 4294967087) and s20 s21 s22 (each < 4294944443).
SEEDSETS = {
    "A": [1234567, 2345678, 3456789, 4567890, 5678901, 6789012],
    "B": [987654321, 123456789, 55555, 3000000000, 2000000000, 77],
}
MAX_WORKERS = 2


CASES_DIR = os.path.join(HERE, "cases")


def source_path(rel):
    """Hand-made cases are named cases/<file>.fet; everything else is under the original's examples."""
    if rel.startswith("cases/"):
        return os.path.join(HERE, rel)
    return os.path.join(EXAMPLES, rel)


def example_files():
    out = []
    for dp, _dn, fn in os.walk(EXAMPLES):
        for f in fn:
            if f.endswith(".fet"):
                out.append(os.path.relpath(os.path.join(dp, f), EXAMPLES))
    if os.path.isdir(CASES_DIR):
        out += ["cases/" + f for f in os.listdir(CASES_DIR) if f.endswith(".fet")]
    return sorted(out)


def case_id(rel):
    return rel[:-4].replace("/", "__").replace(" ", "_")


def tag_of(seedset, hashseed, rep):
    return "%s.%s.%d" % (seedset, hashseed, rep)


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def hash_tree(run_dir):
    """SHA-256 of every output file, after normalize.normalize. Keys are paths relative to run_dir."""
    res = {}
    for sub in ("out", "out-current", "out-highest"):
        base = os.path.join(run_dir, sub)
        if not os.path.isdir(base):
            continue
        for dp, _dn, fn in os.walk(base):
            for f in fn:
                p = os.path.join(dp, f)
                rel = os.path.relpath(p, run_dir).replace(os.sep, "/")
                with open(p, "rb") as fh:
                    data = fh.read()
                res[rel] = {"sha256": sha256(normalize.normalize(rel, data)), "bytes": len(data)}
    return dict(sorted(res.items()))


def classify(returncode, stdout, timed_out_wall):
    lines = [l.strip() for l in stdout.splitlines() if l.strip()]
    if timed_out_wall:
        return "timed out", ["killed after the wall-clock limit"]
    if "Generation successful" in lines:
        return "solved", []
    if "Impossible" in lines:
        return "impossible", []
    if "Time exceeded" in lines:
        return "timed out", []
    msgs = [l[:300] for l in lines[:20]]
    if returncode in (125, 126, 127):
        return "harness error", msgs  # docker itself failed; never a result of the original
    if returncode != 0 or any(l.startswith(("Cannot", "Please input", "fet-cl:", "fet:")) for l in lines):
        return "rejected", msgs
    return "error", msgs


def run_one(rel, seedset, hashseed, rep, timelimit, keep_outputs=True):
    cid = case_id(rel)
    tag = tag_of(seedset, hashseed, rep)
    run_dir = os.path.join(WORK, cid, tag)
    if os.path.isdir(run_dir):
        shutil.rmtree(run_dir)  # the original would write out-2 if out existed
    os.makedirs(os.path.join(run_dir, "in"))
    name = os.path.basename(rel)
    shutil.copyfile(source_path(rel), os.path.join(run_dir, "in", name))
    seeds = SEEDSETS[seedset]
    cname = "fetor-%s-%s-%d" % (sha256(cid.encode())[:12], tag.replace(".", "_"), os.getpid())
    cmd = ["docker", "run", "--rm", "--network", "none", "--cpus", "2", "--name", cname]
    if hashseed == "0":
        cmd += ["-e", "QT_HASH_SEED=0"]
    cmd += ["-v", "%s:/w" % run_dir, IMAGE,
            "--inputfile=/w/in/" + name, "--outputdir=/w/out",
            "--timelimitseconds=%d" % timelimit, "--exportcsv=true"]
    for k, v in zip(["s10", "s11", "s12", "s20", "s21", "s22"], seeds):
        cmd.append("--randomseed%s=%d" % (k, v))
    t0 = time.time()
    timed_out_wall = False
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timelimit + 90)
        rc, so = p.returncode, p.stdout.decode("utf-8", "replace")
        se = p.stderr.decode("utf-8", "replace")
    except subprocess.TimeoutExpired as e:
        subprocess.run(["docker", "rm", "-f", cname], capture_output=True)
        timed_out_wall = True
        rc, so, se = -1, (e.stdout or b"").decode("utf-8", "replace"), (e.stderr or b"").decode("utf-8", "replace")
    wall = time.time() - t0
    outcome, msgs = classify(rc, so, timed_out_wall)
    if outcome == "harness error":
        msgs = msgs + [l[:300] for l in se.splitlines()[:3]]
    with open(os.path.join(run_dir, "stdout.txt"), "w") as fh:
        fh.write(so)
    if se.strip():
        with open(os.path.join(run_dir, "stderr.txt"), "w") as fh:
            fh.write(se)
    searching = None
    for l in so.splitlines():
        if l.startswith("Total searching time (seconds):"):
            try:
                searching = int(l.split(":")[1])
            except ValueError:
                pass
    # tree-level files that sit beside out/: the "-current" and "-highest" folders
    res = {
        "id": cid, "file": rel, "tag": tag, "seedset": seedset, "seeds": seeds, "hashseed": hashseed,
        "timelimit_seconds": timelimit, "outcome": outcome, "messages": msgs, "exit_code": rc,
        "wall_seconds": round(wall, 2), "searching_seconds": searching,
        "outputs": hash_tree(run_dir),
    }
    with open(os.path.join(run_dir, "result.json"), "w") as fh:
        json.dump(res, fh, indent=1, sort_keys=True)
    if not keep_outputs:
        for sub in ("out", "out-current", "out-highest"):
            shutil.rmtree(os.path.join(run_dir, sub), ignore_errors=True)
    return res


def cmd_run(a):
    files = example_files()
    if a.ids:
        files = [f for f in files if any(fnmatch.fnmatch(case_id(f), g) or fnmatch.fnmatch(f, g) for g in a.ids)]
    if a.resume:
        keep = []
        for f in files:
            p = os.path.join(WORK, case_id(f), tag_of(a.seedset, a.hashseed, a.rep), "result.json")
            if os.path.isfile(p) and json.load(open(p))["outcome"] != "harness error":
                continue
            keep.append(f)
        files = keep
    print("%d files, seedset %s, hashseed %s, rep %d, limit %d s" % (len(files), a.seedset, a.hashseed, a.rep, a.timelimit), flush=True)
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(a.workers, MAX_WORKERS)) as ex:
        futs = {ex.submit(run_one, f, a.seedset, a.hashseed, a.rep, a.timelimit, not a.drop_outputs): f for f in files}
        for fu in concurrent.futures.as_completed(futs):
            r = fu.result()
            done += 1
            print("[%d/%d] %-9s %6.1fs  %s" % (done, len(files), r["outcome"], r["wall_seconds"], r["file"]), flush=True)


def cmd_manifest(a):
    tag = tag_of(a.seedset, "default", 1)
    cases = []
    stab = {}
    sp = os.path.join(GOLDEN, "stability.json")
    if os.path.isfile(sp):
        stab = {c["id"]: c for c in json.load(open(sp))["cases"]}
    for f in example_files():
        p = os.path.join(WORK, case_id(f), tag, "result.json")
        if not os.path.isfile(p):
            cases.append({"id": case_id(f), "file": f, "outcome": "not run"})
            continue
        with open(p) as fh:
            r = json.load(fh)
        with open(source_path(f), "rb") as fh:
            r["input_sha256"] = sha256(fh.read())
        # repeatability (stability.py) and the longer re-run of timed-out cases (rep 9, 180 s)
        st = stab.get(r["id"])
        if st is not None:
            r["stable"] = bool(st["identical_across_all_6_runs"])
        lp = os.path.join(WORK, case_id(f), tag_of(a.seedset, "default", 9), "result.json")
        if r["outcome"] == "timed out" and os.path.isfile(lp):
            lr = json.load(open(lp))
            r["rerun_180s"] = {"outcome": lr["outcome"], "wall_seconds": lr["wall_seconds"]}
        cases.append(r)
    counts = {}
    for c in cases:
        counts[c["outcome"]] = counts.get(c["outcome"], 0) + 1
    man = {
        "original": "FET 7.14.1 command-line (image %s), run by oracle/run.py" % IMAGE,
        "seedset": a.seedset, "seeds": SEEDSETS[a.seedset],
        "normalised_text": normalize.describe(),
        "summary": counts, "cases": cases,
    }
    os.makedirs(GOLDEN, exist_ok=True)
    with open(os.path.join(GOLDEN, "manifest.json"), "w") as fh:
        json.dump(man, fh, indent=1, sort_keys=True)
    print(json.dumps(counts))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--ids", nargs="*")
    r.add_argument("--seedset", default="A", choices=sorted(SEEDSETS))
    r.add_argument("--hashseed", default="default", choices=["default", "0"])
    r.add_argument("--rep", type=int, default=1)
    r.add_argument("--timelimit", type=int, default=60)
    r.add_argument("--workers", type=int, default=2)
    r.add_argument("--resume", action="store_true", help="skip cases that already have a result other than a harness error")
    r.add_argument("--drop-outputs", action="store_true", help="keep only hashes, delete the output folders")
    m = sub.add_parser("manifest")
    m.add_argument("--seedset", default="A", choices=sorted(SEEDSETS))
    a = ap.parse_args()
    {"run": cmd_run, "manifest": cmd_manifest}[a.cmd](a)


if __name__ == "__main__":
    main()

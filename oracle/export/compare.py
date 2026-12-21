#!/usr/bin/env python3
"""Compares the port's export (rattle/export_cli) with what the original wrote after generating, file by file.

  oracle/export/compare.py --pack ARCHIVE [IDS...]     on the Mac: packs the solved runs of oracle/work (seed set A)
  oracle/export/compare.py PROGRAM ARCHIVE FOLDER       on the VM: unpacks them, runs PROGRAM on each, and compares

For each run, the port gets the input .fet, the original's _activities.xml (where it placed each activity), and what only the generator knows:
the two seed files and the soft conflicts. A run made by oracle/export/options.py has an options.txt, passed on to the port. Every file of the original under timetables/ and csv/ is compared with the port's, after
oracle/normalize.py has taken out dates. The result is grouped by kind of file: same, differs (with the first differing line), or not written.
Exit 0 only if every file is the same. Standard library only."""
import collections
import concurrent.futures
import io
import json
import os
import pathlib
import re
import subprocess
import sys
import tarfile

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import normalize  # noqa: E402

WORK = HERE.parent / "work"


def runs(ids):
    for result in sorted(WORK.glob("*/A.default.1/result.json")):
        r = json.loads(result.read_text())
        if r.get("outcome") != "solved" or (ids and r["id"] not in ids):
            continue
        yield result.parent, r["id"]


def pack(archive, ids):
    n = 0
    with tarfile.open(archive, "w:xz", preset=6) as tar:
        for run, name in runs(ids):
            fet = next((run / "in").glob("*.fet"))
            tar.add(fet, "%s/in/%s" % (name, fet.name))
            for f in sorted((run / "out").rglob("*")):
                if f.is_file() and f.parts[-3] in ("timetables", "csv"):
                    tar.add(f, "%s/out/%s" % (name, f.relative_to(run / "out")))
            n += 1
    print("packed %d runs" % n)


def kind(path, stem):
    """`teachers_days_horizontal.html` from `.../X/X_teachers_days_horizontal.html`."""
    name = path.name
    return name[len(stem) + 1:] if name.startswith(stem + "_") else name


def compare(program, case):
    fet = next((case / "in").glob("*.fet"))
    stem = fet.stem
    want = case / "out"
    got = case / "port"
    t = want / "timetables" / stem
    given = case / "in"
    if (given / "placed.xml").exists():  # packed by options.py, which puts these files in in/
        placed, before, after, conflicts = (given / n for n in ("placed.xml", "seed_before.txt", "seed_after.txt", "conflicts.txt"))
    else:
        placed, before, after, conflicts = (t / (stem + n) for n in ("_activities.xml", "_random_seed_before.txt", "_random_seed_after.txt", "_soft_conflicts.txt"))
    args = [program, str(fet), str(placed), str(got), "--seeds=%s,%s" % (before, after), "--conflicts=%s" % conflicts, "--exportcsv=true"]
    # A run of oracle/export/options.py: the original had these options too. Its kinds are counted apart, under the set's name.
    options = case / "options.txt"
    prefix = ""
    if options.exists():
        args += options.read_text().split()
        prefix = case.name.split("__")[0] + ": "
    run = subprocess.run(args, capture_output=True, timeout=600)
    rows = []
    for f in sorted(want.rglob("*")):
        if not f.is_file():
            continue
        rel = f.relative_to(want).as_posix()
        k = prefix + f.parts[-3] + "/" + kind(f, stem)
        mine = got / rel
        if not mine.exists():
            rows.append((case.name, k, "not written", "exit %d %s" % (run.returncode, run.stdout.decode(errors="replace")[-200:])))
            continue
        a, b = normalize.normalize(rel, f.read_bytes()), normalize.normalize(rel, mine.read_bytes())
        if a == b:
            rows.append((case.name, k, "same", ""))
            continue
        x, y = a.split(b"\n"), b.split(b"\n")
        i = next((i for i, (p, q) in enumerate(zip(x, y)) if p != q), min(len(x), len(y)))
        rows.append((case.name, k, "differs", "line %d\n    original: %s\n    port:     %s" % (i + 1, x[i:i + 1], y[i:i + 1])))
    # A file only the port wrote, as where an option turns a file off.
    for f in sorted(got.rglob("*")) if got.exists() else []:
        rel = f.relative_to(got).as_posix()
        if f.is_file() and len(f.parts) >= 3 and f.parts[-3] in ("timetables", "csv") and not (want / rel).exists():
            rows.append((case.name, prefix + f.parts[-3] + "/" + kind(f, stem), "only the port", ""))
    return rows


def main():
    if sys.argv[1] == "--pack":
        return pack(pathlib.Path(sys.argv[2]), set(sys.argv[3:]))
    program, archive, folder = os.path.abspath(sys.argv[1]), pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    stamp = folder / "unpacked"
    if not stamp.exists() or stamp.stat().st_mtime < archive.stat().st_mtime:
        folder.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive) as tar:
            tar.extractall(folder, filter="data")
        stamp.touch()
    cases = sorted(p for p in folder.iterdir() if p.is_dir())
    with concurrent.futures.ThreadPoolExecutor(os.cpu_count()) as pool:
        rows = [r for rs in pool.map(lambda c: compare(program, c), cases) for r in rs]
    total = collections.Counter((k, what) for _, k, what, _ in rows)
    for k in sorted(set(k for _, k, _, _ in rows)):
        print("%-48s %s" % (k, ", ".join("%s %d" % (w, total[(k, w)]) for w in ("same", "differs", "not written", "only the port") if total[(k, w)])))
    shown = collections.Counter()
    for case, k, what, detail in rows:
        if what == "differs" and shown[k] < 2:
            shown[k] += 1
            print("DIFFERS %s in %s: %s" % (k, case, detail[:700]))
    same = sum(1 for r in rows if r[2] == "same")
    print("%d of %d files the same, in %d runs" % (same, len(rows), len(cases)))
    sys.exit(same != len(rows))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Compares the port's reader and writer with what the original FET 7.14.1 did with the same files.

  tools/schema/verify_port.py --pack WORK ARCHIVE     where verify.py ran: packs its files and the original's results
  tools/schema/verify_port.py PROGRAM ARCHIVE FOLDER  on the machine with the port: unpacks them in FOLDER, and runs PROGRAM on each

PROGRAM is rattle/model_cli. It compares the exit status, the messages, the written file and the descriptions, and then has PROGRAM
read its own file and write it again, which has to give the same. Files that the original aborts on have nothing to compare: there
the port must end with 0 or 1. Differences are grouped, and any at all gives exit status 1."""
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

sys.dont_write_bytecode = True


def pack(work, archive):
    import verify
    source, out = work / "in", work / "out"
    archive.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "w:xz", preset=1) as tar:
        def add(name, data):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        for f in sorted(source.glob("*.fet")):
            add(f.name, f.read_bytes())
            add(f.stem + ".json", json.dumps([(out / (f.stem + ".status")).read_text().strip(), verify.messages(out / f.stem)]).encode())
            for end in (".fet", ".text"):
                if (out / (f.stem + end)).exists():
                    add(f.stem + ".want" + end, (out / (f.stem + end)).read_bytes())


def first_difference(want, got):
    a, b = want.split(b"\n"), got.split(b"\n")
    i = next((i for i, (p, q) in enumerate(zip(a, b)) if p != q), min(len(a), len(b)))
    return "line %d: %s" % (i + 1, b"|".join(a[i:i + 2]).decode(errors="replace")), b"|".join(b[i:i + 2]).decode(errors="replace")


def compare(program, source, out):
    name = source.stem
    status, theirs = json.loads((source.parent / (name + ".json")).read_text())
    mine, again, text = (str(out / (name + e)) for e in (".fet", ".again", ".text"))
    run = subprocess.run([program, str(source), mine, text], capture_output=True, timeout=600)
    if status.startswith("signal"):
        return name, None if run.returncode in (0, 1) else "crash", "original aborts", "port: %d" % run.returncode
    if "exit %d" % run.returncode != status:
        return name, "status", status, "exit %d %s" % (run.returncode, run.stdout.decode(errors="replace")[-300:])
    shown = re.findall(r"^Title: (.*?)\nMessage: (.*?)(?=^Title: |\Z)", run.stdout.decode(), re.S | re.M)
    shown, theirs = [(a, b.rstrip("\n")) for a, b in shown], [tuple(m) for m in theirs]
    if shown != theirs:
        i = next((i for i, (a, b) in enumerate(zip(shown, theirs)) if a != b), min(len(shown), len(theirs)))
        return name, "messages", str(theirs[i:i + 1]), str(shown[i:i + 1])
    if run.returncode:
        return name, None, "refused", ""
    for what, path, end in (("file", mine, ".fet"), ("descriptions", text, ".text")):
        want, got = (source.parent / (name + ".want" + end)).read_bytes(), pathlib.Path(path).read_bytes()
        if want != got:
            return (name, what) + first_difference(want, got)
    run = subprocess.run([program, mine, again], capture_output=True, timeout=600)
    if run.returncode:
        return name, "not read again", "", run.stdout.decode(errors="replace")[-300:]
    if pathlib.Path(mine).read_bytes() != pathlib.Path(again).read_bytes():
        return (name, "written again") + first_difference(pathlib.Path(mine).read_bytes(), pathlib.Path(again).read_bytes())
    for path in (mine, again, text):
        os.unlink(path)
    return name, None, "same", ""


def main():
    if sys.argv[1] == "--pack":
        return pack(pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3]))
    program, archive, folder = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    source, out, stamp = folder / "in", folder / "out", folder / "unpacked"
    if not stamp.exists() or stamp.stat().st_mtime < archive.stat().st_mtime:
        source.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive) as tar:
            tar.extractall(source, filter="data")
        stamp.touch()
    out.mkdir(exist_ok=True)
    files = [f for f in sorted(source.glob("*.fet")) if not f.name.endswith(".want.fet")]
    with concurrent.futures.ThreadPoolExecutor(os.cpu_count()) as pool:
        rows = list(pool.map(lambda f: compare(program, f, out), files))
    total, groups = collections.Counter(), collections.defaultdict(list)
    for r in rows:
        total[(r[0].split("-")[0], r[1] or r[2])] += 1
        if r[1]:
            groups[(re.sub(r"-.*", "", r[0]), r[1], re.sub(r"\d+", "", r[2])[:60], re.sub(r"\d+", "", r[3])[-60:])].append(r)
    for (group, what), n in sorted(total.items()):
        print("%-12s %-16s %d" % (group, what, n))
    for rows_of in sorted(groups.values(), key=len, reverse=True)[:40]:
        print("DIFFERS in %d, such as %s: %s\n  original: %s\n  port:     %s" % ((len(rows_of),) + tuple(str(x)[:600] for x in rows_of[0])))
    bad = sum(bool(r[1]) for r in rows)
    print("%d of %d files are the same, or the original aborts on them" % (len(rows) - bad, len(rows)))
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()

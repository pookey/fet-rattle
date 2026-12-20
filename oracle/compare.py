#!/usr/bin/env python3
"""Compares a port's output folder with the original's golden results. Standard library only.

  compare.py --case ID --port DIR             DIR is the port's output dir (same layout as the original's `out`)
  compare.py --case ID --port DIR --port-current DIR2 --port-highest DIR3   (impossible or timed-out cases)
  compare.py --a DIRA --b DIRB                two output folders of any programs, file by file

Golden data: oracle/golden/manifest.json (hash of every output, after normalising) and, for the kept
cases, oracle/golden/cases/<id>/ with the full text of the main files, used to print a readable difference.

Exit code: 0 identical after normalising, 1 differences, 2 usage or missing data.
Text removed or replaced before comparing is listed by `compare.py --list-normalised` (see normalize.py).
Cases that timed out are not comparable (the original stops on the clock); they exit with 2.
"""
import argparse, difflib, gzip, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import normalize  # noqa: E402

GOLDEN = os.path.join(HERE, "golden")
MAX_DIFF_LINES = 40


def sha(b):
    return hashlib.sha256(b).hexdigest()


def walk(base):
    """relative path ('/'-separated) -> absolute path, for every file under base"""
    res = {}
    for dp, _dn, fn in os.walk(base):
        for f in fn:
            p = os.path.join(dp, f)
            res[os.path.relpath(p, base).replace(os.sep, "/")] = p
    return res


def text_diff(a, b, label_a, label_b):
    try:
        ta = a.decode("utf-8").splitlines()
        tb = b.decode("utf-8").splitlines()
    except UnicodeDecodeError:
        return ["  (binary files differ)"]
    d = list(difflib.unified_diff(ta, tb, label_a, label_b, lineterm="", n=1))
    if len(d) > MAX_DIFF_LINES:
        d = d[:MAX_DIFF_LINES] + ["  ... %d more lines of difference" % (len(d) - MAX_DIFF_LINES)]
    return ["  " + l for l in d]


def compare_folders(dir_a, dir_b, name_a="A", name_b="B"):
    fa, fb = walk(dir_a), walk(dir_b)
    problems = 0
    for rel in sorted(set(fa) | set(fb)):
        if rel not in fb:
            print("MISSING in %s: %s" % (name_b, rel)); problems += 1; continue
        if rel not in fa:
            print("EXTRA in %s: %s" % (name_b, rel)); problems += 1; continue
        da = normalize.normalize(rel, open(fa[rel], "rb").read())
        db = normalize.normalize(rel, open(fb[rel], "rb").read())
        if da != db:
            problems += 1
            print("DIFFERENT: %s" % rel)
            for l in text_diff(da, db, name_a + "/" + rel, name_b + "/" + rel):
                print(l)
    print("%d files compared, %d with problems" % (len(set(fa) | set(fb)), problems))
    return problems


def load_manifest():
    p = os.path.join(GOLDEN, "manifest.json")
    if not os.path.isfile(p):
        print("no golden manifest at %s" % p, file=sys.stderr); sys.exit(2)
    return json.load(open(p))


def kept_text(case_id, rel):
    """Full normalised text of a kept file, or None. Kept files live in golden/cases/<id>/ as <basename>.gz"""
    p = os.path.join(GOLDEN, "cases", case_id, rel.replace("/", "__") + ".gz")
    if os.path.isfile(p):
        return gzip.open(p, "rb").read()
    return None


def compare_to_golden(case, port_dirs):
    outputs = case["outputs"]
    problems = 0
    checked = 0
    for prefix, pdir in port_dirs.items():
        if pdir is None:
            continue
        have = walk(pdir)
        want = {k[len(prefix) + 1:]: v for k, v in outputs.items() if k.startswith(prefix + "/")}
        for rel in sorted(set(have) | set(want)):
            checked += 1
            full = prefix + "/" + rel
            if rel not in have:
                print("MISSING in port: %s" % full); problems += 1; continue
            if rel not in want:
                print("EXTRA in port (original wrote nothing there): %s" % full); problems += 1; continue
            data = normalize.normalize(full, open(have[rel], "rb").read())
            if sha(data) != want[rel]["sha256"]:
                problems += 1
                print("DIFFERENT: %s" % full)
                gold = kept_text(case["id"], full)
                if gold is None:
                    print("  (hash differs; the full original text is not kept for this case. Re-run it with oracle/run.sh to look.)")
                else:
                    for l in text_diff(gold, data, "original/" + full, "port/" + full):
                        print(l)
    print("%d files compared, %d with problems" % (checked, problems))
    return problems


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--case")
    ap.add_argument("--port")
    ap.add_argument("--port-current")
    ap.add_argument("--port-highest")
    ap.add_argument("--a")
    ap.add_argument("--b")
    ap.add_argument("--list-normalised", action="store_true")
    a = ap.parse_args()
    if a.list_normalised:
        for n in normalize.describe():
            print(n)
        return 0
    if a.a and a.b:
        return 1 if compare_folders(a.a, a.b, "A", "B") else 0
    if not (a.case and a.port):
        ap.print_usage(sys.stderr); return 2
    man = load_manifest()
    cases = {c["id"]: c for c in man["cases"]}
    if a.case not in cases:
        print("unknown case %s" % a.case, file=sys.stderr); return 2
    case = cases[a.case]
    if case["outcome"] in ("timed out", "not run", "error"):
        print("case %s is '%s' in the golden run: not comparable" % (a.case, case["outcome"]), file=sys.stderr)
        return 2
    if case.get("stable") is False:
        print("note: this case did not give identical results on repeat runs of the original (see docs/status/1b.md)")
    print("case %s: original outcome %s" % (a.case, case["outcome"]))
    n = compare_to_golden(case, {"out": a.port, "out-current": a.port_current, "out-highest": a.port_highest})
    return 1 if n else 0


if __name__ == "__main__":
    sys.exit(main())

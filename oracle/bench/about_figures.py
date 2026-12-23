#!/usr/bin/env python3
"""Writes the About page's speed figures, app/web/src/pages/about-fet/timings.ts, from the results of all_timings.sh.

  oracle/bench/about_figures.py [oracle/work/timings]

Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0."""
import json, math, pathlib, re, statistics, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
IN = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "oracle" / "work" / "timings")
OUT = ROOT / "app" / "web" / "src" / "pages" / "about-fet" / "timings.ts"
GOLDEN = {c["id"]: c for c in json.load(open(ROOT / "oracle" / "golden" / "manifest.json"))["cases"]}


def r2(x):
    return None if x is None else round(x, 2)


def summary(step):
    d = json.load(open(IN / (step + ".json")))
    if d["problems"]:
        sys.exit("%s: some output differs: %s" % (step, d["problems"][:3]))
    return d, {b: {"speed": r2(s["speedup"]), "low": r2(s["low"]), "high": r2(s["high"]), "seconds": round(s["cpu_seconds"], 1), "mb": round(s["peak_mb"])}
               for b, s in d["summary"].items()}


def search(step):
    """The table that search_compare.py prints: speed, interval, solved and soft conflicts of each build."""
    row = re.compile(r"^(\S+)\s+([\d.]+)\s+([\d.]+) -\s+([\d.]+)\s+(\d+)/(\d+)\s+([\d.]+)$", re.M)
    return {m[1]: {"speed": float(m[2]), "low": float(m[3]), "high": float(m[4]), "solved": int(m[5]), "runs": int(m[6]), "soft": float(m[7])}
            for m in row.finditer(open(IN / (step + ".txt")).read())}


versions, by_version = summary("versions")
files, by_file_version = summary("files")
options, by_option = summary("options")
main16 = {r["case"] for r in versions["rows"]}

table = []
for case in {r["case"] for r in files["rows"]}:
    runs = [r["runs"] for r in files["rows"] if r["case"] == case and r["seed"] == 0]  # other seeds take other times
    seconds = {b: statistics.median(r[b]["cpu"] for r in runs) for b in runs[0]}
    path = re.sub(r"^(upstream/fet-[\d.]+/)?examples/|\.fet$", "", GOLDEN[case]["file"])
    table.append([path, *(r2(seconds[b]) for b in ("stock", "posted", "posted-clang-pgo-lto", "patched-clang-pgo-lto")), case in main16])
table.sort(key=lambda t: -t[1])
wall = max(abs(r["runs"][b]["wall"] / r["runs"][b]["cpu"] - 1) for r in files["rows"] for b in r["runs"])
wall_mid = statistics.median(r["runs"][b]["wall"] / r["runs"][b]["cpu"] - 1 for r in files["rows"] for b in r["runs"])
print("wall time against CPU time: median %+.1f%%, at most %.1f%% apart" % (100 * wall_mid, 100 * wall))

data = {"versions": by_version, "files": by_file_version, "options": by_option, "search": search("search"), "hard": search("hard")}
with open(OUT, "w") as f:
    f.write("// Written by oracle/bench/about_figures.py from the results of oracle/bench/all_timings.sh. Don't change it by hand.\n")
    f.write("// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.\n")
    for name, value in data.items():
        f.write("export const %s = {\n%s};\n" % (name.upper(), "".join("  %s: %s,\n" % (json.dumps(k), re.sub(r'"(\w+)":', r"\1:", json.dumps(v))) for k, v in value.items())))
    f.write("/** File, then the median CPU seconds of the original, the posted patches, those with the better build, and all nine with it; and whether it is one of the 16. */\n")
    f.write("export const SECONDS: [string, number, number, number, number, boolean][] = [\n%s];\n" % "".join("  %s,\n" % json.dumps(t, ensure_ascii=False) for t in table))
print("wrote", OUT.relative_to(ROOT), len(table), "files")

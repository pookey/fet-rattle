#!/usr/bin/env python3
"""Do the Rattle engine and the C++ one write the same files?   compare.py CPP_PROGRAM RATTLE_PROGRAM SECONDS JOBS WORK FILE.fet...

Runs both as the app does, on each school with the same seeds, and compares all files that they write, and the outcome. Only what tells the time of the
run may differ: the time stamps in the files, and how long the search took. For a school that isn't solved in time by both, the timetables differ by where
each was stopped, so there only the outcome and the names of the files are compared, and that both kept a timetable.
Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0."""
import collections, os, pathlib, re, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

cpp, rattle, seconds, jobs, work = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), pathlib.Path(sys.argv[5])
SEEDS = dict(s10=1234567, s11=2345678, s12=3456789, s20=4567890, s21=5678901, s22=6789012)
OUTCOMES = ["Generation successful", "Impossible", "Time exceeded", "Generation interrupted"]
TIMED = {"logs/max_placed_activities.txt"}  # "At time ...": only the numbers of activities are compared


def run(program, school, out):
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    options = [f"--randomseed{k}={v}" for k, v in SEEDS.items()]
    done = subprocess.run([program, f"--inputfile={school}", f"--outputdir={out}/out", f"--timelimitseconds={seconds}", "--exportcsv=true", *options],
                          cwd=out, capture_output=True, text=True, env={"PATH": os.environ["PATH"], "LANG": "C.UTF-8", "HOME": str(out)})
    outcome = next((o for o in OUTCOMES if o in done.stdout.split("\n")), "refused")
    files = {str(f.relative_to(out / "out")): f for f in (out / "out").rglob("*") if f.is_file()}
    left = [f.name for f in out.iterdir() if f.name != "out"]
    return outcome, done.returncode, files, done.stdout, left


def text(name, file):
    data = file.read_bytes().decode("utf-8")
    if name in TIMED:
        return re.findall(r"reached (\d+)", data)
    data = re.sub(r"\b\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4},? \d{1,2}:\d{2}(:\d{2})?( ?[AP]M)?", "TIME", data)
    return re.sub(r"(searching time[^\n]*?)\d+", r"\1TIME", data)


def compare(school):
    name = re.sub(r"\W+", "_", school)[-120:]
    a, b = (run(p, school, work / name / which) for p, which in ((cpp, "cpp"), (rattle, "rattle")))
    if b[4]:
        return school, f"DIFFERENT: files left behind {b[4]}"
    if a[0] != b[0] or a[1] != b[1]:
        return school, f"{'one timed out' if 'Time exceeded' in (a[0], b[0]) else 'DIFFERENT'}: {a[0]} {a[1]}, {b[0]} {b[1]} {b[3][-200:]!r}"
    if a[2].keys() != b[2].keys():
        return school, f"DIFFERENT names, {a[0]}: {sorted(a[2].keys() ^ b[2].keys())[:5]}"
    if a[0] != "Time exceeded":
        wrong = [n for n in a[2] if text(n, a[2][n]) != text(n, b[2][n])]
        if wrong:
            return school, f"DIFFERENT files, {a[0]}: {wrong[:5]} of {len(a[2])}"
    shutil.rmtree(work / name)
    return school, f"same, {a[0]}"


with ThreadPoolExecutor(jobs) as pool:
    results = list(pool.map(compare, [os.path.abspath(f) for f in sys.argv[6:]]))
for school, result in results:
    if not result.startswith("same"):
        print(os.path.basename(school), result)
print(dict(collections.Counter(re.split(r"[:]", r)[0] for _, r in results)))
sys.exit(any("DIFFERENT" in r for _, r in results))

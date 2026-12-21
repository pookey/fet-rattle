#!/usr/bin/env python3
"""Runs the original (fet-oracle:7.14.0) with export options other than the defaults, for the comparison of oracle/export/compare.py.

  oracle/export/options.py run FOLDER [SET...]    on the Mac: each option set on each case below, into FOLDER/<set>__<case>/
  oracle/export/options.py random FOLDER FETS      each .fet in FETS (as tools/schema/random_rules.py makes them, in WORK/in) with the
                                                  default options, into FOLDER/random__<name>/; only those the original solves are packed.
                                                  Their random constraints rarely let the original generate, so each is first made plain:
                                                  the official mode, and only the two basic compulsory constraints. Names, texts and the
                                                  students, teachers, rooms and activities stay as they were made.
  oracle/export/options.py pack FOLDER ARCHIVE    packs those runs (in/, out/timetables, out/csv, options.txt) for compare.py

Each run uses the input and the seeds of seed set A, as oracle/run.py does, so the original places the activities as in its default
run; the options change only what it writes. options.txt holds the options, one a line, which compare.py passes to the port too.
At most two containers at once (CLAUDE.md). Standard library only."""
import concurrent.futures
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tarfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
EXAMPLES = ROOT / "upstream" / "fet-7.14.0" / "examples"
SEEDS = [1234567, 2345678, 3456789, 4567890, 5678901, 6789012]

# Quick cases of different kinds: a small school, mornings and afternoons, terms, breaks and not available times, virtual rooms, exams.
CASES = [
    "FET-5-official/Denmark/small-school.fet",
    "FET-5-official/Brazil/2/EEBLJ-Noturno.fet",
    "FET-5-official/Argentina/Horario_ISJ.fet",
    "FET-5-official/Spain/3-school/primaria.fet",
    "FET-5-official/Algeria/Mechanical-Batna_Univ/EXAM-2013-2014-S1.fet",
    "FET-5-mornings-afternoons/Algeria-old-format/simple-test-bug-2020-02-29/check-2020-02-29-bug-algeria.fet",
    "FET-5-terms/1/terms-example-1.fet",
    "FET-5-block-planning/by-Darren-McDonald/Blocks-8-overflow.fet",
    "exams/by-Benahmed-Abdelkrim/1/Exam_MOD_NEW_3_teachers_per_building_real_room.fet",
    "FET-5-official/Saudi-Arabia/Arabic_Saudi_1.fet",
]

SETS = {
    "level0": ["--htmllevel=0"],
    "level1": ["--htmllevel=1"],
    "level3": ["--htmllevel=3"],
    "level4": ["--htmllevel=4"],
    "level5": ["--htmllevel=5"],
    "level6": ["--htmllevel=6"],
    "none_printed": ["--printsubjects=false", "--printactivitytags=false", "--printteachers=false", "--printstudents=false", "--printrooms=false"],
    "no_subjects_rooms": ["--printsubjects=false", "--printrooms=false"],
    "no_teachers_students": ["--printteachers=false", "--printstudents=false", "--printactivitytags=false"],
    "no_slots": ["--printnotavailable=false", "--printbreak=false"],
    "no_span": ["--htmlusespan=false"],
    "not_detailed": ["--printdetailedtimetables=false", "--printdetailedteachersfreeperiodstimetables=false"],
    "css_in_head": ["--embedcssinhtmlhead=true", "--htmllevel=3"],
    "virtual_rooms": ["--showvirtualrooms=true"],
    "daily": ["--dividetimeaxisbydays=true"],
    "daily_level4_no_span": ["--dividetimeaxisbydays=true", "--htmllevel=4", "--htmlusespan=false", "--printdetailedtimetables=false"],
    "csv_single_semicolon": ["--quotescsv=singlequotes", "--fieldseparatorcsv=semicolon", "--firstlineisheadingcsv=false"],
    "csv_none_bar": ["--quotescsv=none", "--fieldseparatorcsv=verticalbar"],
    "write_less": ["--writetimetablesxml=false", "--writetimetableconflicts=false", "--writetimetablesstatistics=false",
                   "--writetimetablesdayshorizontal=false", "--writetimetablestimevertical=false", "--writetimetablesteachers=false",
                   "--writetimetablesrooms=false", "--writetimetablessubjects=false"],
    "write_less_2": ["--writetimetablesdaysvertical=false", "--writetimetablestimehorizontal=false", "--writetimetablessubgroups=false",
                     "--writetimetablesgroups=false", "--writetimetablesyears=false", "--writetimetablesbuildings=false",
                     "--writetimetablesactivitytags=false", "--writetimetablesactivities=false", "--writetimetablesteachersfreeperiods=false"],
}


def case_id(rel):
    return rel[:-4].replace("/", "__")


BASIC = '''  <Time_Constraints_List>
    <ConstraintBasicCompulsoryTime>
      <Weight_Percentage>100</Weight_Percentage>
      <Active>true</Active>
      <Comments></Comments>
    </ConstraintBasicCompulsoryTime>
  </Time_Constraints_List>
  <Space_Constraints_List>
    <ConstraintBasicCompulsorySpace>
      <Weight_Percentage>100</Weight_Percentage>
      <Active>true</Active>
      <Comments></Comments>
    </ConstraintBasicCompulsorySpace>
  </Space_Constraints_List>
'''


def plain(source, target):
    text = source.read_text(encoding="utf-8")
    text = re.sub(r"<Mode>[A-Za-z_]+</Mode>", "<Mode>Official</Mode>", text, count=1)
    a = text.index("  <Time_Constraints_List>")
    b = text.index("</Space_Constraints_List>\n") + len("</Space_Constraints_List>\n")
    target.write_text(text[:a] + BASIC + text[b:], encoding="utf-8")


def run_one(folder, set_name, rel, source=None):
    run = folder / ("%s__%s" % (set_name, case_id(rel)))
    if run.exists():
        shutil.rmtree(run)
    (run / "in").mkdir(parents=True)
    name = os.path.basename(rel)
    if source is not None:
        plain(source, run / "in" / name)
    else:
        shutil.copyfile(EXAMPLES / rel, run / "in" / name)
    options = SETS.get(set_name, [])
    (run / "options.txt").write_text("".join(o + "\n" for o in options))
    cmd = ["docker", "run", "--rm", "--network", "none", "--cpus", "2", "-v", "%s:/w" % run, "fet-oracle:7.14.0",
           "--inputfile=/w/in/" + name, "--outputdir=/w/out", "--timelimitseconds=60", "--exportcsv=true"]
    cmd += ["--randomseed%s=%d" % (k, v) for k, v in zip(["s10", "s11", "s12", "s20", "s21", "s22"], SEEDS)]
    cmd += options
    p = subprocess.run(cmd, capture_output=True, timeout=300)
    stem = name[:-4]
    solved = (run / "out" / "timetables" / stem / (stem + "_index.html")).exists()
    return "%s %s: exit %d%s" % (set_name, case_id(rel), p.returncode, "" if solved else " NOT SOLVED")


# What the port needs besides the .fet, and the name it has in in/. A run whose options turn a file off takes it from the run of the
# same case with "level0", which has the same seeds and so the same timetable.
GIVEN = [("activities.xml", "placed.xml"), ("random_seed_before.txt", "seed_before.txt"), ("random_seed_after.txt", "seed_after.txt"),
         ("soft_conflicts.txt", "conflicts.txt")]


def pack(folder, archive):
    n = 0
    with tarfile.open(archive, "w:xz", preset=6) as tar:
        for run in sorted(p for p in folder.iterdir() if p.is_dir()):
            fets = list((run / "in").glob("*.fet"))
            if not fets:
                continue
            stem = fets[0].stem
            base = folder / ("level0__" + run.name.split("__", 1)[1])
            given = []
            for name, as_name in GIVEN:
                for where in (run, base):
                    f = where / "out" / "timetables" / stem / ("%s_%s" % (stem, name))
                    if f.exists():
                        given.append((f, as_name))
                        break
            if len(given) != len(GIVEN):
                print("left out, nothing to place it with:", run.name)
                continue
            tar.add(fets[0], "%s/in/%s" % (run.name, fets[0].name))
            for f, as_name in given:
                tar.add(f, "%s/in/%s" % (run.name, as_name))
            tar.add(run / "options.txt", "%s/options.txt" % run.name)
            for f in sorted((run / "out").rglob("*")):
                if f.is_file() and f.parts[-3] in ("timetables", "csv"):
                    tar.add(f, "%s/out/%s" % (run.name, f.relative_to(run / "out")))
            n += 1
    print("packed %d runs" % n)


def main():
    if sys.argv[1] == "pack":
        return pack(pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3]))
    folder = pathlib.Path(sys.argv[2]).resolve()
    if sys.argv[1] == "random":
        fets = sorted(pathlib.Path(sys.argv[3]).resolve().glob("*.fet"))
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            for line in pool.map(lambda f: run_one(folder, "random", f.name, f), fets):
                print(line, flush=True)
        return
    names = sys.argv[3:] or list(SETS)
    jobs = [(s, c) for s in names for c in CASES]
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        for line in pool.map(lambda j: run_one(folder, *j), jobs):
            print(line, flush=True)


if __name__ == "__main__":
    main()

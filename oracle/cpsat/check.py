#!/usr/bin/env python3
"""Has FET itself confirm a timetable that solve.py made. Research prototype.

  check.py FILE.fet TIMES.json --fet FET-CL

Every activity is fixed to its time and room with constraints of 100%, and fet-cl is run on that. It succeeds only if the timetable breaks no
constraint of 100%. The weights of all others are divided by 1000, so that FET accepts any number of breaks and still counts them; the count
that it reports, times 1000, is the "soft" conflict total that FET would give to this timetable.
"""
import argparse
import glob
import json
import os
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

from problem import canonical

SCALE = 1000


def sub(e, tag, text):
    x = ET.SubElement(e, tag)
    x.text = str(text)


def locked(path, placed):
    root = canonical(path)
    days = [d.findtext("Name") for d in root.find("Days_List").findall("Day")]
    hours = [d.findtext("Name") for d in root.find("Hours_List").findall("Hour")]
    time, space = root.find("Time_Constraints_List"), root.find("Space_Constraints_List")
    for part in (time, space):
        for k in part:
            w = k.find("Weight_Percentage")
            if 0 < float(w.text) < 100:
                w.text = "%.6f" % (float(w.text) / SCALE)
    for a, (d, h, room, real) in placed.items():
        c = ET.SubElement(time, "ConstraintActivityPreferredStartingTime")
        for t, v in (("Weight_Percentage", 100), ("Activity_Id", a), ("Preferred_Day", days[d]), ("Preferred_Hour", hours[h]),
                     ("Day", days[d]), ("Hour", hours[h]), ("Permanently_Locked", "false"), ("Active", "true"), ("Comments", "")):
            if not t.startswith("Preferred"):
                sub(c, t, v)
        if room is not None:
            c = ET.SubElement(space, "ConstraintActivityPreferredRoom")
            sub(c, "Weight_Percentage", 100)
            sub(c, "Activity_Id", a)
            sub(c, "Room", room)
            if real:
                sub(c, "Number_of_Real_Rooms", len(real))
                for r in real:
                    sub(c, "Real_Room", r)
            sub(c, "Permanently_Locked", "false")
            sub(c, "Active", "true")
            sub(c, "Comments", "")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def check(path, placed, fet, limit=120):
    """{"valid": bool, "soft": conflicts or None, "message": ...}"""
    with tempfile.TemporaryDirectory(prefix="fetcheck-") as d:
        f = os.path.join(d, "locked.fet")
        with open(f, "wb") as fh:
            fh.write(locked(path, placed))
        r = subprocess.run([fet, "--inputfile=" + f, "--outputdir=" + d + "/out", "--timelimitseconds=%d" % limit, "--htmllevel=0"],
                           capture_output=True, text=True, errors="replace")
        ok = "Generation successful" in r.stdout
        return {"valid": ok, "soft": soft_total(d + "/out") * SCALE if ok else None, "message": "" if ok else r.stdout[-1500:]}


def soft_total(out):
    """The conflicts total in FET's own *_soft_conflicts.txt."""
    for f in glob.glob(out + "/**/*soft_conflicts.txt", recursive=True):
        m = re.search(r"Total(?: soft)? conflicts:?\s*([0-9.,]+)", open(f, encoding="utf-8").read(), re.I)
        if m:
            return float(m.group(1))
        raise ValueError(open(f, encoding="utf-8").read()[:500])
    raise ValueError("no soft conflicts file")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("times")
    ap.add_argument("--fet", required=True)
    a = ap.parse_args()
    r = check(a.file, json.load(open(a.times)), a.fet)
    print(json.dumps(r))
    sys.exit(0 if r["valid"] else 1)

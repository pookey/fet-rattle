#!/usr/bin/env python3
"""Checks schema.json, reading.json and the rules in docs/design/model.md against the original FET 7.14.1.

  tools/schema/verify.py WORK [EXAMPLES]
  tools/schema/verify.py WORK --again     compare with what the original wrote the last time

It makes .fet files in WORK (about 17,000: every constraint element with every form of its fields, then each with damaged
fields, and a small timetable damaged in every place), adds the .fet files below EXAMPLES, and has the original read and
write them all, with the docker image fet-readwrite:7.14.1 (tools/schema/reference/build.sh). Then it reads and writes them with
model.py and compares the written file, the messages with their line and column, and the descriptions of the constraints, and that
reading and writing that file again gives the same. Files
that the original aborts on are counted apart: there is nothing to compare. "ok once" is a file that the original writes but
then refuses to read, and "ok changes" one with a carriage return, which is read back as a line feed."""
import collections
import multiprocessing
import pathlib
import re
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
import model

IMAGE = "fet-readwrite:7.14.1"


def el(tag, *inside):
    return "<%s>%s</%s>\n" % (tag, "".join(str(i) for i in inside), tag)


def base(version, mode="Mornings_Afternoons", constraints="", small=False):
    """A made-up timetable with 10 (half) days, 8 hours and 40 activities."""
    nd, nh, na = (4, 3, 4) if small else (10, 8, 40)
    s = '<?xml version="1.0" encoding="UTF-8"?>\n<fet version="%s">\n' % version
    if mode:
        s += el("Mode", mode)
    s += el("Institution_Name", "A &amp; B") + el("Comments", "made up") + el("Number_of_Terms", 4) + el("Number_of_Days_Per_Term", 6)
    s += el("Days_List", el("Number_of_Days", nd), *[el("Day", el("Name", "d%d" % i), el("Long_Name", "day %d" % i)) for i in range(nd)])
    s += el("Hours_List", el("Number_of_Hours", nh), *[el("Hour", el("Name", "h%d" % i)) for i in range(nh)])
    if small:
        s += el("Real_Days_List", el("Number_of_Real_Days", 2), *[el("Real_Day", el("Name", "r%d" % i), el("Long_Name", "real %d" % i)) for i in range(2)])
        s += el("Real_Hours_List", el("Number_of_Real_Hours", 6), *[el("Real_Hour", el("Name", "rh%d" % i)) for i in range(6)])
    s += el("Subjects_List", *[el("Subject", el("Name", "s%d" % i), el("Long_Name", "S"), el("Code", "c"), el("Comments", "x")) for i in range(3)])
    s += el("Activity_Tags_List", *[el("Activity_Tag", el("Name", "t%d" % i), el("Printable", "false" if i else "true")) for i in range(4)], *[el("Activity_Tag", el("Name", "N%d" % i)) for i in (1, 2, 3)])
    s += el("Teachers_List", *[el("Teacher", el("Name", "T%d" % i), el("Mornings_Afternoons_Behavior", "Exclusive" if i else "Two days exception"), el("Target_Number_of_Hours", 7),
                                  el("Qualified_Subjects", el("Qualified_Subject", "s0"), el("Qualified_Subject", "s1"))) for i in range(3)])
    g1 = el("Group", el("Name", "G1"), el("Number_of_Students", 30), el("Subgroup", el("Name", "S1"), el("Number_of_Students", 10)), el("Subgroup", el("Name", "S2"), el("Comments", "c")))
    s += el("Students_List", el("Year", el("Name", "Y1"), el("Number_of_Students", 60), el("Number_of_Categories", 2), el("Category", el("Number_of_Divisions", 2), el("Division", "a"), el("Division", "b")),
                                el("Category", el("Number_of_Divisions", 1), el("Division", "q")), el("First_Category_Is_Permanent", "true"), el("Separator", "/"), g1, el("Group", el("Name", "G2"))),
            el("Year", el("Name", "Y2"), el("Group", el("Name", "G1")), el("Group", el("Name", "G3"), el("Subgroup", el("Name", "S2")), el("Subgroup", el("Name", "S4")))))
    s += el("Activities_List", *[el("Activity", el("Teacher", "T%d" % (i % 3)), el("Teacher", "T%d" % ((i + 1) % 3)) if i % 5 == 0 else "", el("Subject", "s%d" % (i % 3)),
                                    el("Activity_Tag", "t%d" % (i % 4)) if i % 3 else "", el("Students", ("G1", "Y2", "S4")[i % 3]) if i % 7 else "", el("Duration", 1 + i % 2),
                                    el("Total_Duration", 4 if 3 <= i <= 4 else 1 + i % 2), el("Id", i), el("Activity_Group_Id", 3 if 3 <= i <= 4 else 0),
                                    el("Number_of_Students", 9) if i % 4 == 0 else "", el("Active", "false" if i % 11 == 0 else "true"), el("Comments", "note" if i % 6 == 0 else "")) for i in range(1, na + 1)])
    s += el("Buildings_List", *[el("Building", el("Name", "B%d" % i), el("Code", "b")) for i in range(2)])
    s += el("Rooms_List", *[el("Room", el("Name", "R%d" % i), el("Building", "B0" if i % 2 else ""), el("Capacity", 20 + i)) for i in range(4)],
            el("Room", el("Name", "V"), el("Virtual", "true"), el("Number_of_Sets_of_Real_Rooms", 2), el("Set_of_Real_Rooms", el("Number_of_Real_Rooms", 2), el("Real_Room", "R0"), el("Real_Room", "R1")),
               el("Set_of_Real_Rooms", el("Number_of_Real_Rooms", 1), el("Real_Room", "R2"))))
    if small:
        constraints = el("Time_Constraints_List", el("ConstraintBasicCompulsoryTime", el("Weight_Percentage", 100), el("Active", "true"), el("Comments", ""))) + el("Space_Constraints_List", el("ConstraintBasicCompulsorySpace", el("Weight_Percentage", 100)))
        constraints += el("Timetable_Generation_Options_List", el("GroupActivitiesInInitialOrder", el("Number_of_Activities", 2), el("Activity_Id", 1), el("Activity_Id", 2), el("Active", "false"), el("Comments", "g")))
    return s + constraints + "</fet>\n"


NAMES = {"Teacher": ["T0", "T1"], "StudentsSet": ["G1", "Y2"], "Subject": ["s0", "s1"], "ActivityTag": ["t0", "t1"], "Room": ["R0", "V"], "Building": ["B0", "B1"]}


class Make:
    """Files with constraints. Each activity is used once, since some constraints can be had once for each activity."""

    def __init__(self):
        self.next = 0

    def id(self):
        self.next = self.next % 40 + 1
        return self.next

    def slot(self, o, i, name=None):
        return el(name or o["tags"][0], el(o.get("day", ["Day"])[i % len(o.get("day", "1"))], "d%d" % i), el(o.get("hour", ["Hour"])[i % len(o.get("hour", "1"))], "h%d" % (i + 1)))

    def good(self, o, tag, v, p):
        """The elements of one operation in variant v."""
        op = o["op"]
        size = 2 + v % 2
        if op == "weight":
            return el(tag, ("100", "55.5", "0.0078125", "1,000")[v % 4])
        if op in ("active", "true_only", "true_false", "empty_days_old"):
            return el(tag, "false" if v % 2 else "true")
        if op == "false_only":
            return el(tag, "true" if v % 2 else "false")
        if op == "comments":
            return el(tag, "c%d &lt;%%2&gt;" % v if v % 2 else "")
        if op == "compulsory" or op == "yes_no":
            return el(tag, ("yes", "no", "true", "maybe")[v % 4])
        if op == "fixed_weight":
            return el(tag, "3")
        if op in ("int", "int_plus_one", "int_not_zero", "int_inform"):
            return el(tag, (1, 2, 0, 20)[v % 4])
        if op in ("int_range", "min_activities"):
            return el(tag, 1 + v % 2)
        if op in ("count", "tag_count", "room_count"):
            f = next((c["field"] for c in p["checks"] if c.get("counter") == o["counter"] and c["check"] == "count"), None)
            return el(tag, size if f else 1)
        if op == "duration":
            return el(tag, v if v % 2 else "")
        if op == "activity_id":
            return el(tag, self.id())
        if op == "activity_ids":
            return "".join(el(tag, self.id()) for _ in range(size))
        if op == "activity_id_set":
            return el(tag, el("Number_of_Activities", size), *[el("Activity_Id", self.id()) for _ in range(size)])
        if op == "tags":
            return "".join(el(tag, "t%d" % i) for i in range(size))
        if op == "rooms":
            return "".join(el(tag, "R%d" % i) for i in range(size))
        if op in ("interval_start", "day"):
            return el(tag, ("d%d" if op == "day" else "h%d") % (v % 3))
        if op == "interval_end":
            return el(tag, "" if v % 2 else "h5")
        if op in ("start_day", "end_day"):
            return el(tag, "Afternoon" if op == "end_day" and v % 3 or v % 3 == 2 else "Morning")
        if op in ("slots", "slots_last"):
            return "".join(self.slot(o, i, tag) for i in range(size))
        if op == "slot":
            self.next += 1
            return self.slot(o, self.next % 7, tag)
        if op == "slot_sets":
            return "".join(el(tag, el("Number_of_Selected_Time_Slots", i + 1), *[self.slot(o, i + j, "Selected_Time_Slot") for j in range(i + 1)]) for i in range(size))
        if op == "name":
            return el(tag, "" if o["optional"] and v % 3 == 2 else NAMES[o["of"]][v % 2])
        raise SystemExit("unknown operation " + op)

    def pick(self, p, v):
        """One way to write each field: the parts as (operation, text)."""
        groups = collections.OrderedDict()
        for o in p["elements"]:
            key = "weight" if o["op"] in ("weight", "fixed_weight", "compulsory") else o.get("field") if o["op"] not in ("start_day", "end_day") else o["op"]
            groups.setdefault(key or (o["op"], o.get("counter")), []).extend((o, t) for t in o["tags"])
        parts = []
        for ways in groups.values():
            o, t = ways[v % len(ways)]
            parts.append((o, t, self.good(o, t, v // len(ways) if len(ways) > 1 else v, p)))
        parts.sort(key=lambda x: x[0]["op"] not in ("count", "tag_count", "room_count"))
        return parts

    def special(self, tag, v):
        """The seven readers that are not data."""
        w = ("", el("Weight_Percentage", "90"), el("Weight_Percentage", "100"))[v % 3] + (el("Active", "false") + el("Comments", "c") if v % 2 else "")
        if "NotAvailable" in tag or "Break" in tag:
            who = {"ConstraintTeacherNotAvailable": el(("Teacher", "Teacher_Name")[v % 2], "T%d" % (v % 2)), "ConstraintStudentsSetNotAvailable": el("Students", ("G1", "Y2")[v % 2]),
                   "ConstraintRoomNotAvailable": el(("Room", "Room_Name")[v % 2], "R%d" % (v % 2))}.get(tag, "")
            return [w, who, el("Day", "d%d" % (v // 2)), el("Start_Hour", "h%d" % (v % 3)), el("End_Hour", ("h2", "h5", "end", "h1")[v % 4])]
        old = (el("Compulsory", "yes"), el("Weight", "2"), el("Compulsory", "no"), "")[v // 2 % 4] if v % 3 == 0 else ""
        lock = ("", el("Permanently_Locked", "true"), el("Permanently_Locked", "no"), el("Permanently_Locked", "q"))[v % 4]
        if "Room" in tag:
            return [w + old, lock, el("Activity_Id", self.id()), el("Room", "V" if v % 2 else "R1")] + ([el("Number_of_Real_Rooms", 2), el("Real_Room", "R1"), el("Real_Room", "R2")] if v % 2 else [])
        return [w + old, lock, el("Activity_Id", self.id()), el("Preferred_Day" if v % 2 else "Day", "d%d" % v) if v != 3 else "", el("Preferred_Hour" if v % 2 else "Hour", "h%d" % (v % 8)) if v not in (3, 4, 5) else ""]


def damage(text):
    """The elements of a part with something wrong, one at a time."""
    yield ""
    yield text + text
    for m in re.finditer(r"<(\w+)>([^<]*)</\1>", text):
        for bad in ("zzz", "-5", "99999", "", "0"):
            if bad != m[2]:
                yield text[:m.start(2)] + bad + text[m.end(2):]
        yield text[:m.start()] + text[m.end():]
        yield text[:m.start()] + "<Unknown>1</Unknown>" + text[m.end():]
        yield text[:m.end()] + m[0] + text[m.end():]


def make(folder):
    """Writes the files."""
    n = 0

    def save(name, text):
        nonlocal n
        n += 1
        if (folder / (name + ".fet")).exists():
            raise SystemExit("two files are called " + name)
        (folder / (name + ".fet")).write_text(text, encoding="utf-8", newline="")

    done = set()
    for part, rows in model.READING["elements"].items():
        wrap = "Time_Constraints_List" if part == "time" else "Space_Constraints_List"
        for row in rows:
            tag, reader = row["tag"], row["reader"]
            versions = {"new": [("7.14.1", "Mornings_Afternoons"), ("5.40.0", None)], "old": [("5.40.0-ma", None)]}.get(row["when"], [("7.14.1", "Mornings_Afternoons"), ("7.14.1", "Official"), ("5.40.0-ma", None), ("4.2.1", None)])
            p = model.READING["readers"].get(reader) if reader else None
            for k, (version, mode) in enumerate(versions):
                m, body = Make(), ""
                for v in range(8 if p and p.get("special") else 6 if p else 2):
                    inside = m.special(tag, v) if p and p.get("special") else [x[2] for x in m.pick(p, v)] if p else ["<Any>1</Any>"]
                    body += el(tag, *inside)
                save("good-%s-%s-%s-%d" % (part, tag, row["when"], k), base(version, mode, el(wrap, body)))
            if p and (reader, part) not in done:
                done.add((reader, part))
                version, mode = versions[0]
                m = Make()
                parts = m.special(tag, 1) if p.get("special") else [x[2] for x in m.pick(p, 1) if x[0]["op"] not in ("comments", "active") and (x[0]["op"] != "weight" or len(done) < 20)]
                k = 0
                for i, text in enumerate(parts):
                    if not text:
                        continue
                    for bad in damage(text):
                        save("bad-%s-%d" % (reader, k), base(version, mode, el(wrap, el(tag, *(parts[:i] + [bad] + parts[i + 1:])))))
                        k += 1
    small = base("7.14.1", small=True)
    for k, v in enumerate(("", "x", "1.2", "3.0.0", "4.99.9", "5.0.0", "5.1.0-ma", "5.1.0-ma2", "5.1.0-max", "5.1.0-morocco", "5.1.0-morocco_x", "5.1.0-algeria-1", "5.1.0-bp", "5.1.0-mathmake", "5.1.0-mathmake9", "6.0.0", "6.0.0-ma", "7.14.0", "7.14.1", "7.14.2", "8.0.0", "7.13.99", "99999999999.0.0", "7.14.1 ")):
        for mode in ("", "x"):
            s = base(v, small=True)
            save("version-%d%s" % (k, mode), s if mode else re.sub("<Mode>.*?</Mode>|<Real_Days_List>.*?</Real_Days_List>|<Mornings_Afternoons_Behavior>.*?</Mornings_Afternoons_Behavior>", "", s, flags=re.S))
    k = 0
    for bad in damage(small[small.index("<Mode>"):small.rindex("</fet>")]):
        if bad and k > 0:  # the first two are nothing at all and everything twice
            save("small-%d" % k, small[:small.index("<Mode>")] + bad + "</fet>\n")
        k += 1
    for tag in sorted(set(re.findall(r"<(\w+)>", small))):  # elements with others inside: without them, and the first one twice
        whole = re.search(r"<%s>.*?</%s>\n" % (tag, tag), small, re.S)
        if re.search("<", whole[0][1:-len(tag) - 4]):
            save("without-" + tag, small[:whole.start()] + small[whole.end():])
            save("twice-" + tag, small[:whole.end()] + whole[0] + small[whole.end():])
            save("empty-" + tag, small[:whole.start()] + "<%s/>" % tag + small[whole.end():])
            save("text-" + tag, small[:whole.start()] + "<%s>zzz</%s>" % (tag, tag) + small[whole.end():])
    old = {"Number": ["<Number_of_Days>4</Number_of_Days>", "<Number>4</Number>"], "hours": ["<Number_of_Hours>3</Number_of_Hours>", "<Number>3</Number>"], "hours2": ["<Number_of_Hours>3</Number_of_Hours>", "<Number>2</Number>"],
           "bare": ["<Hour>", "<Name>bare</Name><Hour>"], "subjecttags": ["Activity_Tag", "Subject_Tag"], "students": ["<Number_of_Students>9</Number_of_Students>", "<Number_Of_Students>9</Number_Of_Students>"], "weekly": ["<Duration>", "<Weekly>1</Weekly><Biweekly/><Fortnightly>x</Fortnightly><Duration>"],
           "equipment": ["<Rooms_List>", "<Equipments_List><Equipment><Name>e</Name></Equipment></Equipments_List><Rooms_List>"], "roomtype": ["<Capacity>", "<Type>x</Type><Equipment>e</Equipment><Capacity>"],
           "active": ["<Active>true</Active>", "<Active>maybe</Active>"], "entities": ["<Name>s0</Name>", "<Name>&#65;<![CDATA[<&>]]><!-- c -->\r\nz</Name>"],
           "return": ["<Comments>g</Comments>", "<Comments>g&#13;h</Comments>"],
           "names-first": ["<Name>G1</Name>\n<Number", "<Subgroup><Name>S9</Name></Subgroup><Name>G1</Name>\n<Number"], "names-late": ["<Name>G1</Name>\n</Group>", "<Subgroup><Name>S9</Name></Subgroup><Name>G1</Name>\n</Group><Group><Name>G8</Name><Subgroup><Name>S9</Name></Subgroup></Group>"]}
    for name, (a, b) in old.items():
        save("old-" + name, small.replace(a, b))
    days = "".join(el("Exception_Teachers_%s_List" % d, el("Teacher", "T%d" % i) if i % 2 else el("Teacher", el("Name", "T%d" % i))) for i, d in enumerate(("One_Day", "Two_Days", "Three_Days")))
    for k, v in enumerate(("5.1.0", "5.1.0-morocco", "5.1.0-algeria")):
        save("exceptions-%d" % k, base(v, "Official", small=True).replace("</Teachers_List>\n", "</Teachers_List>\n" + days))
    numbers = ["0.0078125", "12.3456785", "97.123456789", "1e1", "1E+1", ".5", "5.", "+5", "-0.0", "-0.0000001", "100.0000001", "100.00001", "1,5", "1,000", "1,000.5", "12,34", "0x10", "inf", "nan", " 50 ", "", "abc",
               "0.0000005", "0.0000015", "33.3333335", "1e400", "1e-400", "99.9999995", "--5", "5 0", "1_0", "1e", "infinity", "50%", "0.1234565", "64.0000005", "\t7\n", "0,050", ",5", "1,000,000", "1e1.5", "."]
    save("numbers", base("7.14.1", constraints=el("Time_Constraints_List", *[el("ConstraintTeachersMaxGapsPerWeek", el("Weight_Percentage", x), el("Max_Gaps", x), el("Comments", x)) for x in numbers])))
    ints = ["5", "05", " 5 ", "+5", "-5", "5.0", "", "abc", "2147483647", "2147483648", "-2147483648", "-2147483649", "1e1", "0x5", "1 2", "+ 5", "1,000", "+-5", "\t5\n", "-0"]
    save("ints", base("7.14.1", "Official").replace("<Teachers_List>", "<Teachers_List>" + "".join(el("Teacher", el("Name", "n%d" % i), el("Target_Number_of_Hours", x)) for i, x in enumerate(ints))))
    return n


def messages(folder):
    """The messages that the original showed, without its buttons."""
    out = []
    for name in ("warnings.txt", "errors.txt"):  # an error is the last message, since reading ends with it
        text = (folder / name).read_text(encoding="utf-8") if (folder / name).exists() else ""
        for m in re.finditer(r"^\ufeff?Title: (.*?)\nMessage: (.*?)(?=^\ufeff?Title: |\Z)", text, re.S | re.M):
            out.append((m[1], re.split(r"\nButton 0 text: ", m[2])[0].rstrip("\n")))
    return out


def compare(job):
    source, out = job
    name = source.stem
    data = source.read_bytes()
    x = model.Reader(data)
    try:
        r = x.read()
        status = "exit 0" if r else "exit 1"
        text = r.write() if r else None
        again = model.Reader(text.encode()).read() if r else None
        if again and again.write() != text:
            if "\r" not in text:
                return name, "written again", "", ""
            return name, None, "ok changes", 0
        desc = "".join(r.short(c) + "\n" + r.long(c) + "\n" for c in r.time + r.space) if r else None
    except Exception as e:
        r, status, text, desc = None, "%s: %s" % (type(e).__name__, e), None, None
    want = (out / (name + ".status")).read_text().strip()
    if want.startswith("signal"):
        return name, None, "aborts", 0  # the original stops at one of its own assertions; model.md says what the port does
    if status != want:
        return name, "status", want, status
    got = [(a, b.rstrip("\n")) for a, b in x.messages]
    theirs = messages(out / name)
    if got != theirs:
        i = next((i for i, (a, b) in enumerate(zip(got, theirs)) if a != b), min(len(got), len(theirs)))
        return name, "messages", str(theirs[i:i + 1]), str(got[i:i + 1])
    if r:
        for what, mine, path in (("file", text, out / (name + ".fet")), ("descriptions", desc, out / (name + ".text"))):
            if what == "descriptions" and not path.exists():
                return name, "no descriptions", "", ""
            original = path.read_bytes().decode()
            if original != mine:
                a, b = original.split("\n"), mine.split("\n")
                i = next((i for i, (p, q) in enumerate(zip(a, b)) if p != q), min(len(a), len(b)))
                return name, what, "line %d: %s" % (i + 1, "|".join(a[i:i + 2])), "|".join(b[i:i + 2])
    return name, None, "refused" if not r else "ok" if again else "ok once", len(got)


def main():
    work = pathlib.Path(sys.argv[1]).resolve()
    source, out = work / "in", work / "out"
    if "--again" in sys.argv:
        return report(source, out)
    for d in (source, out):
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True)
    print("made files:", make(source), flush=True)
    if len(sys.argv) > 2:
        root = pathlib.Path(sys.argv[2])
        examples = sorted(root.rglob("*.fet"))
        for f in examples:
            shutil.copyfile(f, source / ("example-" + "__".join(f.relative_to(root).parts)))
        print("examples:", len(examples), flush=True)
    subprocess.run(["docker", "run", "--rm", "--network", "none", "--cpus", "2", "-v", "%s:/in:ro" % source, "-v", "%s:/out" % out, IMAGE, "/in", "/out", "text"], check=True)
    report(source, out)


def report(source, out):
    jobs = [(f, out) for f in sorted(source.glob("*.fet"))]
    with multiprocessing.Pool(4) as pool:
        rows = pool.map(compare, jobs, chunksize=20)
    total, bad = collections.Counter(), [r for r in rows if r[1]]
    for name, what, theirs, mine in rows:
        total[(re.split(r"-", name)[0], what or theirs)] += 1
    for (group, what), n in sorted(total.items()):
        print("%-12s %-14s %d" % (group, what, n))
    shown = collections.Counter()
    for r in bad:
        kind = re.sub(r"-.*|\d+", "", r[0]) + r[1] + re.sub(r"\d+", "", r[2])[:60]
        shown[kind] += 1
        if shown[kind] > 2 or len(shown) > 60:
            continue
        print("DIFFERS %s: %s\n  original: %s\n  model:    %s" % r)
    aborts = sum(r[2] == "aborts" for r in rows)
    print("%d of %d files are the same; the original aborts on %d" % (len(rows) - len(bad) - aborts, len(rows), aborts))
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()

"""The .fet reader and writer of FET 7.14.0 as a small Python model, driven by schema.json and reading.json. It exists to check
those files and docs/design/model.md against the original (see verify.py); it is not part of the port.

Derived from FET (Free Timetabling Software) 7.14.0 by Liviu Lalescu, Volker Dirr and contributors, licensed AGPL-3.0:
Rules::read, the constraint readers and Rules::write (src/engine/rules.cpp), and the description functions."""
import json
import pathlib
import re
import xml.parsers.expat
from decimal import ROUND_HALF_UP, Decimal

HERE = pathlib.Path(__file__).resolve().parent
TYPES = {c["name"]: c for c in json.load(open(HERE / "schema.json", encoding="utf-8"))["constraints"]}
READING = json.load(open(HERE / "reading.json", encoding="utf-8"))
DISPATCH = {p: {} for p in ("time", "space")}
for _p, _rows in READING["elements"].items():
    for _r in _rows:
        DISPATCH[_p].setdefault(_r["tag"], []).append(_r)
MAX_CAPACITY = 30000
W, I = "FET warning", "FET information"
LOCKED = ("Explanation: starting with version 5.8.0 (January 2009), the constraint activity preferred %s has a new tag, 'permanently locked' (true or false). "
          "It is recommended to make the tag 'permanently locked' true for the constraints you need to be not modifiable from the 'Timetable' menu and leave this tag false "
          "for the constraints you need to be modifiable from the 'Timetable' menu (the 'permanently locked' tag can be modified by editing the constraint from the 'Data' menu). "
          "This way, when viewing the timetable and locking/unlocking some activities, you will not unlock the constraints which need to be locked all the time.")


# ---- numbers

def number(x):
    """CustomFETString::number: 6 decimals, exact ties away from zero, no trailing zeros, no minus before zero."""
    s = format(Decimal(x).quantize(Decimal("0.000001"), ROUND_HALF_UP), "f").rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def to_int(s):
    t = s.strip(" \t\n\r\f\v")
    return int(t) if re.fullmatch(r"[-+]?[0-9]+", t) and -2**31 <= int(t) < 2**31 else 0


def to_double(s):
    """customFETStrToDouble; None stands for a value that isn't finite."""
    t = s.strip(" \t\n\r\f\v")
    if re.fullmatch(r"[-+]?(inf|nan)", t, re.I):
        return None
    m = re.fullmatch(r"([-+]?)([0-9,]*)(\.[0-9]*)?([eE][-+]?[0-9]+)?", t)
    if not m or not re.search(r"[0-9]", m[2] + (m[3] or "")):
        return 0.0
    if "," in m[2]:
        if not re.fullmatch(r"[0-9]{1,3}(,[0-9]{3})+", m[2]):
            return 0.0
        t = t.replace(",", "")
    x = float(t)
    return None if x in (float("inf"), float("-inf")) else float(number(x))


# ---- XML

class Element:
    def __init__(self, name, start_end):
        self.name, self.start_end, self.end_end, self.items = name, start_end, 0, []


class Broken(Exception):
    pass


def parse(data):
    """The tree, with the byte offset after each tag. Only for well-formed files."""
    p, stack, root = xml.parsers.expat.ParserCreate(), [], []
    p.buffer_text = True

    def start(name, attrs):
        i, quote = p.CurrentByteIndex, 0
        while data[i] != 62 or quote:
            quote = 0 if data[i] == quote else quote or (data[i] if data[i] in b"\"'" else 0)
            i += 1
        e = Element(name, i + 1)
        e.attrs, e.empty = attrs, data[i - 1] == 47
        (stack[-1].items if stack else root).append(e)
        stack.append(e)

    def end(name):
        e = stack.pop()
        e.end_end = e.start_end if e.empty else data.index(b">", p.CurrentByteIndex) + 1

    p.StartElementHandler, p.EndElementHandler = start, end
    p.CharacterDataHandler = lambda t: stack[-1].items.append(t)
    try:
        p.Parse(data, True)
    except xml.parsers.expat.ExpatError as e:
        raise Broken(str(e))
    return root[0]


# ---- reading

class Fail(Exception):
    """The reader of one constraint gives up after an error."""


class Reader:
    def __init__(self, data):
        self.data = data[3:] if data.startswith(b"\xef\xbb\xbf") else data
        self.messages, self.error, self.pos, self.unknown = [], None, 0, []

    def where(self):
        """Line from 1 and UTF-16 units read of it."""
        before = self.data[:self.pos].replace(b"\r\n", b"\n").replace(b"\r", b"\n")
        return before.count(b"\n") + 1, len(before[before.rfind(b"\n") + 1:].decode().encode("utf-16-le")) // 2

    def tell(self, title, text):
        self.messages.append((title, text))

    def fail(self, text):
        """raiseError: nothing more is read, and a later error replaces this one."""
        self.error = text

    def stop(self, text):
        self.fail(text)
        raise Fail()

    def children(self, e):
        """readNextStartElement: the child elements, until an error."""
        for c in e.items:
            if self.error:
                return
            if isinstance(c, Element):
                self.pos = c.start_end
                yield c
        if not self.error:
            self.pos = e.end_end

    def text(self, e):
        """readElementText."""
        if self.error:
            return ""
        out = ""
        for c in e.items:
            if isinstance(c, Element):
                self.pos = c.start_end
                self.fail("Expected character data.")
                return out
            out += c
        self.pos = e.end_end
        return out

    def skip(self, e):
        if not self.error:
            self.pos = e.end_end

    def other(self, e):
        line, column = self.where()
        self.unknown.append("Line %d, column %d: %s" % (line, column, e.name))
        self.skip(e)

    # -- the whole file

    def read(self):
        """The rules, or None."""
        try:
            root = parse(self.data)
        except Broken:
            raise
        if root.name not in ("fet", "FET"):
            self.tell(W, "File is incorrect...it cannot be opened")
            return None
        self.version(root.attrs.get("version", ""))
        r = self.r = Rules(self.mode)
        self.locked_time = self.locked_space = False
        for e in self.children(root):
            f = getattr(self, "read_" + e.name, None)
            if f:
                f(e)
            else:
                self.other(e)
        if self.error:
            line, column = self.where()
            self.tell(W, "Could not read file - XML parse error at line %d, column %d:\n%s" % (line, column, self.error))
            return None
        if self.unknown:
            n = len(self.unknown)
            s = ("There are %d unrecognized XML tags in your input file. They are written below. Your file will be opened, but these tags will be ignored and they probably represent mistakes in your input file:" % n
                 if n > 1 else "There is an unrecognized XML tag in your input file. It is written below. Your file will be opened, but this tag will be ignored and it probably represents a mistake in your input file:")
            self.tell(I, s + "\n\n" + "\n".join(self.unknown))
        if r.mode == "Mornings_Afternoons":
            n = len(r.days) // 2
            if r.real_days is None or len(r.real_days) != n:
                r.real_days = [(r.days[2 * i][0], "") for i in range(n)]
            if r.real_hours is None or len(r.real_hours) != 2 * len(r.hours):
                r.real_hours = [(h[0] + " AM", "") for h in r.hours] + [(h[0] + " PM", "") for h in r.hours]
        return r

    def version(self, v):
        m = re.match(r"([0-9]+)\.([0-9]+)\.([0-9]+)(.*)$", v)
        self.mode, self.old, self.old_ma = "Official", False, False
        if not m:
            self.tell(W, "File contains a version numbering scheme which is not matched by v.v.va (3 numbers separated by points, followed by any string a, which may be empty). File will be opened, but you are advised to check the version of the .fet file (in the beginning of the file). If this is a FET bug, please report it\n\nIf you are opening a file older than FET format version 5, it will be converted to latest FET data format")
            return
        n = tuple(to_int(m[i]) for i in (1, 2, 3))
        self.old = n[0] < 6
        if n[0] < 5:
            self.tell(I, "Opening older file - it will be converted to latest format, automatically assigning weight percentages to constraints and dropping parity (weekly/fortnightly) for activities. You are advised to make a backup of your old file before saving in new format.\n\nPlease note that the default weight percentage of constraints min days between activities will be 95% (mainly satisfied, not always) and 'consecutive if on the same day' will be set to true (meaning that if the activities are on the same day, they will be placed continuously, in a bigger duration activity). If you want, you can modify this percent to be 100%, manually in the fet input file or from the interface")
        elif n[0] == 5:
            self.kind = next((k for k in ("ma", "morocco", "algeria", "bp", "mathmake") if re.match("-" + k + "($|[-_0-9])", m[4])), "")
            half = " Some constraints will be renamed. The new style will refer to half days as 'days' and to real days as 'real days'."
            custom = {"ma": "MA version for mornings-afternoons,", "morocco": "Morocco version for mornings-afternoons,", "algeria": "Algeria version for mornings-afternoons,", "bp": "BP (block-planning) version,", "mathmake": "mathmake (terms) version,"}
            s = "Opening an older file - it will be converted to the latest format. FET detected that this file was generated with a "
            if self.kind:
                self.old_ma = self.kind in ("ma", "morocco", "algeria")
                s += "custom FET-5-%s because the file version contains the string '-%s'.%s Please be very careful and check once more the list of your constraints." % (custom[self.kind], self.kind, half if self.old_ma else "")
                self.mode = "Mornings_Afternoons" if self.old_ma else "Block_Planning" if self.kind == "bp" else "Terms"
            else:
                s += "FET-5 version. After opening, please check your constraints."
            self.tell(I, s + " If this is not true, please report the bug.\n\nIt is advisable to keep a backup copy of your old file.")
        if n > (7, 14, 0):
            self.tell(I, "Opening a file generated with a newer version than your current FET software ... file will be opened but it is recommended to update your FET software to the latest version\n\nYour FET version: 7.14.0, file version: %s" % v)

    kind = ""

    def read_Mode(self, e):
        t = self.text(e)
        if t in ("Official", "Mornings_Afternoons", "Block_Planning", "Terms"):
            self.r.mode = t
        else:
            self.fail("Incorrect mode - it has to be Official, Mornings_Afternoons, Block_Planning, or Terms.")

    def read_Institution_Name(self, e):
        self.r.institution = self.text(e)

    def read_Comments(self, e):
        self.r.comments = self.text(e)

    def small(self, e, name):
        n = to_int(self.text(e))
        if n <= 0:
            self.fail(name + " is incorrect")
        elif n > 1000:
            self.fail(name + " is too large. Maximum allowed is 1000.")
        return n

    def read_Number_of_Terms(self, e):
        self.r.terms = self.small(e, e.name)

    def read_Number_of_Days_Per_Term(self, e):
        self.r.days_per_term = self.small(e, e.name)

    def names(self, e, number_tag, item, least, most, large_name, bare, long_limit_by_names, hours=False):
        """Days_List, Real_Days_List, Hours_List and Real_Hours_List: (name, long name) pairs."""
        short, long, count, tag = [], [], None, number_tag

        def add(x, to, limit_of):
            if len(limit_of) >= most:
                self.fail("Too many %s items. Maximum allowed is %d." % (x.name, most))
                self.skip(x)
            else:
                to.append(self.text(x))

        for x in self.children(e):
            if x.name in ("Number", number_tag):
                tag = x.name
                count = to_int(self.text(x))
                if count < least:
                    self.fail(tag + " is incorrect")
                elif count > most:
                    self.fail("%s is too large. Maximum allowed is %d." % (large_name or tag, most))
            elif x.name == "Name" and bare:
                add(x, short, short)
            elif x.name == item:
                for y in self.children(x):
                    if y.name == "Name":
                        add(y, short, short)
                    elif y.name == "Long_Name":
                        add(y, long, short if long_limit_by_names else long)
                    else:
                        self.other(y)
            else:
                self.other(x)
        if self.error:
            return [], count
        differ = e.name + ": " + tag + " and the number of %s read do not correspond"
        if count is None:
            self.fail(tag + " not found")
        elif hours and tag == "Number":
            if len(short) not in (count, count + 1):
                self.fail(differ % "Name")
            long = (long + [""] * count)  # added after any that were read
        elif len(short) != count:
            self.fail(differ % "Name")
        elif long and len(long) != count:
            self.fail(differ % "Long_Name")
        return ([], count) if self.error else ([(short[i], long[i] if long else "") for i in range(count)], count)

    def read_Days_List(self, e):
        self.r.days = self.names(e, "Number_of_Days", "Day", 1, 1000, None, True, False)[0]

    def read_Real_Days_List(self, e):
        self.r.real_days = self.names(e, "Number_of_Real_Days", "Real_Day", 0, 500, None, False, True)[0]

    def read_Hours_List(self, e):
        self.r.hours = self.names(e, "Number_of_Hours", "Hour", 1, 1440, "Number", True, False, True)[0]

    def read_Real_Hours_List(self, e):
        self.r.real_hours = self.names(e, "Number_of_Real_Hours", "Real_Hour", 0, 2880, "Number", False, True)[0]

    def entities(self, e, item, what, into, fields, extra=None, start=None, end=None):
        """A list of entities with unique names: text fields, and a function for the rest."""
        added = 0
        for x in self.children(e):
            if x.name != item:
                self.other(x)
                continue
            d = {f: "" for f in ("Name", "Long_Name", "Code", "Comments")}
            d.update(start() if start else {})
            for y in self.children(x):
                if y.name in fields:
                    d[y.name] = self.text(y)
                elif not (extra and extra(y, d)):
                    self.other(y)
            if end and end(d):
                continue
            if d["Name"] in into:
                self.tell(W, "Duplicate %s %s found - ignoring" % (what, d["Name"]))
            else:
                into[d["Name"]] = d
                added += 1
        if added != len(into):  # there were some before, from a list like this one
            self.fail(e.name + " is incorrect")

    ALL = ("Name", "Long_Name", "Code", "Comments")

    def read_Subjects_List(self, e):
        self.entities(e, "Subject", "subject", self.r.subjects, self.ALL)

    def read_Buildings_List(self, e):
        self.entities(e, "Building", "building", self.r.buildings, self.ALL)

    def read_Subject_Tags_List(self, e):
        self.tell(I, "Your file contains subject tags list, which is named in versions>=5.5.0 activity tags list")
        self.entities(e, "Subject_Tag", "activity tag", self.r.tags, ("Name", "Comments"), start=lambda: {"Printable": True})

    def read_Activity_Tags_List(self, e):
        def extra(y, d):
            if y.name == "Printable":
                d["Printable"] = self.text(y) == "true"
                return True
        self.entities(e, "Activity_Tag", "activity tag", self.r.tags, self.ALL, extra, lambda: {"Printable": True})

    BEHAVIOR = ("Unrestricted", "Exclusive", "One day exception", "Two days exception", "Three days exception", "Four days exception", "Five days exception")

    def read_Teachers_List(self, e):
        def extra(y, d):
            if y.name == "Mornings_Afternoons_Behavior":
                t = self.text(y)
                if t in self.BEHAVIOR:
                    d["Behavior"] = t
            elif y.name == "Target_Number_of_Hours":
                d["Target"] = to_int(self.text(y))
            elif y.name == "Qualified_Subjects":
                for z in self.children(y):
                    if z.name != "Qualified_Subject":
                        self.other(z)
                        continue
                    t = self.text(z)
                    if t in d["Qualified"]:
                        self.fail("The teacher %s has duplicate qualified subject %s." % (d["Name"], t))
                    elif t not in self.r.subjects:
                        self.fail("The teacher %s has attached an nonexistent qualified subject %s. Please note that starting with FET version 5.30.0 the list of subjects (tag <Subjects_List> in the .fet XML file) must appear before the list of teachers (tag <Teachers_List> in the .fet XML file)" % (d["Name"], t))
                    else:
                        d["Qualified"].append(t)
            else:
                return False
            return True
        start = lambda: {"Behavior": {"morocco": "Exclusive", "algeria": "Unrestricted"}.get(self.kind, ""), "Target": 0, "Qualified": []}
        self.entities(e, "Teacher", "teacher", self.r.teachers, self.ALL, extra, start)

    def exceptions(self, e, value):
        for x in self.children(e):
            if x.name != "Teacher":
                self.other(x)
                continue
            first = next(iter(x.items), None)
            if isinstance(first, str):
                name = first
                self.skip(x)
            else:
                name = ""
                for y in self.children(x):
                    if y.name == "Name":
                        name = self.text(y)
                    else:
                        self.other(y)
            self.r.teachers[name]["Behavior"] = value

    def read_Exception_Teachers_One_Day_List(self, e):
        self.r.mode = "Mornings_Afternoons"
        for t in self.r.teachers.values():
            if t["Behavior"] in ("", "Unrestricted"):
                t["Behavior"] = "Exclusive"
        if self.kind != "morocco":
            self.tell(I, "You are opening an old Morocco file. All the teachers will have mornings-afternoons behavior 'Exclusive mornings/afternoons' by default, and the exceptions will be recognized correctly. If this is a mistake and your file is not an old Morocco file, please report the bug. (The program detected this because your file contains the section 'Exception_Teachers_One_Day_List'.)\n\nPlease note that if you save now your file, you won't be able to open it correctly again later using the old version of FET Morocco.")
        self.exceptions(e, "One day exception")

    def read_Exception_Teachers_Two_Days_List(self, e):
        self.exceptions(e, "Two days exception")

    def read_Exception_Teachers_Three_Days_List(self, e):
        self.exceptions(e, "Three days exception")

    def read_Exception_Teachers_Four_Days_List(self, e):
        self.exceptions(e, "Four days exception")

    def read_Exception_Teachers_Five_Days_List(self, e):
        self.exceptions(e, "Five days exception")

    # -- students

    def students_set(self, x, level, above):
        """Reads a year, group or subgroup. It joins the set above it, or the list of years, when its name is read; a group or
        subgroup with a name that was read before isn't read further, and the earlier one joins instead."""
        kinds = ("year", "group", "subgroup")
        s = {"Level": level, "Name": "", "Long_Name": "", "Code": "", "Comments": "", "Number": 0, "Below": [], "Categories": [], "Permanent": False, "Separator": " ", "Read": set(), "Fresh": []}
        names, readc, metc = 0, -1, 0
        if level == 0:
            self.r.years.append(s)
        for y in self.children(x):
            if y.name == "Name":
                names += 1
                if names >= 2:
                    self.fail("The field 'Name' occurs more than once in the students %s's description." % kinds[level])
                t = self.text(y)
                old = self.r.students.get(t)
                if old and (level == 0 or old["Level"] != level):
                    self.fail("Trying to add %s %s, which is already added as another %s." % (kinds[level], t, kinds[old["Level"]]))
                elif old and t in above[-1]["Read"]:
                    place = "year " + above[0]["Name"] + (", group " + above[1]["Name"] if level == 2 else "")
                    self.fail("Trying to add %s %s in %s but it is already added." % (kinds[level], t, place))
                if level:
                    above[-1]["Read"].add(t)
                    if old:
                        for n in s["Fresh"]:  # its subgroups that came before its name
                            self.r.students.pop(n, None)
                        above[-1]["Below"].append(old)
                        self.skip(x)
                        return
                    above[-1]["Below"].append(s)
                    above[-1]["Fresh"].append(t)
                s["Name"] = t
                self.r.students.setdefault(t, s)
            elif y.name in ("Long_Name", "Code", "Comments"):
                s[y.name] = self.text(y)
            elif y.name == "Number_of_Students":
                s["Number"] = to_int(self.text(y))
                if s["Number"] < 0:
                    self.fail("Number_of_Students is incorrect")
            elif level < 2 and y.name == ("Group", "Subgroup")[level]:
                self.students_set(y, level + 1, above + [s])
            elif level == 0 and y.name == "Number_of_Categories":
                readc = to_int(self.text(y))
            elif level == 0 and y.name == "Category":
                metc += 1
                want, got = -1, []
                for z in self.children(y):
                    if z.name == "Number_of_Divisions":
                        want = to_int(self.text(z))
                    elif z.name == "Division":
                        got.append(self.text(z))
                    else:
                        self.other(z)
                if want == -1:
                    if got:
                        self.fail("Divisions were specified, but their number was not specified.")
                elif want != len(got):
                    self.fail("The specified number of divisions is not equal to the met number of divisions.")
                else:
                    s["Categories"].append(got)
            elif level == 0 and y.name == "Separator":
                s["Separator"] = self.text(y)
            elif level == 0 and y.name == "First_Category_Is_Permanent":
                s["Permanent"] = self.text(y) == "true"
            else:
                self.other(y)
        if level == 0:
            if readc == -1:
                if metc:
                    self.fail("The specified number of categories was not found, but there were found specified the categories.")
            elif readc != metc:
                self.fail("The specified number of categories is not equal to the met number of categories.")

    def read_Students_List(self, e):
        for x in self.children(e):
            if x.name == "Year":
                self.students_set(x, 0, [])
            else:
                self.other(x)

    # -- activities, rooms, options

    def read_Equipments_List(self, e):
        self.tell(W, "File contains deprecated equipments list - will be ignored")
        self.skip(e)

    def read_Activities_List(self, e):
        for x in self.children(e):
            if x.name == "Activity":
                self.activity(x)
            else:
                self.other(x)

    def activity(self, x):
        r, a = self.r, {"Teacher": [], "Activity_Tag": [], "Students": [], "Subject": None, "Duration": -1, "Total_Duration": -1, "Id": -1, "Group": -1, "Number": None, "Active": True, "Comments": ""}
        bad, met = [], {"Teacher": [], "Activity_Tag": [], "Students": []}
        for y in self.children(x):
            n = {"Subject_Tag": "Activity_Tag"}.get(y.name, y.name)
            if n in ("Weekly", "Biweekly", "Fortnightly"):
                self.skip(y)
            elif n == "Active":
                t = self.text(y)
                a["Active"] = t in ("yes", "true", "1")
                if not a["Active"] and t not in ("no", "false", "0"):
                    self.tell(W, "Found activity active tag which is not 'true', 'false', 'yes', 'no', '1' or '0'. The activity will be considered not active")
            elif n == "Comments":
                a["Comments"] = self.text(y)
            elif n in met or n == "Subject":
                t = self.text(y)
                known, what, where = {"Teacher": (r.teachers, "Teacher", "teachers"), "Subject": (r.subjects, "Subject", "subjects"), "Activity_Tag": (r.tags, "Activity tag", "activity tags"), "Students": (r.students, "Students set", "students sets")}[n]
                if n == "Subject":
                    a["Subject"] = t
                else:
                    met[n].append(t)
                    if n != "Activity_Tag" or t:
                        a[n].append(t)
                if t not in known and not (n == "Activity_Tag" and not t):
                    bad.append("Line %d, column %d: %s %s was not found in the %s list." % (*self.where(), what, t, where))
            elif n in ("Duration", "Total_Duration", "Id"):
                a[n] = to_int(self.text(y))
            elif n == "Activity_Group_Id":
                a["Group"] = to_int(self.text(y))
            elif n in ("Number_of_Students", "Number_Of_Students"):
                a["Number"] = to_int(self.text(y))
            else:
                self.other(y)
        twice = {k: len(v) - len(set(v)) for k, v in met.items()}
        many = next((k for k in ("Teacher", "Students", "Activity_Tag") if twice[k]), None)
        if a["Id"] < 0:
            self.fail("Id is incorrect")
        elif a["Id"] in r.activities:
            self.fail("Id is incorrect (already existing)")
        elif a["Group"] < 0:
            self.fail("Activity_Group_Id is incorrect")
        elif a["Duration"] <= 0:
            self.fail("Duration is incorrect")
        elif a["Subject"] is None:
            self.fail("Field Subject not met")
        elif many:
            self.fail("Activity with Id=%d contains %d duplicate %s - please correct that" % (a["Id"], twice[many], {"Teacher": "teachers", "Students": "students sets", "Activity_Tag": "activity tags"}[many]))
        elif a["Number"] is not None and a["Number"] < 0:
            self.fail("Number_of_Students is incorrect")
        elif bad:
            self.fail("The activity with id=%d contains incorrect data.\n\nAdditional details:\n" % a["Id"] + "\n".join(bad))
        else:
            if a["Total_Duration"] < 0:
                a["Total_Duration"] = a["Duration"]
            r.activities[a["Id"]] = a

    def read_Rooms_List(self, e):
        def extra(y, d):
            if y.name in ("Type", "Equipment"):
                self.skip(y)
            elif y.name == "Capacity":
                d["Capacity"] = to_int(self.text(y))
            elif y.name == "Virtual":
                d["Virtual"] = self.text(y) == "true" or d["Virtual"]
            elif y.name == "Building":
                d["Building"] = self.text(y)
            elif y.name == "Number_of_Sets_of_Real_Rooms":
                d["want"] = to_int(self.text(y))
            elif y.name == "Set_of_Real_Rooms":
                d["met"] += 1
                want, got = -1, []
                for z in self.children(y):
                    if z.name == "Number_of_Real_Rooms":
                        want = to_int(self.text(z))
                    elif z.name == "Real_Room":
                        got.append(self.text(z))
                    else:
                        self.other(z)
                if want == -1:
                    self.fail("The specified number of real rooms was not found in the input file for the virtual room %s, for the set of real rooms number %d" % (d["Name"], d["met"]))
                    d["bad"] = True
                elif want != len(got):
                    self.fail("The specified number of real rooms is not equal to the met number of real rooms for the virtual room " + d["Name"])
                    d["bad"] = True
                else:
                    d["Sets"].append(got)
            else:
                return False
            return True
        def end(d):
            """Whether the room is refused."""
            if not d["bad"] and d["Virtual"] and d["want"] != d["met"]:
                d["bad"] = True
                if d["want"] == -1:
                    self.fail("The specified number of sets of real rooms was not found in the input file for the virtual room " + d["Name"])
                else:
                    self.fail("The specified number of sets of real rooms is not equal to the met number of sets of real rooms for the virtual room " + d["Name"])
            return d["bad"]

        start = lambda: {"Building": "", "Capacity": MAX_CAPACITY, "Virtual": False, "Sets": [], "want": -1, "met": 0, "bad": False}
        self.entities(e, "Room", "room", self.r.rooms, self.ALL, extra, start, end)

    def read_Timetable_Generation_Options_List(self, e):
        what = "in the 'Group activities in initial order' item"
        for x in self.children(e):
            if x.name != "GroupActivitiesInInitialOrder":
                self.other(x)
                continue
            count, ids, ok, active, comments = -1, [], True, True, ""
            for y in self.children(x):
                if y.name == "Number_of_Activities":
                    count = to_int(self.text(y))
                elif y.name == "Activity_Id":
                    t = self.text(y)
                    if not self.known_id(t):
                        self.fail("Activity with id %s does not exist" % t)
                        ok = False
                    ids.append(to_int(t))
                elif y.name == "Active":
                    active = self.text(y) != "false" and active
                elif y.name == "Comments":
                    comments = self.text(y)
                else:
                    self.other(y)
            if not ok:
                self.fail("There was at least an activity with an inexistent id")
            elif count != len(ids):
                self.fail("Number_of_Activities does not coincide with the number of Activity_Id which were read")
            elif not ids:
                self.fail("Empty list of activity id-s " + what)
            elif len(ids) == 1:
                self.fail("Only one activity id " + what)
            elif len(set(ids)) < len(ids):
                self.fail("Incorrect list of activity id-s " + what + " - it contains duplicates")
            else:
                self.r.options.append((ids, active, comments))

    # -- constraints

    def known_id(self, t):
        return to_int(t) > 0 and to_int(t) in self.r.activities

    def known(self, of, name):
        r = self.r
        return name != "" and name in {"Teacher": r.teachers, "StudentsSet": r.students, "Subject": r.subjects, "ActivityTag": r.tags, "Room": r.rooms, "Building": r.buildings}[of]

    def limit(self, v):
        r = self.r
        if not isinstance(v, str):
            return v
        if v == "days_by_mode":
            return len(r.days) // 2 - 1 if r.mode == "Mornings_Afternoons" else len(r.days) - 1
        return eval(v.replace("/", "//"), {"days": len(r.days), "hours": len(r.hours), "terms": r.terms, "days_per_term": r.days_per_term})

    def index(self, e, names, word):
        t = self.text(e)
        for i, n in enumerate(names):
            if n[0] == t:
                return i
        self.stop("%s %s is nonexistent" % (word, t))

    def read_Time_Constraints_List(self, e):
        self.constraints(e, "time", self.r.time)

    def read_Space_Constraints_List(self, e):
        self.constraints(e, "space", self.r.space)

    def constraints(self, e, part, into):
        for x in self.children(e):
            row = None
            for q in DISPATCH[part].get(x.name, []):
                if q["when"] in ("always", "deprecated") or q["when"] == ("old" if self.old_ma else "new"):
                    row = q
                    break
            if row is None:
                self.other(x)
                continue
            if row["message"]:
                self.tell(W if row["when"] == "deprecated" else I, row["message"])
            if row["when"] == "deprecated":
                self.skip(x)
                continue
            try:
                p = READING["readers"][row["reader"]]
                c = getattr(self, "special_" + row["reader"])(x) if p.get("special") else self.program(x, p)
            except Fail:
                continue
            if c is None:
                continue
            if any(same(c, o) for o in into if o["type"] == c["type"]):
                self.tell(I, "Constraint\n%s\nnot added - must be a duplicate" % self.r.long(c))
            else:
                into.append(c)

    def weight(self, c):
        w = c["weight"]
        if w is None or w < 0:
            self.tell(W, "XML error in line %d, column %d: The value of type 'double' (real number) is too small, invalid, or missing - it will be made 0." % self.where())
            c["weight"] = 0.0
        elif w > 100:
            self.tell(W, "XML error in line %d, column %d: The value of type 'double' (real number) is too large, invalid, or missing - it will be made 100." % self.where())
            c["weight"] = 100.0

    def slot(self, e, days=("Day",), hours=("Hour",), bad="Hour"):
        """Days and hours of one slot element, in the order read."""
        d, h = [], []
        for y in self.children(e):
            if y.name in days:
                d.append(self.index(y, self.r.days, "Day"))
            elif y.name in hours:
                h.append(self.index(y, self.r.hours, bad))
            else:
                self.other(y)
        return d, h

    def program(self, e, p):
        r, c = self.r, new(p["creates"])
        v = c["values"]
        for k, s in p["start"].items():
            v[k] = list(s) if isinstance(s, list) else (self.limit(s),) * 2 if isinstance(v[k], tuple) else self.limit(s)
        counters, half, met, tags = list(p["counters"]), {}, set(), set()
        ops = {t: o for o in p["elements"] for t in o["tags"]}
        for x in self.children(e):
            o = ops.get(x.name)
            if not o:
                self.other(x)
                continue
            met.add(x.name)
            op, f = o["op"], o.get("field")
            if op == "fixed_weight":
                self.skip(x)
                c["weight"] = float(o["weight"])
                continue
            if op in ("slots", "slots_last"):
                d, h = self.slot(x, o["day"], o["hour"], o["bad_hour"]) if op == "slots" else self.slot(x)
                if not d or not h or op == "slots" and (len(d) > 1 or len(h) > 1):
                    self.stop(x.name + " is incorrect")
                v[f].append((d[-1], h[-1]))
                continue
            if op == "slot":
                d, h = self.slot(x)
                v[f] = (d[-1] if d else v[f][0], h[-1] if h else v[f][1])
                continue
            if op == "activity_id_set":
                for y in self.children(x):
                    if y.name == "Number_of_Activities":
                        counters[o["counter"]] = to_int(self.text(y))
                    elif y.name == "Activity_Id":
                        v[f].append(self.id(self.text(y)))
                    else:
                        self.other(y)
                if counters[o["counter"]] == -1:
                    self.stop("Field Number_of_Activities not met")
                if counters[o["counter"]] != len(v[f]):
                    self.stop("The value in field Number_of_Activities is not equal to the number of Activity_Id fields which were read")
                if not v[f]:
                    self.stop(o["empty_message"])
                if len(set(v[f])) < len(v[f]):
                    self.stop(o["repeated_message"])
                continue
            if op == "slot_sets":
                days, hours = [], []
                for y in self.children(x):
                    if y.name == "Number_of_Selected_Time_Slots":
                        counters[o["counter"]] = to_int(self.text(y))
                    elif y.name == "Selected_Time_Slot":
                        d, h = self.slot(y)
                        days += d
                        hours += h
                    else:
                        self.other(y)
                if len(days) != len(hours):
                    self.stop("The number of Day which were read is not equal to the number of Hour which were read")
                if counters[o["counter"]] != len(days):
                    self.stop("Number_of_Selected_Time_Slots does not coincide with the number of Selected_Time_Slot which were read")
                v[f].append(list(zip(days, hours)))
                continue
            t = self.text(x)
            n = to_int(t)
            wrong = x.name + " is incorrect"
            if op == "weight":
                c["weight"] = to_double(t)
            elif op == "compulsory":
                c["weight"] = float(o["yes_weight"]) if t == "yes" else 0.0
                if f:
                    v[f] = t == "yes"
            elif op == "active":
                c["active"] = c["active"] and t != "false"
            elif op == "comments":
                c["comments"] = t
            elif op == "int":
                v[f] = n
            elif op == "int_plus_one":
                v[f] = n + 1
            elif op == "count":
                counters[o["counter"]] = n
            elif op == "int_range":
                v[f] = n
                if n < o["min"] or o["max"] is not None and n > self.limit(o["max"]):
                    self.fail(wrong)
                    if not o.get("go_on"):
                        raise Fail()
            elif op == "min_activities":
                v[f] = n
                if n < o["min"] or n > o["max"]:
                    self.stop("The minimum number of activities must be greater than or equal to 1 and less than or equal to %d." % o["max"])
            elif op == "int_inform":
                v[f] = n
                if n > self.limit(o["max"]):
                    self.tell(I, fill(o["message"], [v[o["name_field"]], t] if o["name_field"] else [t]))
            elif op == "int_not_zero":
                v[f] = n
                if n == 0:
                    self.tell(I, o["message"])
                    v[f] = 1
            elif op == "duration":
                v[f] = n if t else -1
            elif op == "activity_id":
                v[f] = self.id(t)
                if "once_message" in o and any(q["type"] == c["type"] and q["values"][f] == v[f] for q in r.time):
                    self.stop(fill(o["once_message"], [str(v[f])]))
            elif op == "activity_ids":
                v[f].append(self.id(t))
            elif op == "tag_count":
                counters[o["counter"]] = n
                if n < 2:
                    self.stop(o["message"])
            elif op == "tags":
                if o["known"] and not self.known("ActivityTag", t):
                    self.stop("Activity tag %s does not exist" % t)
                if t in tags:
                    self.stop(fill(o["message"], [t]))
                tags.add(t)
                v[f].append(t)
            elif op == "room_count":
                counters[o["counter"]] = n
                if n <= 0:
                    self.stop(wrong + " (should be greater than or equal to 1)")
            elif op == "rooms":
                if not self.known("Room", t):
                    self.stop("Room %s does not exist" % t)
                v[f].append(t)
            elif op == "false_only":
                v[f] = v[f] and t != "false"
            elif op == "true_only":
                v[f] = v[f] or t == "true"
            elif op == "true_false":
                v[f] = t == "true"
            elif op == "yes_no":
                v[f] = t in ("yes", "true", "1")
                if not v[f] and t not in ("no", "false", "0"):
                    self.tell(W, fill(o["message"], [x.name]))
            elif op == "empty_days_old":
                v[f] = 0 if t == "true" else len(r.days)
            elif op in ("interval_start", "interval_end", "day"):
                names = r.days if op == "day" else r.hours
                i = next((i for i, q in enumerate(names) if q[0] == t), None)
                if op == "interval_end" and t == "":
                    i = len(r.hours)
                if i is None:
                    self.stop("Day %s is nonexistent" % t if op == "day" else "Hour %s is nonexistent" % t + (" (it is also not void, to specify end of the day)" if op == "interval_end" else ""))
                v[f] = i
            elif op in ("start_day", "end_day"):
                if t not in ("Morning", "Afternoon"):
                    self.stop("'Interval_%s_Day' %s is neither 'Morning' nor 'Afternoon'" % ("Start" if op == "start_day" else "End", t))
                half["add_" + op] = t == "Afternoon"
            elif op == "name":
                if not (self.known(o["of"], t) or o["optional"] and t == ""):
                    self.stop({"StudentsSet": "Students set", "ActivityTag": "Activity tag"}.get(o["of"], o["of"]) + " %s does not exist" % t)
                v[f] = t
            else:
                raise SystemExit("unknown operation " + op)
        for k in p["checks"]:
            q, f = k["check"], k.get("field")
            if q == "weight":
                self.weight(c)
            elif q == "range":
                v[f] = self.range(v[f], self.limit(k["min"]), self.limit(k["max"]))
            elif q == "activity_id":
                if not self.known_id(str(v[f])):
                    self.stop("Activity with id %d does not exist" % v[f])
            elif q == "different_ids" and len({v[i] for i in k["fields"]}) < len(k["fields"]) or q == "no_repeated_ids" and len(set(v[f])) < len(v[f]):
                self.stop("Incorrect list of activity id-s in the constraint - it contains duplicates")
            elif q == "count" and counters[k["counter"]] != len(v[f]):
                self.stop("%s does not coincide with the number of %s which were read" % (k["count_tag"], k["tag"]))
            elif q == "some_ids" and not v[f]:
                self.stop("Empty list of activity id-s in the constraint")
            elif q == "more_than_one_id" and len(v[f]) == 1:
                self.stop("Only one activity id in the constraint")
            elif q == "found" and (v[f][("day", "hour").index(k["part"])] if "part" in k else v[f]) < 0:
                self.stop(k["label"] + " not found")
            elif q == "required" and k["tag"] not in met:
                self.stop(k["tag"] + " not found")
            elif q == "some_rooms" and counters[k["counter"]] <= 0:
                self.stop(k["message"])
            elif q in ("add_start_day", "add_end_day"):
                if q not in half:
                    self.stop("Tag 'Interval_%s_Day' not met" % ("Start" if q == "add_start_day" else "End"))
                v[f] += half[q] * len(r.hours)
            elif q == "name" and not self.known(k["of"], v[f]):
                self.stop(k["label"] + " name is missing or is not valid in the constraint")
        if self.error:
            return None
        return c

    def id(self, t):
        if not self.known_id(t):
            self.stop("Activity with id %s does not exist" % t)
        return to_int(t)

    def range(self, x, lo, hi):
        s = "XML error in line %d, column %d: The value of type 'int' (integer number) is " % self.where()
        bad = lo > hi
        hi = max(lo, hi)
        if x < lo or x > hi:
            y = lo if x < lo else hi
            self.tell(W, s + "too %s, invalid, or missing - it will be made %d." % ("small" if x < lo else "large", y))
            return y
        if bad:
            self.tell(W, s + "invalid.")
        return x

    def not_available(self, e, kind, field, tags, of, check_weight):
        """The four old constraints with one interval of one day, joined into a constraint with slots."""
        r, name, w, active, comments, d, h1, h2 = self.r, "", 100.0, True, "", -1, -1, -1
        what = {"StudentsSet": "Students set"}.get(of, of)
        for x in self.children(e):
            t = self.text(x) if x.name in ("Weight_Percentage", "Active", "Comments", "Day", "Start_Hour", "End_Hour") + tags else None
            hour = next((i for i, q in enumerate(r.hours) if q[0] == t), len(r.hours))
            if x.name == "Weight_Percentage":
                w = to_double(t)
                if check_weight and (w if w is not None else to_sign(t)) < 0:
                    self.stop("Weight percentage incorrect")
            elif x.name == "Active":
                active = active and t != "false"
            elif x.name == "Comments":
                comments = t
            elif x.name == "Day":
                d = next((i for i, q in enumerate(r.days) if q[0] == t), None)
                if d is None:
                    self.stop("Day %s is nonexistent" % t)
            elif x.name == "Start_Hour":
                h1 = hour
                if h1 == len(r.hours):
                    self.stop("Hour %s is the last hour - impossible" % t)
            elif x.name == "End_Hour":
                h2 = hour  # an unknown hour is the end of the day
                if h2 == 0:
                    self.stop("Hour %s is the first hour - impossible" % t)
            elif x.name in tags:
                if not self.known(of, t):
                    self.stop("%s %s does not exist" % (what, t))
                name = t
            else:
                self.other(x)
        for value, tag in ((d, "Day"), (h1, "Start_Hour"), (h2, "End_Hour")):
            if value < 0:
                self.stop("Field missing: " + tag)
        if of and not self.known(of, name):
            self.stop(what + " name is missing or is not valid in the constraint")
        c = new(kind)
        c.update(weight=w, active=active, comments=comments)
        self.weight(c)
        slots = [(d, h) for h in range(h1, h2)]
        old = [o for o in r.time + r.space if o["type"] == kind and (not of or o["values"][field] == name)]
        for o in old:
            o["values"]["Slots"] += [s for s in slots if s not in o["values"]["Slots"]]
        if old:
            return None
        c["values"]["Slots"] = slots
        if of:
            c["values"][field] = name
        return c

    def special_TeacherNotAvailable(self, e):
        return self.not_available(e, "TeacherNotAvailableTimes", "Teacher", ("Teacher_Name", "Teacher"), "Teacher", True)

    def special_StudentsSetNotAvailable(self, e):
        return self.not_available(e, "StudentsSetNotAvailableTimes", "Students", ("Students",), "StudentsSet", True)

    def special_Break(self, e):
        return self.not_available(e, "BreakTimes", None, (), None, True)

    def special_RoomNotAvailable(self, e):
        return self.not_available(e, "RoomNotAvailableTimes", "Room", ("Room_Name", "Room"), "Room", False)

    def preferred(self, e, kind, what, others):
        """What the readers of one preferred starting time and one preferred room have in common."""
        c, locked = new(kind), False
        c["values"].update({k: -1 for k in ("Day", "Hour") if k in c["values"]})
        for x in self.children(e):
            if x.name == "Weight":
                self.skip(x)
                c["weight"] = 100.0
                continue
            if x.name not in ("Weight_Percentage", "Active", "Comments", "Compulsory", "Permanently_Locked", "Activity_Id") + others:
                self.other(x)
                continue
            t = self.text(x)
            if x.name == "Weight_Percentage":
                c["weight"] = to_double(t)
            elif x.name == "Active":
                c["active"] = c["active"] and t != "false"
            elif x.name == "Comments":
                c["comments"] = t
            elif x.name == "Compulsory":
                c["weight"] = 100.0 if t == "yes" else 0.0
            elif x.name == "Permanently_Locked":
                c["values"]["PermanentlyLocked"] = t in ("true", "1", "yes")
                if not c["values"]["PermanentlyLocked"] and t not in ("no", "false", "0"):
                    self.tell(W, "Found constraint activity preferred %s with tag permanently locked which is not 'true', 'false', 'yes', 'no', '1' or '0'. The tag will be considered false" % what)
                locked = True
            elif x.name == "Activity_Id":
                c["values"]["ActivityId"] = self.id(t)
            else:
                self.part(c, x.name, t)
        c["locked"] = locked
        return c

    def tell_unlocked(self, what):
        self.tell(I, "Found constraint activity preferred %s, with unspecified tag 'permanently locked' - this tag will be set to 'false' by default. You can always modify it by editing the constraint in the 'Data' menu\n\n" % what + LOCKED % what)

    def part(self, c, tag, t):
        r, v = self.r, c["values"]
        if tag in ("Preferred_Day", "Day", "Preferred_Hour", "Hour"):
            names, word = (r.days, "Day") if tag.endswith("Day") else (r.hours, "Hour")
            i = next((i for i, q in enumerate(names) if q[0] == t), None)
            if i is None:
                self.stop("%s %s is nonexistent" % (word, t))
            v[word] = i
        elif tag == "Room":
            if not self.known("Room", t):
                self.stop("Room %s does not exist" % t)
            v["Room"] = t
        elif tag == "Number_of_Real_Rooms":
            c["want"] = to_int(t)
            if c["want"] <= 0:
                self.stop("Number_of_Real_Rooms is incorrect (should be greater than or equal to 1)")
        else:
            if not self.known("Room", t) or r.rooms[t]["Virtual"]:
                self.stop("Real room %s does not exist" % t)
            v["RealRooms"].append(t)

    def special_ActivityPreferredTime(self, e):
        c = self.preferred(e, "ActivityPreferredStartingTime", "starting time", ("Preferred_Day", "Day", "Preferred_Hour", "Hour"))
        v = c["values"]
        if v["Day"] >= 0 and v["Hour"] >= 0:
            if not c["locked"]:
                self.tell_unlocked("starting time")
        else:
            self.tell(I, "Found constraint activity preferred starting time, with unspecified day or hour. This constraint will be transformed into constraint activity preferred starting times (a set of times, not only one). This change is done in FET versions 5.8.1 and higher.")
            g = new("ActivityPreferredStartingTimes")  # active and comments are lost, and the weight isn't checked
            g["weight"] = c["weight"] if c["weight"] is not None else float("inf")
            g["values"]["ActivityId"] = v["ActivityId"]
            g["values"]["Slots"] = [(i, v["Hour"]) for i in range(len(self.r.days))] if v["Day"] == -1 else [(v["Day"], i) for i in range(len(self.r.hours))]
            return g
        if not self.known_id(str(v["ActivityId"])):
            self.stop("Activity with id %d does not exist" % v["ActivityId"])
        self.weight(c)
        return c

    special_ActivityPreferredStartingTime = special_ActivityPreferredTime

    def special_ActivityPreferredRoom(self, e):
        c = self.preferred(e, "ActivityPreferredRoom", "room", ("Room", "Number_of_Real_Rooms", "Real_Room"))
        v = c["values"]
        if len(v["RealRooms"]) != c.get("want", 0):
            self.stop("The specified number of real rooms is not equal to the read number of real rooms in constraint.")
        if not c["locked"]:
            self.tell_unlocked("room")
        if not self.known_id(str(v["ActivityId"])):
            self.stop("Activity with id %d does not exist" % v["ActivityId"])
        if not self.known("Room", v["Room"]):
            self.stop("Room name is missing or is not valid in the constraint")
        self.weight(c)
        return c


def to_sign(t):
    return -1 if t.strip().startswith("-") else 1


def fill(text, args):
    return re.sub(r"%([1-9])", lambda m: args[int(m[1]) - 1] if int(m[1]) <= len(args) else m[0], text)


def new(kind):
    values = {}
    for f in TYPES[kind]["fields"]:
        d = f.get("default")
        values[f["name"]] = (d, d) if f["kind"] == "Slot" else d if d is not None else "" if "optional" in f else []
    return {"type": kind, "weight": 100.0 if "BasicCompulsory" in kind else 0.0, "active": True, "comments": "", "values": values}


def same(a, b):
    """Whether b makes a a duplicate that is not added (Rules::addTimeConstraint, addSpaceConstraint)."""
    v, o, k = a["values"], b["values"], a["type"]
    if k in ("BasicCompulsoryTime", "BasicCompulsorySpace", "BreakTimes"):
        return True
    if k == "TeacherNotAvailableTimes":
        return v["Teacher"] == o["Teacher"]
    if k == "StudentsSetNotAvailableTimes":
        return v["Students"] == o["Students"]
    if k in ("MinDaysBetweenActivities", "MinHalfDaysBetweenActivities"):
        return v == o and a["weight"] == b["weight"]
    if k in ("ActivityPreferredStartingTime", "ActivityPreferredDay", "ActivityPreferredRoom"):
        cut = lambda x: {i: set(j) if i == "RealRooms" else j for i, j in x.items() if i != "PermanentlyLocked"}
        return cut(v) == cut(o) and a["weight"] == b["weight"] and a["active"] == b["active"]
    return False


# ---- the data, writing and descriptions

def protect(s):
    return s.replace("&", "&amp;").replace('"', "&quot;").replace(">", "&gt;").replace("<", "&lt;").replace("'", "&apos;")


class Rules:
    def __init__(self, mode):
        self.mode, self.institution, self.comments, self.terms, self.days_per_term = mode, "Default institution", "Default comments", 5, 5
        self.days = list(zip(("D1", "D2", "D3", "D4", "D5"), ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday")))
        self.hours = [("H%d" % (i + 1), "%02d:00" % (i + 8)) for i in range(12)]
        self.real_days = self.real_hours = None
        self.subjects, self.tags, self.teachers, self.buildings, self.rooms, self.students, self.activities = {}, {}, {}, {}, {}, {}, {}
        self.years, self.time, self.space, self.options = [], [], [], []

    def write(self):
        out = ['\ufeff<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.0">\n']

        def line(depth, tag, value):
            value = "true" if value is True else "false" if value is False else protect(str(value))
            out.append("%s<%s>%s</%s>\n" % ("  " * depth, tag, value, tag))

        def mark(depth, tag):
            out.append("%s<%s>\n" % ("  " * depth, tag))

        def names(depth, d):
            for t in ("Name", "Long_Name", "Code"):
                line(depth, t, d[t])

        def times(tag, count, item, rows):
            mark(1, tag)
            line(2, count, len(rows))
            for a, b in rows:
                mark(2, item)
                line(3, "Name", a)
                line(3, "Long_Name", b)
                mark(2, "/" + item)
            mark(1, "/" + tag)

        ma = self.mode == "Mornings_Afternoons"
        line(1, "Mode", self.mode)
        line(1, "Institution_Name", self.institution)
        line(1, "Comments", self.comments)
        if self.mode == "Terms":
            line(1, "Number_of_Terms", self.terms)
            line(1, "Number_of_Days_Per_Term", self.days_per_term)
        times("Days_List", "Number_of_Days", "Day", self.days)
        if ma:
            times("Real_Days_List", "Number_of_Real_Days", "Real_Day", self.real_days)
        times("Hours_List", "Number_of_Hours", "Hour", self.hours)
        if ma:
            times("Real_Hours_List", "Number_of_Real_Hours", "Real_Hour", self.real_hours)

        def items(tag, item, rows, middle=None):
            mark(1, tag)
            for d in rows:
                mark(2, item)
                names(3, d)
                if middle:
                    middle(d)
                line(3, "Comments", d["Comments"])
                mark(2, "/" + item)
            mark(1, "/" + tag)

        def teacher(d):
            if ma:
                line(3, "Mornings_Afternoons_Behavior", d["Behavior"])
            line(3, "Target_Number_of_Hours", d["Target"])
            mark(3, "Qualified_Subjects")
            for s in d["Qualified"]:
                line(4, "Qualified_Subject", s)
            mark(3, "/Qualified_Subjects")

        def room(d):
            line(3, "Building", d["Building"])
            line(3, "Capacity", d["Capacity"])
            line(3, "Virtual", d["Virtual"])
            if d["Virtual"]:
                line(3, "Number_of_Sets_of_Real_Rooms", len(d["Sets"]))
                for s in d["Sets"]:
                    mark(3, "Set_of_Real_Rooms")
                    line(4, "Number_of_Real_Rooms", len(s))
                    for n in s:
                        line(4, "Real_Room", n)
                    mark(3, "/Set_of_Real_Rooms")

        items("Subjects_List", "Subject", self.subjects.values())
        items("Activity_Tags_List", "Activity_Tag", self.tags.values(), lambda d: line(3, "Printable", d["Printable"]))
        items("Teachers_List", "Teacher", self.teachers.values(), teacher)

        def students(s):
            level = s["Level"]
            tag = ("Year", "Group", "Subgroup")[level]
            mark(2 + level, tag)
            names(3 + level, s)
            line(3 + level, "Number_of_Students", s["Number"])
            line(3 + level, "Comments", s["Comments"])
            if level == 0:
                out.append("      <!-- The information regarding categories, divisions of each category, and separator is only used in the divide year automatically by categories dialog. -->\n")
                line(3, "Number_of_Categories", len(s["Categories"]))
                for c in s["Categories"]:
                    mark(3, "Category")
                    line(4, "Number_of_Divisions", len(c))
                    for d in c:
                        line(4, "Division", d)
                    mark(3, "/Category")
                line(3, "First_Category_Is_Permanent", s["Permanent"])
                line(3, "Separator", s["Separator"])
            for b in s["Below"]:
                students(b)
            mark(2 + level, "/" + tag)

        mark(1, "Students_List")
        for y in self.years:
            students(y)
        mark(1, "/Students_List")
        mark(1, "Activities_List")
        for a in self.activities.values():
            mark(2, "Activity")
            for t in a["Teacher"]:
                line(3, "Teacher", t)
            line(3, "Subject", a["Subject"])
            for t in a["Activity_Tag"]:
                line(3, "Activity_Tag", t)
            for t in a["Students"]:
                line(3, "Students", t)
            line(3, "Duration", a["Duration"])
            line(3, "Total_Duration", a["Total_Duration"])
            line(3, "Id", a["Id"])
            line(3, "Activity_Group_Id", a["Group"])
            if a["Number"] is not None:
                line(3, "Number_of_Students", a["Number"])
            line(3, "Active", a["Active"])
            line(3, "Comments", a["Comments"])
            mark(2, "/Activity")
        mark(1, "/Activities_List")
        items("Buildings_List", "Building", self.buildings.values())
        items("Rooms_List", "Room", self.rooms.values(), room)
        for tag, rows in (("Time_Constraints_List", self.time), ("Space_Constraints_List", self.space)):
            mark(1, tag)
            for c in rows:
                mark(2, "Constraint" + c["type"])
                line(3, "Weight_Percentage", "inf" if c["weight"] == float("inf") else number(c["weight"]))
                for f in TYPES[c["type"]]["fields"]:
                    self.field(line, mark, out, f, c["values"][f["name"]])
                line(3, "Active", c["active"])
                line(3, "Comments", c["comments"])
                mark(2, "/Constraint" + c["type"])
            mark(1, "/" + tag)
        mark(1, "Timetable_Generation_Options_List")
        for ids, active, comments in self.options:
            mark(2, "GroupActivitiesInInitialOrder")
            line(3, "Number_of_Activities", len(ids))
            for i in ids:
                line(3, "Activity_Id", i)
            line(3, "Active", active)
            line(3, "Comments", comments)
            mark(2, "/GroupActivitiesInInitialOrder")
        mark(1, "/Timetable_Generation_Options_List")
        return "".join(out) + "</fet>\n"

    def day(self, i):
        return self.days[i][0] if 0 <= i < len(self.days) else ""

    def hour(self, i):
        return self.hours[i][0] if 0 <= i < len(self.hours) else ""

    def field(self, line, mark, out, f, v):
        kind, tag, n = f["kind"], f["tag"], len(self.hours)

        def slot(depth, tag, s):
            mark(depth, tag)
            if s[0] >= 0:
                line(depth + 1, "Day", self.day(s[0]))
            if s[1] >= 0:
                line(depth + 1, "Hour", self.hour(s[1]))
            mark(depth, "/" + tag)

        def end(h):
            line(3, "Interval_End_Hour", self.hour(h))
            if h >= n:
                out.append("      <!-- Interval_End_Hour void means the end of the day (which has no name) -->\n")

        def half(tag, h):
            line(3, tag, "Afternoon" if h >= n else "Morning")
            out.append("      <!-- Morning or Afternoon -->\n")
            return h - n if h >= n else h

        if kind in ("Int", "ActivityId"):
            if v >= 0 or not f.get("skip_negative"):
                line(3, tag, v)
        elif kind == "Duration":
            line(3, tag, v if v >= 1 else "")
        elif kind in ("Day", "Hour"):
            if v >= 0:
                line(3, tag, (self.day if kind == "Day" else self.hour)(v))
        elif kind == "IntervalStart":
            line(3, tag, self.hour(v))
        elif kind == "IntervalEnd":
            end(v)
        elif kind == "RealIntervalStart":
            line(3, tag, self.hour(half("Interval_Start_Day", v)))
        elif kind == "RealIntervalEnd":
            end(half("Interval_End_Day", v))
        elif kind == "ActivityIdSet":
            mark(3, tag)
            line(4, "Number_of_Activities", len(v))
            for i in v:
                line(4, "Activity_Id", i)
            mark(3, "/" + tag)
        elif kind == "Slot":
            slot(3, tag, v)
        elif isinstance(v, list):
            if kind != "RealRooms" or v:
                line(3, f["count_tag"], len(v))
            for i in v:
                if kind == "SlotSets":
                    mark(3, tag)
                    line(4, "Number_of_Selected_Time_Slots", len(i))
                    for s in i:
                        slot(4, "Selected_Time_Slot", s)
                    mark(3, "/" + tag)
                elif kind == "Slots":
                    slot(3, tag, i)
                else:
                    line(3, tag, i)
        else:
            line(3, tag, v)

    # -- descriptions

    def short(self, c):
        s = ("" if c["active"] else "✗ - ") + self.run(c, TYPES[c["type"]]["short_description"], None, 0)
        return s + (", C: " + c["comments"] if c["comments"] else "")

    def long(self, c):
        t = TYPES[c["type"]]
        s = self.run(c, t["long_description"], None, 0)
        if not c["active"]:
            s += "Active %s constraint=no\n" % ("space" if t["space"] else "time")
        return s + ("Comments=" + c["comments"] + "\n" if c["comments"] else "")

    def activity(self, i, long):
        a = self.activities.get(i)
        if not long:
            return "?" if not a else str(i) if a["Active"] else "✗-%d" % i
        if not a:
            return "Invalid (nonexistent) id for activity"
        split, first = a["Duration"] != a["Total_Duration"], a["Group"] == i
        s = "    " if split and not first else ""
        s += "" if a["Active"] else "✗ - "
        s += str(a["Duration"]) + ("/%d" % a["Total_Duration"] if split else "") + " - " + ("    " if split and first else "")
        s += (",".join(a["Teacher"]) if a["Teacher"] else "no teachers") + " - " + a["Subject"] + " - "
        tags = ",".join(a["Activity_Tag"])
        s += tags + " - " if tags else ""
        s += ",".join(a["Students"]) if a["Students"] else "no students"
        s += " - %d" % a["Number"] if a["Number"] is not None else ""
        return s + (" - " + a["Comments"] if a["Comments"] else "")

    def run(self, c, template, item, position):
        out, i = "", 0
        while i < len(template):
            if template[i] != "{":
                j = template.find("{", i)
                j = len(template) if j < 0 else j
                out += template[i:j]
                i = j
                continue
            depth, j = 1, i + 1
            while depth:
                depth += {"{": 1, "}": -1}.get(template[j], 0)
                j += 1
            out += self.place(c, template[i + 1:j - 1], item, position)
            i = j
        return out

    def place(self, c, p, item, position):
        m = re.match(r"(.)(\d*)\|?", p)
        letter, rest, n = m[1], p[m.end():], len(self.hours)
        if letter == "w":
            return "inf" if c["weight"] == float("inf") else number(c["weight"])
        f = TYPES[c["type"]]["fields"][int(m[2])] if m[2] else None
        v = c["values"][f["name"]] if f else item
        if letter in "*,;":
            return {"*": "", ",": ", ", ";": "; "}[letter].join(self.run(c, rest, x, k + 1) for k, x in enumerate(v))
        if letter in "?SE":
            parts, depth, last = [], 0, 0
            for k, ch in enumerate(rest):
                depth += {"{": 1, "}": -1}.get(ch, 0)
                if ch == "|" and not depth:
                    parts.append(rest[last:k])
                    last = k + 1
            parts = parts + [rest[last:], "", ""]
            if letter == "?":
                yes = v < n if f["kind"] == "IntervalEnd" else v >= 1 if type(v) is int else bool(v)
                return self.run(c, parts[0 if yes else 1], None, 0)
            return self.run(c, parts[0 if v < n else 1 if letter == "S" or v < 2 * n else 2], None, 0)
        if letter == "b":
            return "yes" if v else "no"
        if letter == "n":
            return str(len(v))
        if letter in "aA":
            return self.activity(v, letter == "A")
        if letter == "d":
            return self.day(v[0] if isinstance(v, tuple) else v)
        if letter == "h":
            h = v[1] if isinstance(v, tuple) else v - n if v >= n else v
            return self.hour(h)
        if letter == "g":
            return self.day(v[0]) + " " if v[0] >= 0 else ""
        return str(position) if isinstance(v, list) else str(v)

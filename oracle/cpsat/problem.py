"""Reads a .fet file into the plain form that solve.py works on. Research prototype, not part of the app or the port.

Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0: the meaning of every constraint follows
src/engine/{rules,generate_pre,timeconstraint,spaceconstraint}.cpp of FET 7.14.1.
Any file version is read, through tools/schema/model.py. A constraint that solve.py doesn't know raises Unsupported: none is skipped.
"""
import os
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tools", "schema"))
import model  # noqa: E402


class Unsupported(Exception):
    pass


def canonical(path):
    """The file as FET 7.14.1 writes it, as an XML tree."""
    with open(path, "rb") as fh:
        rules = model.Reader(fh.read()).read()
    if rules is None:
        raise Unsupported("FET refuses the file")
    return ET.fromstring(rules.write().lstrip("\ufeff").encode())


def true(e, tag):
    return (e.findtext(tag) or "").strip() == "true"


class Act:
    __slots__ = ("id", "dur", "teachers", "students", "subject", "tags", "n", "subs", "component")


class Room:
    __slots__ = ("name", "building", "capacity", "sets")   # sets: the lists of real rooms of a virtual room, else None


class Problem:
    gone = frozenset()      # activities that explain.py has taken away

    def __init__(self, path):
        self.root = r = canonical(path)
        self.mode = r.findtext("Mode")
        if self.mode not in ("Official", "Terms"):
            raise Unsupported("mode " + str(self.mode))
        self.days = [d.findtext("Name") for d in r.find("Days_List").findall("Day")]
        self.hours = [d.findtext("Name") for d in r.find("Hours_List").findall("Hour")]
        self.D, self.H = len(self.days), len(self.hours)
        self.dayno = {n: i for i, n in enumerate(self.days)}
        self.hourno = {n: i for i, n in enumerate(self.hours)}
        self.days_per_term = int(r.findtext("Number_of_Days_Per_Term") or self.D)
        self.teachers = [t.findtext("Name") for t in r.find("Teachers_List").findall("Teacher")]
        self.rooms = {}
        for e in r.find("Rooms_List").findall("Room"):
            m = Room()
            m.name, m.building, m.capacity = e.findtext("Name"), e.findtext("Building") or "", int(e.findtext("Capacity"))
            m.sets = [[x.text or "" for x in s.findall("Real_Room")] for s in e.findall("Set_of_Real_Rooms")] if true(e, "Virtual") else None
            self.rooms[m.name] = m
        self._students(r.find("Students_List"))
        self._activities(r.find("Activities_List"))
        self.time = self._constraints(r.find("Time_Constraints_List"))
        self.space = self._constraints(r.find("Space_Constraints_List"))

    def _students(self, e):
        """sets: each year, group and subgroup with its subgroups. A year or group without parts is its own subgroup."""
        self.sets, self.size, self.subgroups = {}, {}, set()
        for y in e.findall("Year"):
            yn = y.findtext("Name")
            self.size[yn] = int(y.findtext("Number_of_Students") or 0)
            ys = set()
            for g in y.findall("Group"):
                gn = g.findtext("Name")
                self.size[gn] = int(g.findtext("Number_of_Students") or 0)
                gs = set()
                for s in g.findall("Subgroup"):
                    sn = s.findtext("Name")
                    self.size[sn] = int(s.findtext("Number_of_Students") or 0)
                    self.sets[sn] = {("s", sn)}
                    gs.add(("s", sn))
                self.sets[gn] = self.sets.get(gn, set()) | gs or {("g", gn)}
                ys |= self.sets[gn]
            self.sets[yn] = ys or {("y", yn)}
            self.subgroups |= self.sets[yn]

    def _activities(self, e):
        self.acts, self.inactive = {}, set()
        for x in e.findall("Activity"):
            a = Act()
            a.id = int(x.findtext("Id"))
            if not true(x, "Active"):
                self.inactive.add(a.id)
                continue
            a.dur = int(x.findtext("Duration"))
            a.teachers = [t.text for t in x.findall("Teacher")]
            a.students = [t.text for t in x.findall("Students")]
            a.subject = x.findtext("Subject")
            a.tags = {t.text for t in x.findall("Activity_Tag")}
            a.subs = frozenset().union(*[self.sets[s] for s in a.students]) if a.students else frozenset()
            n = x.findtext("Number_of_Students")
            a.n = int(n) if n is not None else sum(self.size[s] for s in a.students)
            group = int(x.findtext("Activity_Group_Id") or 0)
            a.component = a.id - group + 1 if group else 1
            self.acts[a.id] = a
        self.of_teacher, self.of_sub = defaultdict(list), defaultdict(list)
        for a in self.acts.values():
            for t in a.teachers:
                self.of_teacher[t].append(a.id)
            for s in a.subs:
                self.of_sub[s].append(a.id)

    @staticmethod
    def _constraints(e):
        return [(k.tag[10:], float(k.findtext("Weight_Percentage")), k) for k in e if (k.findtext("Active") or "true").strip() != "false"]

    def slot(self, e, day="Day", hour="Hour"):
        """(day, hour), with None where the file leaves it open."""
        d, h = e.findtext(day), e.findtext(hour)
        return (self.dayno[d] if d else None, self.hourno[h] if h else None)

    def slots(self, e, item):
        return {self.slot(s) for s in e.findall(item)}

    def matching(self, e):
        """The activities that a constraint with a teacher, students, subject, tag, duration or component describes."""
        t, s, sb, tg = (e.findtext(x) or "" for x in ("Teacher", "Students", "Subject", "Activity_Tag"))
        du, co = e.findtext("Duration"), e.findtext("Component_Number")
        subs = self.sets[s] if s else None
        return [a for a in self.acts.values() if (not t or t in a.teachers) and (subs is None or a.subs & subs)
                and (not sb or a.subject == sb) and (not tg or tg in a.tags) and (not du or a.dur == int(du))
                and (not co or a.component == int(co))]

    def ids(self, e, tag="Activity_Id"):
        return [i for i in (int(x.text) for x in e.findall(tag)) if i in self.acts]

    def all_of(self, who):
        """Every activity of a teacher or subgroup, also those taken away."""
        return self.of_teacher.get(who, []) if isinstance(who, str) else self.of_sub.get(who, [])

    def takes_from(self, e):
        """Whether an activity that this constraint lists was taken away."""
        return any(int(x.text) in self.gone for x in e.findall("Activity_Id"))

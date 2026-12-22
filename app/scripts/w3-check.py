#!/usr/bin/env python3
"""W3's acceptance check: the edits of the port's own web test (rattle/web_server/test/drive.py), made through the app's API, give the
file that FET itself writes for the same edits.

    python3 -B app/scripts/w3-check.py [--url http://localhost:8081] [--every N] [--image fet-app-readwrite] [--work DIR]

For each of FET's examples: import it; then drive.py's `Example` makes its list of edits twice, once through the app and once to the
XML of FET's own rewrite of the file (with drive.py's `Removal`, written apart from the app). FET reads and writes the edited XML, and
that must be byte for byte what the app exports. Edits that FET's dialogs refuse must be refused by the app, with FET's message.
FET's rewriting runs in the image of app/Dockerfile's `readwrite` target. Run from the repository's root, against a running app with
the development sign-in.

Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
"""
import argparse
import contextlib
import io
import http.client
import json
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.parse
import xml.etree.ElementTree as ET

sys.dont_write_bytecode = True
ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "rattle" / "web_server" / "test"))
import drive  # noqa: E402

# drive.py names constraint types by the label of its form's menu; the app takes the type's name.
KINDS = {"Activity preferred starting time": "ActivityPreferredStartingTime"}
SCHEMA = {c["name"]: c for c in json.loads((ROOT / "tools" / "schema" / "schema.json").read_text())["constraints"]}
WHAT = {"teacher": "teacher", "subject": "subject", "tag": "tag", "students": "students"}


class Api:
    def __init__(self, url):
        u = urllib.parse.urlparse(url)
        self.host, self.port, self.origin = u.hostname, u.port or 80, url.rstrip("/")
        self.cookie = ""
        _, _, headers = self.call("POST", "/dev/sign-in", {"email": "w3-check-%d@example.org" % time.time(), "name": "W3 check"}, raw=True)
        self.cookie = headers["set-cookie"].split(";")[0]
        self.org = self.call("GET", "/me")[1]["orgs"][0]["id"]

    def call(self, method, path, body=None, data=None, raw=False):
        c = http.client.HTTPConnection(self.host, self.port, timeout=300)
        h = {"Cookie": self.cookie, "Origin": self.origin}
        if body is not None:
            data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
        elif data is not None:
            h["Content-Type"] = "application/octet-stream"
        c.request(method, "/api/v1" + path, data, h)
        r = c.getresponse()
        out = r.read()
        c.close()
        if raw:
            return r.status, out, {k.lower(): v for k, v in r.getheaders()}
        try:
            return r.status, json.loads(out)
        except ValueError:
            return r.status, out


def value(kind, values):
    """A constraint field as drive.py's forms send it (`f0`, `f1`...) to the JSON the app takes."""
    v = values[0] if values else ""
    if kind == "Bool":
        return v == "on"
    if kind in ("Teacher", "Students", "Subject", "ActivityTag", "Room", "Building"):
        return v
    if kind in ("ActivityTags", "Rooms", "RealRooms"):
        return list(values)
    if kind in ("ActivityIds", "ActivityIdSet"):
        return [int(x) for x in values]
    if kind in ("Slot", "Slots", "SlotSets"):
        raise SystemExit("drive.py's edits don't use %s fields" % kind)
    return int(v)


class Server:
    """drive.py's `Server`, as far as `Example` uses it, over the app's API: a form becomes an edit."""

    def __init__(self, api, tt):
        self.api, self.tt = api, tt

    def edit_of(self, fields):
        f = {}
        for k, v in fields:
            f.setdefault(k, []).append(v)
        one = lambda k, d="": f.get(k, [d])[0]
        op = one("op")
        activity = lambda: {"teachers": f.get("teachers", []), "subject": one("subject"), "tags": f.get("tags", []), "students": f.get("students", []),
                            "duration": int(one("duration", "1")), "active": one("active") == "on", "comments": one("comments")}
        if op == "general":
            return {"op": "general", "institution": one("institution"), "comments": one("comments")}
        if op == "add":
            e = {"op": "add", "what": WHAT[one("what")], "name": one("name")}
            if "behaviour" in f:
                e["behavior"] = one("behaviour")
            return e
        if op == "add_group":
            return {"op": "addGroup", "year": one("year"), "name": one("name")}
        if op == "add_subgroup":
            return {"op": "addSubgroup", "year": one("year"), "group": one("group"), "name": one("name")}
        if op == "rename":
            return {"op": "rename", "what": WHAT[one("what")], "name": one("name"), "newName": one("new")}
        if op == "remove" and one("what") == "students":
            return {"op": "removeStudents", "year": one("year"), "group": one("group"), "subgroup": one("subgroup")}
        if op == "remove":
            return {"op": "remove", "what": WHAT[one("what")], "name": one("name")}
        if op == "add_activity":
            return {"op": "addActivity", "activity": activity()}
        if op == "change_activity":
            return {"op": "changeActivity", "id": int(one("id")), "activity": activity()}
        if op == "remove_activity":
            return {"op": "removeActivity", "id": int(one("id"))}
        if op in ("add_constraint", "change_constraint"):
            t = SCHEMA[one("kind")]
            c = {"type": t["name"], "weight": float(one("weight")), "active": one("active") == "on", "comments": one("comments"),
                 "values": {fd["name"]: value(fd["kind"], f.get("f%d" % i, [])) for i, fd in enumerate(t["fields"])}}
            if op == "add_constraint":
                return {"op": "addConstraint", "space": t["space"], "constraint": c}
            return {"op": "changeConstraint", "space": t["space"], "at": int(one("at")), "constraint": c}
        raise SystemExit("drive.py's edit %r has no counterpart here" % op)

    def post(self, path, fields):
        status, body = self.api.call("POST", "/orgs/%s/timetables/%s/edits" % (self.api.org, self.tt), {"edit": self.edit_of(fields)})
        if status == 201:
            return False, "Done"
        if status == 422:
            return True, body["error"]
        raise SystemExit("an edit gave %d %r" % (status, body))

    def request(self, method, path, fields):
        """A removal without `confirm`: drive.py wants the question that the original asks first, with what goes with it. The app's
        question is its own page; here its preview gives the count, which is what drive.py checks."""
        status, body = self.api.call("POST", "/orgs/%s/timetables/%s/edits/preview" % (self.api.org, self.tt), {"edit": self.edit_of(fields)})
        n = (body.get("takes") or {}).get("activities", -1) if status == 200 else -1
        page = (b"Are you sure you want to delete this teacher and all related activities and constraints?"
                b"This also removes %d activit%s" % (n, b"y" if n == 1 else b"ies") + b'name="confirm" value="yes"')
        return 200, None, page

    def get(self, path):
        """drive.py also looks at the port's timetable pages; the app has none of those (its grid is W2's)."""
        return 200, None, b""


def more_edits(api, tt, rows, root, problems):
    """Edits that drive.py doesn't make (rooms, buildings, details), made here to the XML from the original's source, and through the
    app: Rules::addBuilding, modifyBuilding (rules.cpp 12398), removeBuilding (12370), addRoom, modifyRoom (12077), removeRoom
    (12021), and the setters of the teachers', subjects', tags' and students' forms. Returns how many were made."""
    r = root
    n = 0

    def edit(e, change, refused=None):
        nonlocal n
        status, body = api.call("POST", "/orgs/%s/timetables/%s/edits" % (api.org, tt), {"edit": e})
        n += 1
        if refused is not None:
            if status != 422 or refused not in body.get("error", ""):
                problems.append("%s: should be refused with %r, got %d %r" % (e["op"], refused, status, body))
            return
        if status != 201:
            problems.append("%s: refused: %r" % (e, body))
            return
        change()

    def lst(tag):
        e = r.find(tag)
        if e is None:
            e = drive.sub(r, tag)
        return e

    def set_text(parent, tag, text):
        e = parent.find(tag)
        if e is None:
            e = drive.sub(parent, tag)
        e.text = text

    buildings, rooms = lst("Buildings_List"), lst("Rooms_List")
    edit({"op": "addBuilding", "name": "Web building"}, lambda: drive.sub(drive.sub(buildings, "Building"), "Name", "Web building"))
    edit({"op": "addBuilding", "name": "Web building"}, None, refused="Could not insert item. Must be a duplicate")

    def add_room():
        rm = drive.sub(rooms, "Room")
        for tag, text in (("Name", "Web room"), ("Building", "Web building"), ("Capacity", "30"), ("Virtual", "false")):
            drive.sub(rm, tag, text)
    edit({"op": "addRoom", "name": "Web room", "building": "Web building", "capacity": 30}, add_room)
    edit({"op": "addRoom", "name": "", "building": "", "capacity": 30}, None, refused="Incorrect name")

    subject = r.find("Subjects_List/Subject")
    if subject is not None:
        name = subject.find("Name").text

        def details():
            for tag, text in (("Long_Name", "A long name"), ("Code", "C1"), ("Comments", "Made-up comment")):
                set_text(subject, tag, text)
        edit({"op": "details", "what": "subject", "name": name, "longName": "A long name", "code": "C1", "comments": "Made-up comment"}, details)
    tag = r.find("Activity_Tags_List/Activity_Tag")
    if tag is not None:
        edit({"op": "tagPrintable", "name": tag.find("Name").text, "printable": False}, lambda: set_text(tag, "Printable", "false"))
    teacher = r.find("Teachers_List/Teacher")
    subjects = [e.text for e in r.findall("Subjects_List/Subject/Name")][:2]
    if teacher is not None:
        tname = teacher.find("Name").text
        # The dialog goes up to the number of days times hours (teachersform.cpp 354).
        slots = len(r.findall("Days_List/Day")) * len(r.findall("Hours_List/Hour"))
        target = min(7, slots)
        edit({"op": "teacherTarget", "name": tname, "target": target}, lambda: set_text(teacher, "Target_Number_of_Hours", str(target)))
        edit({"op": "teacherTarget", "name": tname, "target": slots + 1}, None, refused="Invalid target number of hours")

        def qualified():
            q = teacher.find("Qualified_Subjects")
            if q is None:
                q = drive.sub(teacher, "Qualified_Subjects")
            for e in list(q):
                q.remove(e)
            for x in subjects:
                drive.sub(q, "Qualified_Subject", x)
        edit({"op": "teacherSubjects", "name": tname, "subjects": subjects}, qualified)
    sets = r.findall("Students_List/Year") + r.findall("Students_List/Year/Group") + r.findall("Students_List/Year/Group/Subgroup")
    if sets:
        sname = sets[-1].find("Name").text

        def number():
            for e in sets:  # a group or subgroup in several places is one set
                if e.find("Name").text == sname:
                    set_text(e, "Number_of_Students", "25")
        edit({"op": "studentsNumber", "name": sname, "number": 25}, number)

    real = [rm for rm in rooms.findall("Room") if (rm.findtext("Virtual") or "false") == "false" and rm.findtext("Name") != "Web room"]
    if real:
        old = real[0].find("Name").text

        # The dialog's spin box goes from 1 (modifyroomform.cpp), so a room read with capacity 0 is saved with 1.
        capacity = max(1, int(real[0].findtext("Capacity") or 30000))

        def rename_room():
            real[0].find("Name").text = "Renamed room"
            set_text(real[0], "Capacity", str(capacity))
            for e in rooms.iter("Real_Room"):
                if e.text == old:
                    e.text = "Renamed room"
            drive.rename(r, rows, {"Room", "Rooms", "RealRooms"}, old, "Renamed room")
        edit({"op": "changeRoom", "name": old, "newName": "Renamed room", "building": real[0].findtext("Building") or "", "capacity": capacity}, rename_room)

        def remove_room():
            for v in rooms.findall("Room"):
                for st in v.findall("Set_of_Real_Rooms"):
                    for e in st.findall("Real_Room"):
                        if e.text == "Renamed room":
                            st.remove(e)
                    st.find("Number_of_Real_Rooms").text = str(len(st.findall("Real_Room")))
            for c in r.findall("Space_Constraints_List/ConstraintActivityPreferredRoom"):
                for e in c.findall("Real_Room"):
                    if e.text == "Renamed room":
                        c.remove(e)
                if c.find("Number_of_Real_Rooms") is not None:
                    c.find("Number_of_Real_Rooms").text = str(len(c.findall("Real_Room")))
            rooms.remove(real[0])
            drive.Removal(r, rows, drive.removal_table(), drive.count_tags()).update_constraints()
        edit({"op": "removeRoom", "name": "Renamed room"}, remove_room)
    first_building = buildings.find("Building")
    if first_building is not None:
        old = first_building.find("Name").text

        def rename_building():
            first_building.find("Name").text = "Renamed building"
            for rm in rooms.findall("Room"):
                if rm.findtext("Building") == old:
                    rm.find("Building").text = "Renamed building"
            for c in r.findall("Space_Constraints_List/ConstraintBuildingMinActivitiesInEachAvailableTimeSlot"):
                if c.findtext("Building") == old:
                    c.find("Building").text = "Renamed building"
        edit({"op": "renameBuilding", "name": old, "newName": "Renamed building"}, rename_building)

        def remove_building():
            for rm in rooms.findall("Room"):
                if rm.findtext("Building") == "Renamed building":
                    rm.find("Building").text = ""
            buildings.remove(first_building)
            drive.Removal(r, rows, drive.removal_table(), drive.count_tags()).update_constraints()
        edit({"op": "removeBuilding", "name": "Renamed building"}, remove_building)
    return n


def readwrite(image, folder):
    """FET reads and writes every file of folder/in into folder/out (tools/schema/reference/driver.cpp)."""
    (folder / "out").mkdir(parents=True, exist_ok=True)
    subprocess.run(["docker", "run", "--rm", "--network", "none", "-e", "LANG=C.UTF-8", "-v", "%s:/w" % folder, image, "/w/in", "/w/out", "text"],
                   check=True, stdout=subprocess.DEVNULL)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--url", default="http://localhost:8080")
    p.add_argument("--every", type=int, default=1)
    p.add_argument("--image", default="fet-app-readwrite")
    p.add_argument("--work", default="/tmp/fet-w3-check")
    a = p.parse_args()
    work = pathlib.Path(a.work)
    shutil.rmtree(work, ignore_errors=True)
    examples = sorted((ROOT / "upstream" / "fet-7.14.1" / "examples").rglob("*.fet"))[:: a.every]
    first, second = work / "first", work / "second"
    (first / "in").mkdir(parents=True)
    (second / "in").mkdir(parents=True)
    for i, f in enumerate(examples):
        shutil.copy(f, first / "in" / ("%d.fet" % i))
    readwrite(a.image, first)
    api = Api(a.url)
    rows = drive.schema()
    totals = {"same": 0, "differ": 0, "refused_both": 0, "edits": 0, "refused_edits": 0, "split_removed": 0, "removed_activities": 0,
              "removed_constraints": 0, "more_edits": 0, "problems": 0}
    made = []
    for i, f in enumerate(examples):
        rel = f.relative_to(ROOT / "upstream" / "fet-7.14.1" / "examples")
        ok = (first / "out" / ("%d.status" % i)).read_text().strip() == "exit 0"
        status, body = api.call("POST", "/orgs/%s/timetables?name=%s" % (api.org, urllib.parse.quote(f.name)), data=f.read_bytes())
        if not ok:
            if status == 422:
                totals["refused_both"] += 1
            else:
                totals["problems"] += 1
                print("PROBLEM %s: FET refuses it, the app imported it (%d)" % (rel, status))
            continue
        if status != 201:
            totals["problems"] += 1
            print("PROBLEM %s: the app refuses it: %r" % (rel, body))
            continue
        tt = body["id"]
        want = first / "out" / ("%d.fet" % i)
        root = ET.parse(want).getroot()
        ex = drive.Example(Server(api, tt), rows, root, f.name)
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            ex.run(KINDS)
        for line in said.getvalue().splitlines():
            if not line.startswith("NO TIMETABLE"):  # drive.py's look at the port's own timetable pages, which the app hasn't
                print(line)
        more = []
        totals["more_edits"] += more_edits(api, tt, rows, root, more)
        for problem in more:
            totals["problems"] += 1
            print("PROBLEM %s: %s" % (rel, problem))
        drive.write_xml(root, second / "in" / ("%d.fet" % i))
        status, got, _ = api.call("GET", "/orgs/%s/timetables/%s/fet" % (api.org, tt), raw=True)
        (second / ("%d.app.fet" % i)).write_bytes(got)
        made.append((i, rel))
        for k, n in (("edits", "edits"), ("refused_edits", "refused")):
            totals[k] += ex.counts[n]
        totals["split_removed"] += ex.counts.get("split", 0)
        totals["removed_activities"] += ex.counts.get("removed_activities", 0)
        totals["removed_constraints"] += ex.counts.get("removed_constraints", 0)
        for problem in ex.problems:
            totals["problems"] += 1
            print("PROBLEM %s: %s" % (rel, problem))
        api.call("DELETE", "/orgs/%s/timetables/%s" % (api.org, tt))
    readwrite(a.image, second)
    first_differ = None
    for i, rel in made:
        status = (second / "out" / ("%d.status" % i)).read_text().strip()
        want = second / "out" / ("%d.fet" % i)
        got = second / ("%d.app.fet" % i)
        if status == "exit 0" and want.read_bytes() == got.read_bytes():
            totals["same"] += 1
        else:
            totals["differ"] += 1
            print("DIFFER %s (FET: %s)" % (rel, status))
            first_differ = first_differ or (want, got)
    print(" ".join("%s=%d" % kv for kv in totals.items()), "of", len(examples))
    if first_differ:
        subprocess.run(["diff", str(first_differ[0]), str(first_differ[1])])
    ok = totals["differ"] == 0 and totals["problems"] == 0
    print("W3 check passed" if ok else "W3 check failed")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())

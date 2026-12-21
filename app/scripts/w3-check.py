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
    examples = sorted((ROOT / "upstream" / "fet-7.14.0" / "examples").rglob("*.fet"))[:: a.every]
    first, second = work / "first", work / "second"
    (first / "in").mkdir(parents=True)
    (second / "in").mkdir(parents=True)
    for i, f in enumerate(examples):
        shutil.copy(f, first / "in" / ("%d.fet" % i))
    readwrite(a.image, first)
    api = Api(a.url)
    rows = drive.schema()
    totals = {"same": 0, "differ": 0, "refused_both": 0, "edits": 0, "refused_edits": 0, "split_removed": 0, "removed_activities": 0,
              "removed_constraints": 0, "problems": 0}
    made = []
    for i, f in enumerate(examples):
        rel = f.relative_to(ROOT / "upstream" / "fet-7.14.0" / "examples")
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

#!/usr/bin/env python3
"""Drives web_server with HTTP requests and compares what it saves with what model_cli writes for the same edits.

    drive.py pack EXAMPLES_DIR ARCHIVE                         (here: packs the original's examples)
    drive.py run SERVER MODEL_CLI ARCHIVE WEB_DIR WORK [N]    (on the VM: every example, or every N-th)

For each example: open it in the server and save it at once, which must give what model_cli writes for the file. Then make a list
of edits in the server, and the same edits here to the XML that model_cli wrote; the server's saved file must be byte for byte what model_cli
writes for the edited XML. Edits that must be refused are made too, and must leave the saved file as it was. A file that model_cli
refuses must be refused by the server, with the open file kept.

The port is AGPL-3.0, derived from FET by Liviu Lalescu, Volker Dirr and contributors.
"""

import html
import http.client
import io
import pathlib
import re
import subprocess
import sys
import tarfile
import urllib.parse
import xml.etree.ElementTree as ET

sys.dont_write_bytecode = True
PORT = 18093
HERE = pathlib.Path(__file__).resolve().parent
SCHEMA = HERE.parent.parent / "model_schema" / "src"


def pack(examples, archive):
    archive.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "w:xz", preset=1) as tar:
        for f in sorted(examples.rglob("*.fet")):
            data = f.read_bytes()
            info = tarfile.TarInfo(str(f.relative_to(examples)))
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))


def schema():
    """For each type of constraint: its fields, as (kind, tag)."""
    out, name = {}, None
    for f in sorted(SCHEMA.glob("rows_*.rt")):
        for line in f.read_text().splitlines():
            m = re.match(r'        name: b"(\w+)",', line)
            if m:
                name = m.group(1)
                out[name] = []
            m = re.search(r'Field \{ name: b"\w+", kind: FieldKind::(\w+), tag: b"([^"]*)"', line)
            if m and name:
                out[name].append((m.group(1), m.group(2)))
    return out


class Server:
    def __init__(self, binary, folder, web):
        self.p = subprocess.Popen([binary, str(folder), str(web), str(PORT)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        line = self.p.stdout.readline()
        if b"Listening" not in line:
            raise SystemExit("the server didn't start: %r" % line)

    def request(self, method, path, fields=None):
        c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=120)
        body = urllib.parse.urlencode(fields or [], doseq=True)
        headers = {"Content-Type": "application/x-www-form-urlencoded"} if method == "POST" else {}
        c.request(method, path, body if method == "POST" else None, headers)
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, r.getheader("Location"), data

    def get(self, path):
        return self.request("GET", path)

    def post(self, path, fields):
        """The message on the page that the answer leads to: (refused, text)."""
        status, location, _ = self.request("POST", path, fields)
        if status != 303:
            raise SystemExit("POST %s gave %d" % (path, status))
        _, _, page = self.get(location)
        m = re.search(rb'<p class="(refused|done)" role="\w+">(.*?)</p>', page, re.S)
        if not m:
            return None, ""
        return m.group(1) == b"refused", html.unescape(m.group(2).decode().replace("<br />", "\n").replace("<br>", "\n"))

    def stop(self):
        self.p.kill()
        self.p.wait()


def model_cli(binary, source, target):
    r = subprocess.run([binary, str(source), str(target)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return r.returncode


def write_xml(root, path):
    path.write_bytes(b'<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="utf-8"))


def sub(parent, tag, text=None):
    e = ET.SubElement(parent, tag)
    if text is not None:
        e.text = text
    return e


def rename(root, rows, kind, old, new):
    """`old` to `new` in every constraint field of this kind, as `Rules::modifyTeacher` and the like do."""
    for lst in ("Time_Constraints_List", "Space_Constraints_List"):
        found = root.find(lst)
        for c in (found if found is not None else []):
            tags = {t for k, t in rows.get(c.tag[len("Constraint"):], []) if k in kind}
            for child in c:
                if child.tag in tags and child.text == old:
                    child.text = new


class Example:
    """One example: the edits, made in the server and in the XML."""

    def __init__(self, server, rows, root, name):
        self.s, self.rows, self.root, self.name = server, rows, root, name
        self.problems = []
        self.counts = {"edits": 0, "refused": 0}

    def edit(self, fields, change=None, refused=None):
        """An edit; `change` makes it in the XML. If `refused` is given, the server must refuse it with a message containing that."""
        got_refused, message = self.s.post("/edit", fields)
        self.counts["edits"] += 1
        if refused is not None:
            self.counts["refused"] += 1
            if not got_refused or refused not in message:
                self.problems.append("%s: should be refused with %r, got %r %r" % (fields[0][1], refused, got_refused, message))
            return
        if got_refused or message != "Done":
            self.problems.append("%s: refused: %r" % (fields, message))
            return
        if change:
            change()

    def run(self, kinds):
        r = self.root
        days = [d.find("Name").text for d in r.find("Days_List").findall("Day")]
        hours = [h.find("Name").text for h in r.find("Hours_List").findall("Hour")]
        teachers = r.find("Teachers_List")
        subjects = r.find("Subjects_List")
        tags = r.find("Activity_Tags_List")
        students = r.find("Students_List")
        acts = r.find("Activities_List")
        ids = [int(a.find("Id").text) for a in acts.findall("Activity")]
        new_id = max(ids + [0]) + 1

        def general():
            for tag, text in (("Institution_Name", "Made-up institution"), ("Comments", "Edited & saved by the web test")):
                e = r.find(tag)
                if e is None:
                    e = sub(r, tag)
                e.text = text
        self.edit([("op", "general"), ("institution", "Made-up institution"), ("comments", "Edited & saved by the web test")], general)
        first_teacher = teachers.find("Teacher/Name").text if teachers.find("Teacher/Name") is not None else None
        halves = r.find("Mode") is not None and r.find("Mode").text == "Mornings_Afternoons"
        behaviour = [("behaviour", "Unrestricted")] if halves else []

        def add_teacher():
            t = sub(teachers, "Teacher")
            sub(t, "Name", "Web teacher")
            if halves:
                sub(t, "Mornings_Afternoons_Behavior", "Unrestricted")
        if halves:
            self.edit([("op", "add"), ("what", "teacher"), ("name", "Web teacher")], refused="Please select an option")
        self.edit([("op", "add"), ("what", "teacher"), ("name", "Web teacher")] + behaviour, add_teacher)
        self.edit([("op", "add"), ("what", "teacher"), ("name", "Web teacher")] + behaviour, refused="Must be a duplicate")
        self.edit([("op", "add"), ("what", "teacher"), ("name", "")], refused="Incorrect name")
        self.edit([("op", "add"), ("what", "subject"), ("name", "Web subject")],
                  lambda: sub(sub(subjects, "Subject"), "Name", "Web subject"))
        self.edit([("op", "add"), ("what", "subject"), ("name", "Spare subject")], lambda: None)
        self.edit([("op", "remove"), ("what", "subject"), ("name", "Spare subject")], lambda: None)
        self.edit([("op", "add"), ("what", "tag"), ("name", "Web tag")], lambda: sub(sub(tags, "Activity_Tag"), "Name", "Web tag"))

        def add_students():
            y = sub(students, "Year")
            sub(y, "Name", "Web year")
            g = sub(y, "Group")
            sub(g, "Name", "Web group")
            sub(sub(g, "Subgroup"), "Name", "Web subgroup")
        self.edit([("op", "add"), ("what", "students"), ("name", "Web year")], lambda: None)
        self.edit([("op", "add_group"), ("year", "Web year"), ("name", "Web group")], lambda: None)
        self.edit([("op", "add_subgroup"), ("year", "Web year"), ("group", "Web group"), ("name", "Web subgroup")], add_students)

        def add_activity():
            a = sub(acts, "Activity")
            for tag, text in (("Teacher", "Web teacher"), ("Subject", "Web subject"), ("Activity_Tag", "Web tag"), ("Students", "Web subgroup"),
                              ("Duration", "1"), ("Total_Duration", "1"), ("Id", str(new_id)), ("Activity_Group_Id", "0"), ("Active", "true"),
                              ("Comments", "")):
                sub(a, tag, text)
        activity = [("teachers", "Web teacher"), ("subject", "Web subject"), ("tags", "Web tag"), ("students", "Web subgroup"), ("duration", "1"),
                    ("active", "on"), ("comments", "")]
        self.edit([("op", "add_activity")] + activity, add_activity)
        bad = [(k, "No such subject" if k == "subject" else v) for k, v in activity]
        self.edit([("op", "add_activity")] + bad, refused="No such subject")

        if first_teacher is not None:
            def rename_teacher():
                for t in teachers.findall("Teacher"):
                    if t.find("Name").text == first_teacher:
                        t.find("Name").text = "Renamed teacher"
                for a in acts.findall("Activity"):
                    for t in a.findall("Teacher"):
                        if t.text == first_teacher:
                            t.text = "Renamed teacher"
                rename(r, self.rows, {"Teacher"}, first_teacher, "Renamed teacher")
            self.edit([("op", "rename"), ("what", "teacher"), ("name", first_teacher), ("new", "Renamed teacher")], rename_teacher)

        locked = False
        if days and hours:
            fields = self.rows["ActivityPreferredStartingTime"]
            values = [str(new_id), days[0], hours[0], "true"]

            def lock(weight):
                c = sub(r.find("Time_Constraints_List"), "ConstraintActivityPreferredStartingTime")
                sub(c, "Weight_Percentage", weight)
                for (k, tag), v in zip(fields, values):
                    sub(c, tag, v)
                sub(c, "Active", "true")
                sub(c, "Comments", "")
                return c
            form = [("op", "add_constraint"), ("kind", str(kinds["Activity preferred starting time"])), ("weight", "100"), ("active", "on"),
                    ("f0", str(new_id)), ("f1", "0"), ("f2", "0"), ("f3", "on"), ("comments", "")]
            self.edit(form, lambda: lock("100"))
            self.edit(form, refused="duplicate")
            locked = True
            at = len(r.find("Time_Constraints_List")) - 1

            stem = self.name[:-4] + "_0"  # the name that it was saved as
            status, _, page = self.s.get("/timetables/%s_teachers_days_horizontal.html" % stem)
            self.counts["timetable"] = status == 200 and b"Web subject" in page
            if not self.counts["timetable"]:
                m = re.search(rb'<p class="refused" role="alert">(.*?)</p>', page, re.S)
                print("NO TIMETABLE %s: %d %s" % (self.name, status, (m.group(1) if m else page[:200]).decode(errors="replace")[:300]))
            status, _, page = self.s.get("/timetables/%s_index.html" % stem)
            if status != 200:
                self.problems.append("the timetables' index gave %d %r" % (status, page[:200]))

            def weaker():
                r.find("Time_Constraints_List")[at].find("Weight_Percentage").text = "95"
            change = [("op", "change_constraint"), ("at", str(at))] + [(k, "95" if k == "weight" else v) for k, v in form[1:]]
            self.edit(change, weaker)

        if len(hours) >= 2:
            def longer():
                for a in acts.findall("Activity"):
                    if a.find("Id").text == str(new_id):
                        a.find("Duration").text = "2"
                        a.find("Total_Duration").text = "2"
            self.edit([("op", "change_activity"), ("id", str(new_id))] + [(k, "2" if k == "duration" else v) for k, v in activity], longer)
        if locked:
            self.edit([("op", "remove_activity"), ("id", str(new_id))], refused="not supported yet")
        self.edit([("op", "remove"), ("what", "teacher"), ("name", "Web teacher")], refused="not supported yet")


VOID = {"meta", "link", "input", "br", "hr", "img"}


class Page(__import__("html.parser").parser.HTMLParser):
    """Checks that the tags are balanced, and reads the first form whose `op` is given, as a browser would send it."""

    def __init__(self, op=None):
        super().__init__(convert_charrefs=True)
        self.op, self.stack, self.errors = op, [], []
        self.forms, self.form, self.select, self.textarea = [], None, None, None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag not in VOID:
            self.stack.append(tag)
        if tag == "form":
            self.form = {"action": a.get("action"), "fields": []}
        elif self.form is None:
            return
        elif tag == "input":
            kind = a.get("type", "text")
            if kind == "checkbox" and "checked" not in a:
                return
            self.form["fields"].append((a["name"], a.get("value", "")))
        elif tag == "select":
            self.select = {"name": a["name"], "multiple": "multiple" in a, "options": [], "chosen": []}
        elif tag == "option" and self.select is not None:
            self.select["options"].append(a.get("value", ""))
            if "selected" in a:
                self.select["chosen"].append(a.get("value", ""))
        elif tag == "textarea":
            self.textarea = [a["name"], ""]

    def handle_data(self, data):
        if self.textarea is not None:
            self.textarea[1] += data

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if not self.stack or self.stack[-1] != tag:
            self.errors.append("</%s> after %s" % (tag, self.stack[-3:]))
        else:
            self.stack.pop()
        if self.form is None:
            return
        if tag == "select" and self.select is not None:
            chosen = self.select["chosen"] or ([] if self.select["multiple"] or not self.select["options"] else self.select["options"][:1])
            for v in chosen:
                self.form["fields"].append((self.select["name"], v))
            self.select = None
        elif tag == "textarea" and self.textarea is not None:
            self.form["fields"].append(tuple(self.textarea))
            self.textarea = None
        elif tag == "form":
            self.forms.append(self.form)
            self.form = None

    def find(self, op):
        for f in self.forms:
            if ("op", op) in f["fields"]:
                return f["fields"]
        return None


def check_page(server, path, problems):
    status, _, body = server.get(path)
    p = Page()
    p.feed(body.decode())
    p.close()
    if status != 200 or p.errors or p.stack:
        problems.append("%s: %d %s %s" % (path, status, p.errors[:3], p.stack[-3:]))
    return p


def every_form(server, cli, folder, work, name, problems):
    """Every page, and the form of every type of constraint of the file's mode, sent back as it is shown. Whatever is kept must be saved
    and read back the same by model_cli."""
    server.post("/open", [("name", name)])
    for path in ("/", "/subjects", "/tags", "/teachers", "/students", "/activities", "/constraints"):
        check_page(server, path, problems)
    status, location, _ = server.get("/timetables/")
    if status != 303 or server.get(location)[0] != 200:
        problems.append("/timetables/ gave %d, then %s" % (status, location))
    p = check_page(server, "/constraints", problems)
    kinds = re.findall(r'<option value="(\d+)">', server.get("/constraints")[2].decode())
    kept = refused = 0
    reasons = {}
    for kind in kinds:
        page = check_page(server, "/constraint?kind=" + kind, problems)
        fields = page.find("add_constraint")
        if fields is None:
            problems.append("type %s: no form" % kind)
            continue
        got_refused, message = server.post("/edit", fields)
        if got_refused:
            refused += 1
            lines = [l for l in message.splitlines() if l.strip() and not l.startswith("Could not read file") and not l.startswith("There is something")]
            first = re.sub(r"\d+", "N", lines[0]) if lines else message
            reasons[first[:90]] = reasons.get(first[:90], 0) + 1
        else:
            kept += 1
    if kept:
        _, _, page = server.get("/constraints")
        last = re.findall(rb'/constraint\?space=(\d)&amp;at=(\d+)', page)
        for space, at in last[-2:]:
            check_page(server, "/constraint?space=%s&at=%s" % (space.decode(), at.decode()), problems)
    saved = name[:-4] + "_forms.fet"
    server.post("/save", [("name", saved)])
    again = work / (saved + ".cli.fet")
    code = model_cli(cli, folder / saved, again)
    if code != 0 or again.read_bytes() != (folder / saved).read_bytes():
        problems.append("%s: after every form, model_cli gives %d and %s" % (name, code, "the same" if code == 0 and again.read_bytes() == (folder / saved).read_bytes() else "another file"))
    print("forms of %s: %d types, %d kept, %d refused" % (name, len(kinds), kept, refused))
    for reason, n in sorted(reasons.items(), key=lambda kv: -kv[1])[:8]:
        print("   %4d refused: %s" % (n, reason))
    return len(kinds)


def run(server_bin, cli, archive, web, work, every):
    import shutil
    shutil.rmtree(work, ignore_errors=True)
    folder = work / "files"
    folder.mkdir(parents=True)
    rows = schema()
    names = []
    with tarfile.open(archive) as tar:
        for i, m in enumerate(sorted(tar.getmembers(), key=lambda m: m.name)):
            if i % every:
                continue
            name = "e%03d.fet" % i
            (folder / name).write_bytes(tar.extractfile(m).read())
            names.append((name, m.name))
    server = Server(server_bin, folder, web)
    try:
        status, _, page = server.get("/")
        if status != 200 or names[0][0].encode() not in page:
            raise SystemExit("the file page doesn't list the files")
        for bad in ("../x.fet", ".x.fet", "x.txt", "a b.fet"):
            refused, _ = server.post("/open", [("name", bad)])
            if not refused:
                raise SystemExit("the name %r was let through" % bad)
        kinds = {}
        totals = {"same": 0, "differ": 0, "refused_both": 0, "edits": 0, "refused_edits": 0, "timetables": 0, "problems": 0}
        first = None
        for name, original in names:
            want = work / (name + ".cli.fet")
            code = model_cli(cli, folder / name, want)
            refused, message = server.post("/open", [("name", name)])
            if code != 0:
                if refused:
                    totals["refused_both"] += 1
                else:
                    totals["problems"] += 1
                    print("PROBLEM %s: model_cli refuses, the server opened it" % original)
                continue
            if refused:
                totals["problems"] += 1
                print("PROBLEM %s: the server refuses it: %s" % (original, message[:200]))
                continue
            if not kinds:
                _, _, page = server.get("/constraints")
                for m in re.finditer(rb'<option value="(\d+)">([^<]*)</option>', page):
                    kinds.setdefault(html.unescape(m.group(2).decode()), int(m.group(1)))
            saved0 = name[:-4] + "_0.fet"
            server.post("/save", [("name", saved0)])
            if (folder / saved0).read_bytes() != want.read_bytes():
                totals["differ"] += 1
                print("DIFFER %s: opened and saved" % original)
                continue
            root = ET.parse(want).getroot()  # in the current format, which reads back the same
            ex = Example(server, rows, root, name)
            ex.run(kinds)
            saved = name[:-4] + "_web.fet"
            server.post("/save", [("name", saved)])
            write_xml(root, work / (name + ".py.fet"))
            code = model_cli(cli, work / (name + ".py.fet"), work / (name + ".py.cli.fet"))
            totals["edits"] += ex.counts["edits"]
            totals["refused_edits"] += ex.counts["refused"]
            totals["timetables"] += 1 if ex.counts.get("timetable") else 0
            if ex.problems:
                totals["problems"] += len(ex.problems)
                for p in ex.problems:
                    print("PROBLEM %s: %s" % (original, p))
            if code == 0 and (folder / saved).read_bytes() == (work / (name + ".py.cli.fet")).read_bytes():
                totals["same"] += 1
            else:
                totals["differ"] += 1
                print("DIFFER %s: after the edits (model_cli %d)" % (original, code))
                if first is None:
                    first = (folder / saved, work / (name + ".py.cli.fet"))
        # Every form, in one example of each mode.
        modes, forms = {}, 0
        for name, original in names:
            want = work / (name + ".cli.fet")
            if not want.exists():
                continue
            mode = ET.parse(want).getroot().find("Mode").text
            if mode not in modes:
                modes[mode] = name
        for mode, name in sorted(modes.items()):
            problems = []
            forms += every_form(server, cli, folder, work, name, problems)
            totals["problems"] += len(problems)
            for p in problems[:20]:
                print("PROBLEM forms of %s (%s): %s" % (name, mode, p))
        totals["forms"] = forms

        # A file that the reader refuses: its message is shown, and the open file stays open.
        (folder / "broken.fet").write_bytes(b'<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.0">\n<Institution_Name>x</Institution_Name>\n')
        open_before = re.search(rb'<span class="file">([^<]*)</span>', server.get("/")[2]).group(1)
        refused, message = server.post("/open", [("name", "broken.fet")])
        open_after = re.search(rb'<span class="file">([^<]*)</span>', server.get("/")[2]).group(1)
        if not refused or "XML" not in message or open_before != open_after:
            totals["problems"] += 1
            print("PROBLEM broken.fet: %r %r, open %r then %r" % (refused, message[:200], open_before, open_after))
        else:
            print("broken.fet refused: %s" % message.splitlines()[0][:160])
        print(" ".join("%s=%d" % kv for kv in totals.items()), "of", len(names))
        if first:
            subprocess.run(["diff", str(first[1]), str(first[0])])
        return 0 if totals["differ"] == 0 and totals["problems"] == 0 else 1
    finally:
        server.stop()


if __name__ == "__main__":
    if sys.argv[1] == "pack":
        pack(pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3]))
    else:
        a = sys.argv[2:]
        sys.exit(run(a[0], a[1], pathlib.Path(a[2]), pathlib.Path(a[3]), pathlib.Path(a[4]), int(a[5]) if len(a) > 5 else 1))

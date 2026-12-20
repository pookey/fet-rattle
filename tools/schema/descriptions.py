"""Turns getDescription and getDetailedDescription into template strings (the plain text form, in English).

`{w}` weight, `{i3}` field 3 as a number, `{t3}` as text, `{n3}` how many items it has, `{b3}` yes/no, `{d3}` day, `{h3}` hour,
`{a3}` and `{A3}` short and long description of an activity. `{*3|x}` repeats x for each item of field 3, `{,3|x}` puts ", "
and `{;3|x}` puts "; " between them; inside x a letter without a number is the item itself, and `{i}` in a list of sets is the
set's position from 1. `{?3|x|y}` is x if the field is set (a name that isn't empty, a number from 1, an interval end before the
end of the day, a list with items, or true), else y. `{S3|x|y}` and `{E3|x|y|z}` pick the morning, the afternoon or the end of the
afternoon of an interval on real days."""
import re
from cxx import STR, close, functions, literal, norm, tight

TR = r"tr\((" + STR + "(?:" + STR + ")*)(?:," + STR + "(?:" + STR + r")*)?(?:,\w+)?\)"


def top_split(s, sep):
    out, d, i, last = [], 0, 0, 0
    while i < len(s):
        c = s[i]
        if c == '"':
            i += 1
            while s[i] != '"':
                i += 2 if s[i] == "\\" else 1
        elif c in "([{":
            d += 1
        elif c in ")]}":
            d -= 1
        elif c == sep and d == 0:
            out.append(s[last:i])
            last = i + 1
        i += 1
    return out + [s[last:]]


def plain(t):
    """Keep the plain text half of `if(!richText){..}else{..}`."""
    for k in ("r", "colors", "richText", "showTeacherDetails"):
        t = t.replace("Q_UNUSED(%s);" % k, "")
    while "if(!richText){" in t:
        i = t.index("if(!richText){")
        e = close(t, i + len("if(!richText){") - 1, "{", "}")
        inside = t[i + len("if(!richText){"):e]
        if t.startswith("else{", e + 1):
            t = t[:i] + inside + t[close(t, e + 5, "{", "}") + 1:]
        elif inside.endswith("return s;"):
            t = t[:i] + inside
        else:
            raise SystemExit("unknown rich text: " + t[i:e + 200])
    return t


class Describe:
    def __init__(self, name, field):
        self.name, self.field, self.vars = name, field, {}

    def fail(self, s):
        raise SystemExit("%s: unknown description: %s" % (self.name, s[:500]))

    def args(self, text, args):
        nums = sorted(set(re.findall(r"%(\d)", text)))
        if len(nums) != len(args):
            self.fail(text + " with %d arguments" % len(args))
        return re.sub(r"%(\d)", lambda m: args[nums.index(m[1])], text)

    def tr(self, s):
        """`tr(..).arg(..)...` as a template, or None."""
        m = re.match(TR, s)
        if not m:
            return None
        args, pos = [], m.end()
        while s.startswith(".arg(", pos):
            e = close(s, pos + 4, "(", ")")
            args.append(self.expr(s[pos + 5:e]))
            pos = e + 1
        if pos != len(s):
            self.fail(s)
        if args or "%" not in literal(m[1]):
            return self.args(literal(m[1]), args)
        return literal(m[1])

    def expr(self, s):
        parts = top_split(s, "+")
        if len(parts) > 1 and not re.fullmatch(r"\w+\+1", s):
            return "".join(self.expr(p) for p in parts)
        if re.fullmatch(STR, s):
            return literal(s)
        t = self.tr(s)
        if t is not None:
            return t
        f = self.field
        for pat, out in (
            (r'QString\((' + STR + r')\)', lambda m: literal(m[1])),
            (r"translatedCommaSpace\(\)", lambda m: ", "),
            (r"translatedSemicolonSpace\(\)", lambda m: "; "),
            (r"(?:CustomFETString::number|QString::number)\((.*)\)", lambda m: self.expr(m[1])),
            (r"weightPercentage", lambda m: "{w}"),
            (r"yesNoTranslated\((\w+)\)", lambda m: "{b%d}" % f(m[1])),
            (r"getActivityDescription\(r,(\w+)\)", lambda m: "{a%d}" % f(m[1])),
            (r"getActivityDetailedDescription\(r,(\w+)\)", lambda m: "{A%d}" % f(m[1])),
            (r"r\.daysOfTheWeek\[(\w+)\]", lambda m: "{d%d}" % f(m[1])),
            (r"r\.hoursOfTheDay\[(\w+)\]", lambda m: "{h%d}" % f(m[1])),
            (r"(\w+)\.join\(translatedCommaSpace\(\)\)", lambda m: "{,%d|{t}}" % f(m[1])),
            (r"(\w+)\.count\(\)", lambda m: "{n%d}" % f(m[1])),
        ):
            m = re.fullmatch(pat, s)
            if m:
                return out(m)
        if s in self.vars:
            return self.vars[s]
        if re.fullmatch(r"\w+", s):
            i = f(s)
            return "{%s%d}" % ("n" if s in ("n_activities",) else self.kind(i), i)
        self.fail(s)

    def kind(self, i):
        return "t" if self.textual[i] else "i"

    def item(self, s, names):
        """Template of a loop body; names maps an expression to its placeholder."""
        for k, v in names.items():
            s = s.replace(k, v)
        old, self.vars = self.vars, {"ITEMA": "{a}", "ITEML": "{A}", "ITEMI": "{i}", "ITEMT": "{t}", "ITEMD": "{d}", "ITEMH": "{h}", "s": "", "SUB": self.vars.get("SUB", "")}
        self.run(s)
        t, self.vars = self.vars["s"], old
        return t

    def add(self, v, t):
        self.vars[v] = self.vars.get(v, "") + t

    def statement(self, s):
        f = self.field
        ACT = lambda e: {"getActivityDescription(r,%s)" % e: "ITEMA", "getActivityDetailedDescription(r,%s)" % e: "ITEML"}
        m = re.fullmatch(r"QString (\w+(?:,\w+)*);", s)
        if m:
            for v in m[1].split(","):
                self.vars[v] = ""
            return
        m = re.fullmatch(r"(?:QString )?(\w+)=(.*);", s)
        if m and not m[2].startswith("="):
            self.vars[m[1]] = self.expr(m[2])
            return
        m = re.fullmatch(r"(\w+)\+=(.*),s\+=translatedCommaSpace\(\);", s)
        if m:
            return self.add(m[1], self.expr(m[2]) + ", ")
        m = re.fullmatch(r"(\w+)\+=(.*);", s)
        if m:
            return self.add(m[1], self.expr(m[2]))
        m = re.fullmatch(r"(\w+)\.chop\(translatedCommaSpace\(\)\.size\(\)\);", s)
        if m:
            t = self.vars[m[1]]
            i = t.rindex("{*")
            if close(t, i, "{", "}") != len(t) - 1 or not t.endswith(", }"):
                self.fail(s + " after " + t)
            self.vars[m[1]] = t[:i] + "{," + t[i + 2:-3] + "}"
            return
        # choices
        for pat in (r'if\((\w+)!=""\)(.*?;)else (.*)', r"if\((\w+)>=1\)(.*?;)else (.*)", r"if\((\w+)<r\.nHoursPerDay\)(.*?;)else (s\+=.*)", r"if\((\w+)\)\{(.*?;)\}else\{(.*)\}"):
            m = re.fullmatch(pat, s)
            if m:
                a, b = self.branch(m[2]), self.branch(m[3])
                if a[0] != b[0]:
                    self.fail(s)
                return self.add(a[0], "{?%d|%s|%s}" % (f(m[1]), a[1], b[1]))
        m = re.fullmatch(r"if\((\w+)<r\.nHoursPerDay\)(\w+)=(.*?);else if\(\1<2\*r\.nHoursPerDay\)\2=(.*?);else \2=(.*?);", s)
        if m:
            self.vars[m[2]] = "{E%d|%s|%s|%s}" % (f(m[1]), self.expr(m[3]), self.expr(m[4].replace("[%s-r.nHoursPerDay]" % m[1], "[%s]" % m[1])), self.expr(m[5]))
            return
        m = re.fullmatch(r"if\((\w+)<r\.nHoursPerDay\)(\w+)=(.*?);else \2=(.*?);", s)
        if m:
            h = "{h%d}" % f(m[1])
            self.vars[m[2]] = "{S%d|%s|%s}" % (f(m[1]), self.expr(m[3]), self.expr(m[4].replace("[%s-r.nHoursPerDay]" % m[1], "[%s]" % m[1])))
            return
        # loops
        m = re.fullmatch(r"for\(int (\w+):std::as_const\((\w+)\)\)\{?(\w+)\+=(.*?;)(s\+=\"\\n\";)?\}?", s)
        if m:
            return self.add(m[3], "{*%d|%s}" % (f(m[2]), self.item("s+=" + m[4] + (m[5] or ""), ACT(m[1]) | {"CustomFETString::number(%s)" % m[1]: "ITEMI"})))
        m = re.fullmatch(r"for\(int i=0;i<n_activities;i\+\+\)\{(.*?)(if\(i<n_activities-1\)s\+=translatedCommaSpace\(\);)?\}", s)
        if m:
            return self.add("s", "{%s%d|%s}" % ("," if m[2] else "*", f("activitiesIds"), self.item(m[1], ACT("activitiesIds[i]"))))
        m = re.fullmatch(r"for\(int i=0;i<(\w+)\.count\(\);i\+\+\)(\w+)\+=r\.daysOfTheWeek\[\1\.at\(i\)\]\+QString\(\" \"\)\+r\.hoursOfTheDay\[(\w+)\.at\(i\)\]\+translatedCommaSpace\(\);", s)
        if m and f(m[1]) == f(m[3]):
            return self.add(m[2], "{*%d|{d} {h}, }" % f(m[1]))
        m = re.fullmatch(r'for\(int i=0;i<([\w.()]+);i\+\+\)\{if\((\w+)(?:\.at\(i\)|\[i\])>=0\)\{s\+=r\.daysOfTheWeek\[[^;]*;s\+=" ";\}if\((\w+)(?:\.at\(i\)|\[i\])>=0\)\{s\+=r\.hoursOfTheDay[^;]*;\}if\(i<\1-1\)s\+=translatedSemicolonSpace\(\);\}', s)
        if m and f(m[2]) == f(m[3]):
            return self.add("s", "{;%d|{g}{h}}" % f(m[2]))  # {g}: the day and a space, or nothing without a day
        m = re.fullmatch(r"for\(int i=0;i<(\w+)\.count\(\);i\+\+\)\{const QList<int>&days=\1\.at\(i\);const QList<int>&hours=(\w+)\.at\(i\);QString timeslots=QString\(\"\"\);"
                         r"for\(int j=0;j<days\.count\(\);j\+\+\)timeslots\+=r\.daysOfTheWeek\[days\.at\(j\)\]\+QString\(\" \"\)\+r\.hoursOfTheDay\[hours\.at\(j\)\]\+translatedCommaSpace\(\);"
                         r"timeslots\.chop\(translatedCommaSpace\(\)\.size\(\)\);s\+=(" + TR + r")\.arg\(i\+1\)\.arg\(timeslots\)\+(.*?);\}", s)
        if m and f(m[1]) == f(m[2]):
            return self.add("s", "{*%d|%s}" % (f(m[1]), self.args(self.tr(m[3]), ["{i}", "{,|{d} {h}}"]) + self.expr(m[m.lastindex])))
        m = re.fullmatch(r"for\(QStringList::const_iterator it=(\w+)\.constBegin\(\);it!=\1\.constEnd\(\);it\+\+\)\{(.*)\}", s)
        if m:
            return self.add("s", "{*%d|%s}" % (f(m[1]), self.item(m[2], {"arg(*it)": "arg(ITEMT)"})))
        m = re.fullmatch(r"for\(const QString&(\w+):std::as_const\((\w+)\)\)\{(.*?)(if\(i<\2\.count\(\)-1\)s\+=translatedCommaSpace\(\);i\+\+;)?\}", s)
        if m:
            return self.add("s", "{%s%d|%s}" % ("," if m[4] else "*", f(m[2]), self.item(m[3], {"arg(%s)" % m[1]: "arg(ITEMT)"})))
        m = re.fullmatch(r"if\(!(\w+)\.isEmpty\(\)\)(for.*)", s)
        if m:
            return self.statement(m[2])
        m = re.fullmatch(r'if\(!(\w+)\.isEmpty\(\)\)\{s\+=" \(";QStringList sl;for\(const QString&(\w+):std::as_const\(\1\)\)sl\.append\((.*?)\);s\+=sl\.join\(translatedCommaSpace\(\)\);s\+="\)";\}', s)
        if m:
            i = f(m[1])
            return self.add("s", "{?%d| ({,%d|%s})|}" % (i, i, self.item("s+=" + m[3] + ";", {"arg(%s)" % m[2]: "arg(ITEMT)"})))
        self.fail(s)

    def branch(self, s):
        m = re.fullmatch(r"(\w+)\+?=(.*);", s)
        if not m:
            self.fail(s)
        return m[1], self.expr(m[2])

    def run(self, t):
        pos = 0
        while pos < len(t):
            q, d = pos, 0
            while True:
                c = t[q]
                if c == '"':
                    q += 1
                    while t[q] != '"':
                        q += 2 if t[q] == "\\" else 1
                elif c in "({":
                    d += 1
                elif c in ")}":
                    d -= 1
                if d == 0 and c in ";}" and not t.startswith("else", q + 1):
                    break
                q += 1
            self.statement(t[pos:q + 1])
            pos = q + 1


SHORT_HEAD = tight('QString begin=QString("");if(!active)begin="✗ - ";QString end=QString("");if(!comments.isEmpty())end=translatedCommaSpace()+tr("C: %1").arg(comments);')
LONG_TAIL = {False: tight('if(!active){s+=tr("Active time constraint=%1").arg(yesNoTranslated(active));s+="\\n";}if(!comments.isEmpty()){s+=tr("Comments=%1").arg(comments);s+="\\n";}'),
             True: tight('if(!active){s+=tr("Active space constraint=%1").arg(yesNoTranslated(active));s+="\\n";}if(!comments.isEmpty()){s+=tr("Comments=%1").arg(comments);s+="\\n";}')}


def parse_descriptions(src, space, lookup, textual):
    """{class: (short, long)}; lookup(class, member) gives a field's position, textual(class) which fields hold text."""
    out = {}
    for which in (0, 1):
        for m, body in functions(src, r"^QString (Constraint\w+)::%s\(" % ("getDescription", "getDetailedDescription")[which]):
            name = m[1]
            t = re.sub(TR, lambda k: "tr(%s)" % k[1], plain(norm(body)))  # without the notes for translators
            t = re.sub(r"(?<=[;{}]);|^;", "", t)
            d = Describe(name, lambda member: lookup(name, member))
            d.textual = textual(name)
            if which == 0:
                if not t.startswith(SHORT_HEAD):
                    d.fail(t)
                t = t[len(SHORT_HEAD):]
                if t.startswith("return begin+"):  # the basic compulsory constraints
                    t = "QString s=" + t[len("return begin+"):].replace("+end;", ";return begin+s+end;")
                end = "return begin+s+end;"
            else:
                end = LONG_TAIL[space]
                if end not in t:
                    d.fail(t[-600:])
                rest = t[t.index(end) + len(end):]
                if rest not in ("return s;", "return richText?protect4(s):s;"):
                    d.fail(rest)
                t = t[:t.index(end) + len(end)]
            if not t.endswith(end):
                d.fail(t[-300:])
            t = t[:-len(end)].replace("int i=0;for(const", "for(const")
            d.run(t)
            out.setdefault(name, []).append(d.vars["s"])
    return out

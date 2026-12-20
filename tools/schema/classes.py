"""Parses the original's constraint classes: type numbers, members, what getXmlDescription writes, labels, modes. Strict."""
import re
from cxx import close, functions, literal, norm, strip_comments, match, tight
from readers import sequence

N = "CustomFETString::number"


def line(il, tag, value):
    return 's+=IL%d+"<%s>"+%s+"</%s>\\n";' % (il, tag, value, tag)


def dh(il, d, h, guard=False):
    g = "if(%s>=0)" if guard else "%.0s"
    return (g % d) + line(il, "Day", "protect(r.daysOfTheWeek[%s])" % d) + (g % h) + line(il, "Hour", "protect(r.hoursOfTheDay[%s])" % h)


END_NOTE = 's+=IL3+"<!-- Interval_End_Hour void means the end of the day (which has no name) -->\\n";'
VOID = 's+=IL3+"<Interval_End_Hour></Interval_End_Hour>\\n";' + END_NOTE
NOTE = 's+=IL3+"<!-- Morning or Afternoon -->\\n";'


def day_word(which, word):
    return 's+=IL3+"<Interval_%s_Day>%s</Interval_%s_Day>\\n";' % (which, word, which) + NOTE


def slot_loop(tag, n, guard):
    return 'for(int i=0;i<<n*>;i++){s+=IL3+"<' + tag + '>\\n";%s s+=IL3+"</' + tag + '>\\n";}'


WRITER = [
    ("open", 'QString s=IL2+"<<cls>>\\n";'),
    ("weight", line(3, "Weight_Percentage", N + "(weightPercentage)")),
    ("active", line(3, "Active", "trueFalse(active)")),
    ("comments", line(3, "Comments", "protect(comments)")),
    ("close", 's+=IL2+"</<cls>>\\n";return s;'),
    # lists: a count, then the items
    ("ids", line(3, "<ct>", N + "(<n>)") + "for(int i=0;i<<n>;i++)" + line(3, "<t>", N + "(<f>[i])")),
    ("ids", line(3, "<ct>", "QString::number(<f>.count())") + "for(int <v>:std::as_const(<f>))" + line(3, "<t>", N + "(<v>)")),
    ("names", line(3, "<ct>", "QString::number(<f>.count())") + "for(const QString&<v>:std::as_const(<f>))" + line(3, "<t>", "protect(<v>)")),
    ("names", line(3, "<ct>", "QString::number(<f>.count())") + "for(QStringList::const_iterator it=<f>.constBegin();it!=<f>.constEnd();it++)" + line(3, "<t>", "protect(*it)")),
    ("names_if_any", "if(!<f>.isEmpty()){" + line(3, "<ct>", "QString::number(<f>.count())") + "for(const QString&<v>:std::as_const(<f>))" + line(3, "<t>", "protect(<v>)") + "}"),
    ("slot_sets", line(3, "<ct>", "QString::number(<d>.count())") + "for(int i=0;i<<d>.count();i++){const QList<int>&days=<d>.at(i);const QList<int>&hours=<h>.at(i);"
     's+=IL3+"<<t>>\\n";' + line(4, "Number_of_Selected_Time_Slots", "QString::number(days.count())") + 'for(int j=0;j<days.count();j++){s+=IL4+"<Selected_Time_Slot>\\n";' + dh(5, "days.at(j)", "hours.at(j)") +
     's+=IL4+"</Selected_Time_Slot>\\n";}s+=IL3+"</<t>>\\n";}'),
    ("id_set", 's+=IL3+"<<t>>\\n";' + line(4, "Number_of_Activities", "QString::number(<f>.count())") + "for(int <v>:std::as_const(<f>))" + line(4, "Activity_Id", N + "(<v>)") + 's+=IL3+"</<t>>\\n";'),
    ("slot_pair", 's+=IL3+"<<t>>\\n";' + dh(4, "<d>", "<h>") + 's+=IL3+"</<t>>\\n";'),
    ("real_start", "if(<f><r.nHoursPerDay){" + day_word("Start", "Morning") + line(3, "Interval_Start_Hour", "protect(r.hoursOfTheDay[<f>])") + "}else{" +
     day_word("Start", "Afternoon") + line(3, "Interval_Start_Hour", "protect(r.hoursOfTheDay[<f>-r.nHoursPerDay])") + "}"),
    ("real_end", "if(<f><r.nHoursPerDay){" + day_word("End", "Morning") + line(3, "Interval_End_Hour", "protect(r.hoursOfTheDay[<f>])") + "}else if(<f><2*r.nHoursPerDay){" + day_word("End", "Afternoon") + line(3, "Interval_End_Hour", "protect(r.hoursOfTheDay[<f>-r.nHoursPerDay])") + "}else{" + day_word("End", "Afternoon") + VOID + "}"),
    ("start", line(3, "Interval_Start_Hour", "protect(r.hoursOfTheDay[<f>])")),
    ("end", "if(<f><r.nHoursPerDay){" + line(3, "Interval_End_Hour", "protect(r.hoursOfTheDay[<f>])") + "}else{" + VOID + "}"),
    ("day", "if(<f>>=0)" + line(3, "<t>", "protect(r.daysOfTheWeek[<f>])")),
    ("hour", "if(<f>>=0)" + line(3, "<t>", "protect(r.hoursOfTheDay[<f>])")),
    ("int_if", "if(<f>>=0)" + line(3, "<t>", N + "(<f>)")),
    ("duration", "if(<f>>=1)" + line(3, "<t>", N + "(<f>)") + 'else s+=IL3+"<<t>></<t>>\\n";'),
    ("bool", line(3, "<t>", "trueFalse(<f>)")),
    ("bool", 's+=IL3+"<<t>>";s+=trueFalse(<f>);s+="</<t>>\\n";'),
    ("bool", 'if(<f>)s+=IL3+"<<t>>true</<t>>\\n";else s+=IL3+"<<t>>false</<t>>\\n";'),
    ("text", line(3, "<t>", "protect(<f>)")),
    ("int", line(3, "<t>", N + "(<f>)")),
    ("int", line(3, "<t>", "QString::number(<f>)")),
]
for _g in (True, False):
    for _n, _d, _h in (("<n>", "<d>[i]", "<h>[i]"), ("<d>.count()", "<d>.at(i)", "<h>.at(i)")):
        _c = N + "(<n>)" if _n == "<n>" else "QString::number(<d>.count())"
        WRITER.insert(5, ("slots", line(3, "<ct>", _c) + "for(int i=0;i<" + _n + ';i++){s+=IL3+"<<t>>\\n";' + dh(4, _d, _h, _g) + 's+=IL3+"</<t>>\\n";}'))


def parse_header(src):
    """Type numbers, and each class's members with their initial values."""
    t = strip_comments(src)
    numbers = {m[1]: int(m[2]) for m in re.finditer(r"const int (CONSTRAINT_\w+)\s*=\s*(\d+);", t)}
    classes = {}
    for m in re.finditer(r"^class (Constraint\w+)\s*:\s*public (\w+)\s*\{(.*?)^\};", t, re.S | re.M):
        members = {}
        for k in re.finditer(r"^\t(int|double|bool|QString|QStringList|QList<[^;=]*>|QSet<[^;=]*>)\s+(\w+)\s*(?:=\s*([^;]+))?;", m[3], re.M):
            members[k[2]] = (k[1], k[3])
        classes[m[1]] = (m[2], members)
    declared = re.findall(r"^class (\w+)\b[^;]*?\{", t, re.M)
    return numbers, classes, declared


def switch_true(src, header):
    """Types for which a `switch(type)` function gives true."""
    body = norm(next(functions(src, header))[1])
    i = body.index("switch(type){")
    b = body[i + len("switch(type){"):]
    m = re.match(r"((?:case CONSTRAINT_\w+:(?:\[\[fallthrough\]\];)?)+)t=(true|false);break;default:t=(true|false);break;\}", b)
    if not m or m[2] == m[3]:
        raise SystemExit("unknown switch in " + header + ": " + b[-300:])
    return set(re.findall(r"CONSTRAINT_\w+", m[1])), m[2] == "true"


def strip_writer(b):
    # A negative value of the fields that have this "else" is written as nothing.
    b = re.sub(r"else\s+assert\(0\);", "", strip_comments(b))
    return norm(b).replace("Q_UNUSED(r);", "")


def parse_writers(src):
    out = {}
    for m, body in functions(src, r"^QString (Constraint\w+)::getXmlDescription\(Rules& r\)"):
        b = strip_writer(body)
        seq = sequence(m[1], "written text", WRITER, b)
        keys = [k for k, _ in seq]
        if keys[:2] != ["open", "weight"] or keys[-3:] != ["active", "comments", "close"]:
            raise SystemExit("%s: unexpected order %s" % (m[1], keys))
        if seq[0][1]["cls"] != m[1] or seq[-1][1]["cls"] != m[1]:
            raise SystemExit("%s: other element name" % m[1])
        out[m[1]] = seq[2:-3]
    return out


def constructor_values(src, weight):
    """What each class's constructor without arguments assigns: class -> {member: value}. `weight` gets the types with a weight."""
    out = {}
    for m in re.finditer(r"^(Constraint\w+)::\1\(\)[^{]*\{(.*?)^\}", strip_comments(src), re.S | re.M):
        out[m[1]] = {}
        for k in filter(None, norm(m[2]).split(";")):
            a = re.fullmatch(r"(?:this->)?(\w+)=(.+)", k)
            if a and a[1] == "weightPercentage":
                weight[m[1]] = a[2]
            elif a and a[1] != "type":
                out[m[1]][a[1]] = a[2]
            elif not a and not re.fullmatch(r"(?:this->)?\w+\.clear\(\)", k):
                raise SystemExit("%s: unknown in constructor: %s" % (m[1], k))
    return out


def type_names(src):
    out = {}
    for m in re.finditer(r"^(Constraint\w+)::\1\(([^)]*)\)[^{]*\{(.*?)^\}", strip_comments(src), re.S | re.M):
        k = re.search(r"type\s*=\s*(CONSTRAINT_\w+)", m[3])
        if not k or out.setdefault(m[1], k[1]) != k[1]:
            raise SystemExit("no type number for " + m[1])
    return out


if __name__ == "__main__":
    import collections, sys
    for f in ("timeconstraint", "spaceconstraint"):
        s = open(sys.argv[1] + f + ".cpp", encoding="utf-8").read()
        h = open(sys.argv[1] + f + ".h", encoding="utf-8").read()
        w = parse_writers(s)
        num, cl, decl = parse_header(h)
        print(f, len(w), len(num), len(cl), decl[:4], len(type_names(s)))
        print(collections.Counter(k for x in w.values() for k, _ in x))
        for g in ("canBeUsedInOfficialMode", "canBeUsedInMorningsAfternoonsMode", "canBeUsedInBlockPlanningMode", "canBeUsedInTermsMode"):
            a, b = switch_true(s, r"^bool \w+Constraint::" + g)
            print(g, len(a), b)
        a, b = switch_true(s, r"^bool \w+ConstraintCanHaveAnyWeight")
        print(len(a), b)

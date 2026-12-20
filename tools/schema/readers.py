"""Parses the original's constraint readers (Rules::readX) and dispatch chain into small programs. Strict: any statement that
matches no template stops the run."""
import re
from cxx import close, functions, literal, match, norm, tight

T = "QString text=xmlReader.readElementText();"
RAISE = "xmlReader.raiseError(tr(%s)%s);FAIL;"


def bad(x, args):
    return '%s{xmlReader.raiseError(tr("%s")%s);FAIL;}' % ("", x, args)


WHO = {"Teacher": "Teacher", "StudentsSet": "Students set", "ActivityTag": "Activity tag", "Subject": "Subject",
       "Room": "Room", "Building": "Building"}
WARN = "RulesReconcilableMessage::warning(parent,tr(\"FET warning\"),tr(<msg$>,<note$>)"
INFO = 'RulesReconcilableMessage::information(parent,tr("FET information"),tr(<msg$>)'
NO = 'if(!(text=="no"||text=="false"||text=="0"))'
IDOK = 'if(!correctActivityId(text)){xmlReader.raiseError(tr("Activity with id %1 does not exist").arg(text));FAIL;}'
INC = '{xmlReader.raiseError(tr("%1 is incorrect").arg("<tag>"));FAIL;}'


def day(v):
    return 'for(%s=0;%s<nDaysPerWeek;%s++)if(daysOfTheWeek[%s]==text)break;if(%s>=nDaysPerWeek){xmlReader.raiseError(tr("Day %%1 is nonexistent").arg(text));FAIL;}' % ((v,) * 5)


def hour(v, word="Hour"):
    return 'for(%s=0;%s<nHoursPerDay;%s++)if(hoursOfTheDay[%s]==text)break;if(%s>=nHoursPerDay){xmlReader.raiseError(tr("%s %%1 is nonexistent").arg(text));FAIL;}' % ((v,) * 5 + (word,))


LOOP = "while(xmlReader.readNextStartElement()){"


def slots(tags, word, i):
    cond = 'xmlReader.name()==QString("<dt>")' + ('||xmlReader.name()==QString("Day")' if tags else "")
    cond2 = 'xmlReader.name()==QString("<ht>")' + ('||xmlReader.name()==QString("Hour")' if tags else "")
    return (LOOP + "if(" + cond + "){" + T + "cn-><d>.append(0);" + day("cn-><d>[<i>]") + "}else if(" + cond2 + "){" + T +
            "cn-><h>.append(0);" + hour("cn-><h>[<i>]", word) + "}ELSE}<i>++;if(!(<i>==cn-><d>.count())||!(<i>==cn-><h>.count()))" + INC)


BRANCH = [
    ("weight_old", "xmlReader.skipCurrentElement();cn->weightPercentage=<n#>;"),
    ("weight", T + "cn->weightPercentage=customFETStrToDouble(text);"),
    ("false_only", T + 'if(text=="false"){cn-><f>=false;}'),
    ("comments", T + "cn->comments=text;"),
    ("compulsory", T + 'if(text=="yes"){cn->weightPercentage=100;}else{cn->weightPercentage=0;}'),
    ("compulsory_cisd", T + 'if(text=="yes"){cn->weightPercentage=95;cn-><f>=true;foundCISD=true;}else{cn->weightPercentage=0;cn-><f>=false;foundCISD=true;}'),
    ("int", T + "cn-><f>=text.toInt();"),
    ("count", T + "<c>=text.toInt();"),
    ("int_lt0", T + "cn-><f>=text.toInt();if(cn-><f><0)" + INC),
    ("int_lt0", T + "cn-><f>=text.toInt();if(!(cn-><f>>=0))" + INC),
    ("int_0_half", T + "cn-><f>=text.toInt();if(cn-><f><0||cn-><f>>nDaysPerWeek/2)" + INC),
    ("int_1_days", T + "cn-><f>=text.toInt();if(cn-><f><=0||cn-><f>>nDaysPerWeek)" + INC),
    ("int_1_half", T + "cn-><f>=text.toInt();if(cn-><f><=0||cn-><f>>nDaysPerWeek/2)" + INC),
    ("int_1_term", T + "cn-><f>=text.toInt();if(cn-><f><=0||cn-><f>>nDaysPerTerm*nHoursPerDay)" + INC),
    ("int_0_half_go_on", T + 'cn-><f>=text.toInt();if(cn-><f><0||cn-><f>>nDaysPerWeek/2){xmlReader.raiseError(tr("%1 is incorrect").arg("<tag>"));}'),
    ("int_positive", T + "int mat=text.toInt();if(mat<=0)" + INC + "cn-><f>=mat;"),
    ("int_min_activities", T + "cn-><f>=text.toInt();if(cn-><f><=0||cn-><f>>MAX_ACTIVITIES){xmlReader.raiseError(tr(\"The minimum number of activities must be greater than or equal to 1 and less than or equal to %1.\").arg(MAX_ACTIVITIES));FAIL;}"),
    ("int_warn_who", T + "cn-><f>=text.toInt();if(cn-><f>><lim*>){" + INFO + ".arg(cn-><w>).arg(text));}"),
    ("int_warn", T + "cn-><f>=text.toInt();if(cn-><f>><lim*>){" + INFO + ".arg(text));}"),
    ("int_plus1", T + "cn-><f>=text.toInt()+1;"),
    ("int_zero1", T + "cn-><f>=text.toInt();if(cn-><f>==0){" + INFO + ");cn-><f>=1;}"),
    ("duration", T + "if(!text.isEmpty()){cn-><f>=text.toInt();}else{cn-><f>=-1;}"),
    ("id", T + IDOK + "cn-><f>=text.toInt();"),
    ("id_list", T + IDOK + "cn-><f>.append(text.toInt());"),
    ("id_list", T + IDOK + "cn-><f>.append(text.toInt());<n>++;"),
    ("id_list", T + IDOK + "int ti=text.toInt();cn-><f>.append(ti);<n>++;"),
    ("id_preferred_day", T + IDOK + 'cn-><f>=text.toInt();if(!apdHash.value(cn-><f>,QSet<ConstraintActivityPreferredDay*>()).isEmpty()){xmlReader.raiseError(tr(<msg$>).arg(cn-><f>));FAIL;}'),
    ("tag_count", T + "<c>=text.toInt();if(<c><2){xmlReader.raiseError(tr(<msg$>));FAIL;}"),
    ("tag_list", T + 'if(!correctActivityTag(text)){xmlReader.raiseError(tr("Activity tag %1 does not exist").arg(text));FAIL;}if(readTags.contains(text)){xmlReader.raiseError(tr(<msg$>).arg(text));FAIL;}else{readTags.insert(text);}cn-><f>.append(text);'),
    ("tag_list_unchecked", T + "if(readTags.contains(text)){xmlReader.raiseError(tr(<msg$>).arg(text));FAIL;}else{readTags.insert(text);}cn-><f>.append(text);"),
    ("room_count", T + '<c>=text.toInt();if(<c><=0){xmlReader.raiseError(tr("%1 is incorrect (should be greater than or equal to 1)",<note$>).arg("<tag>"));FAIL;}'),
    ("room_list", T + 'if(!correctRoom(text)){xmlReader.raiseError(tr("Room %1 does not exist").arg(text));FAIL;}cn-><f>.append(text);'),
    ("true_only", T + 'if(text=="true"){cn-><f>=true;}'),
    ("true_false", T + 'if(text=="true")cn-><f>=true;else cn-><f>=false;'),
    ("yes_no", T + 'if(text=="yes"||text=="true"||text=="1"){cn-><f>=true;foundCISD=true;}else{' + NO + "{" + WARN + ");}cn-><f>=false;foundCISD=true;}"),
    ("yes_no", T + 'if(text=="true"||text=="1"||text=="yes"){cn-><f>=true;}else{' + NO + "{" + WARN + ");}cn-><f>=false;}"),
    ("yes_no_arg", "foundAllowAMAMException=true;" + T + 'if(text=="yes"||text=="true"||text=="1"){cn-><f>=true;}else{' + NO + "{" + WARN + '.arg("<tag>"));}cn-><f>=false;}'),
    ("empty_days_old", T + 'if(text=="true")cn-><f>=0;else cn-><f>=nDaysPerWeek;'),
    ("interval_start", T + hour("h1") + "cn-><f>=h1;"),
    ("interval_end", T + 'if(text==""){cn-><f>=nHoursPerDay;}else{for(h2=0;h2<nHoursPerDay;h2++)if(hoursOfTheDay[h2]==text)break;if(h2>=nHoursPerDay){xmlReader.raiseError(tr("Hour %1 is nonexistent (it is also not void, to specify end of the day)").arg(text));FAIL;}cn-><f>=h2;}'),
    ("start_day", T + '''if(text==QString("Morning")){startDay=0;}else if(text==QString("Afternoon")){startDay=1;}else{startDay=-2;xmlReader.raiseError(tr("'Interval_Start_Day' %1 is neither 'Morning' nor 'Afternoon'","Keep the quoted fields untranslated").arg(text));FAIL;}'''),
    ("end_day", T + '''if(text==QString("Morning")){endDay=0;}else if(text==QString("Afternoon")){endDay=1;}else{endDay=-2;xmlReader.raiseError(tr("'Interval_End_Day' %1 is neither 'Morning' nor 'Afternoon'","Keep the quoted fields untranslated").arg(text));FAIL;}'''),
    ("day", T + day("cn-><f>")),
    ("slot_last", "int d=-1;int h=-1;" + LOOP + 'if(xmlReader.name()==QString("Day")){' + T + day("d") + '}else if(xmlReader.name()==QString("Hour")){' + T + hour("h") + "}ELSE}<i>++;cn-><d>.append(d);cn-><h>.append(h);if(d==-1||h==-1)" + INC),
    ("slot", slots(True, "Hour", "i")),
    ("slot", slots(False, "Hour", "i")),
    ("slot_day_word", slots(True, "Day", "i")),
    ("slot_pair", LOOP + 'if(xmlReader.name()==QString("Day")){' + T + day("cn-><d>") + '}else if(xmlReader.name()==QString("Hour")){' + T + hour("cn-><h>") + "}ELSE}"),
    ("id_set", LOOP + 'if(xmlReader.name()==QString("Number_of_Activities")){' + T + '<c>=text.toInt();}else if(xmlReader.name()==QString("Activity_Id")){' + T + IDOK + "cn-><f>.append(text.toInt());}ELSE}"
     'if(<c>==-1){xmlReader.raiseError(tr("Field %1 not met").arg("Number_of_Activities"));FAIL;}else if(<c>!=cn-><f>.count()){xmlReader.raiseError(tr("The value in field %1 is not equal to the number of %2 fields which were read",<note$>).arg("Number_of_Activities").arg("Activity_Id"));FAIL;}'
     "if(cn-><f>.isEmpty()){xmlReader.raiseError(tr(<empty$>));FAIL;}if(!uniqueActivityIds(cn-><f>)){xmlReader.raiseError(tr(<dup$>));FAIL;}"),
    ("slot_sets", "QList<int> days;QList<int> hours;" + LOOP + 'if(xmlReader.name()==QString("Number_of_Selected_Time_Slots")){' + T + 'tsc=text.toInt();}else if(xmlReader.name()==QString("Selected_Time_Slot")){' + LOOP +
     'if(xmlReader.name()==QString("Day")){' + T + "int day;" + day("day") + 'days.append(day);}else if(xmlReader.name()==QString("Hour")){' + T + "int hour;" + hour("hour") + "hours.append(hour);}ELSE}}ELSE}"
     'if(days.count()!=hours.count()){xmlReader.raiseError(tr("The number of %1 which were read is not equal to the number of %2 which were read",<n1$>).arg("Day").arg("Hour"));FAIL;}'
     'if(tsc!=days.count()){xmlReader.raiseError(tr("%1 does not coincide with the number of %2 which were read",<n2$>).arg("Number_of_Selected_Time_Slots").arg("Selected_Time_Slot"));FAIL;}cn-><d>.append(days);cn-><h>.append(hours);'),
]
for _w, _n in WHO.items():
    for _o in ("", ",true"):
        BRANCH.append(("name_" + _w + ("_opt" if _o else ""), T + 'if(!correct%s(text%s)){xmlReader.raiseError(tr("%s %%1 does not exist").arg(text));FAIL;}cn-><f>=text;' % (_w, _o, _n)))

COINCIDE = '{xmlReader.raiseError(tr("%1 does not coincide with the number of %2 which were read").arg("<a>").arg("<b>"));FAIL;}'
UNIQ = '{xmlReader.raiseError(tr("Incorrect list of activity id-s in the constraint - it contains duplicates"));FAIL;}'
IDINT = 'if(!correctActivityIdInt(cn-><f>)){xmlReader.raiseError(tr("Activity with id %1 does not exist").arg(cn-><f>));FAIL;}'
TAIL = [
    ("return", "return cn;"),
    ("weight", "verifyDoubleValue(parent,xmlReader,cn->weightPercentage,0.0,100.0);"),
    ("int_mode", "if(mode!=MORNINGS_AFTERNOONS)verifyIntValue(parent,xmlReader,cn-><f>,<lo*>,nDaysPerWeek-1);else verifyIntValue(parent,xmlReader,cn-><f>,<lo*>,nDaysPerWeek/2-1);"),
    ("int", "verifyIntValue(parent,xmlReader,cn-><f>,<lo*>,<hi*>);"),
    ("id", IDINT),
    ("unique2", "QList<int> tl;tl.append(cn-><f>);tl.append(cn-><g>);if(!uniqueActivityIds(tl))" + UNIQ),
    ("unique3", "QList<int> tl;tl.append(cn-><f>);tl.append(cn-><g>);tl.append(cn-><k>);if(!uniqueActivityIds(tl))" + UNIQ),
    ("count", "if(!(<x>==cn-><f>.count()))" + COINCIDE),
    ("count", "if(!(<x>==cn-><y>))" + COINCIDE),
    ("count", "if(!(<x>==<y>))" + COINCIDE),
    ("count_sets", 'if(<x>!=cn-><f>.count()){xmlReader.raiseError(tr("%1 does not coincide with the number of %2 which were read",<note$>).arg("<a>").arg("<b>"));FAIL;}'),
    ("empty_ids", 'if(cn-><f>.isEmpty()){xmlReader.raiseError(tr("Empty list of activity id-s in the constraint"));FAIL;}'),
    ("one_id", 'if(cn-><f>.count()==1){xmlReader.raiseError(tr("Only one activity id in the constraint"));FAIL;}'),
    ("unique_ids", "if(!uniqueActivityIds(cn-><f>))" + UNIQ),
    ("found", 'if(cn-><f><0){xmlReader.raiseError(tr("%1 not found").arg(<tag$>));FAIL;}'),
    ("found", 'if(!(cn-><f>>=0)){xmlReader.raiseError(tr("%1 not found").arg(<tag$>));FAIL;}'),
    ("cisd", "if(!foundCISD){cn-><f>=true;}"),
    ("amam", 'if(!foundAllowAMAMException){xmlReader.raiseError(tr("%1 not found").arg("<tag>"));FAIL;}'),
    ("some_rooms", "if(<c><=0){xmlReader.raiseError(tr(<msg$>));FAIL;}"),
    ("start_day", '''if(startDay==-1){xmlReader.raiseError(tr("Tag 'Interval_Start_Day' not met","Keep the quoted field untranslated"));FAIL;}else{cn-><f>+=startDay*nHoursPerDay;}'''),
    ("end_day", '''if(endDay==-1){xmlReader.raiseError(tr("Tag 'Interval_End_Day' not met","Keep the quoted field untranslated"));FAIL;}else{cn-><f>+=endDay*nHoursPerDay;}'''),
]
for _w, _n in WHO.items():
    for _k in ("", "First a", "Second a"):
        if _k and _w != "ActivityTag":
            continue
        TAIL.append(("name_" + _w, 'if(!correct%s(cn-><f>)){xmlReader.raiseError(tr("%s name is missing or is not valid in the constraint"));FAIL;}' % (_w, _k + _n[1:] if _k else _n)))

HEAD = [
    ("new", "<cls>*cn=new <cls>();"),
    ("init", "cn-><f>=<v*>;"),
    ("empty", 'cn-><f>="";'),
    ("bool", "bool <v>=false;"),
    ("clear", "cn-><f>.clear();"),
    ("n123", 'cn-><f>.append("N1");cn-><f>.append("N2");cn-><f>.append("N3");'),
    ("decl1", "int <a>=<v#>;"),
    ("decl2", "int <a>=<v#>,<b>=<w#>;"),
    ("decl0", "int <a>;"),
    ("assign", "<a>=<v#>;"),
    ("decl00", "int h1,h2;"),
    ("tags", "QSet<QString> readTags;"),
]
# Not data: these create another constraint or change one that was read before. docs/design/model.md describes them.
BY_HAND = ["TeacherNotAvailable", "StudentsSetNotAvailable", "Break", "RoomNotAvailable", "ActivityPreferredTime",
           "ActivityPreferredStartingTime", "ActivityPreferredRoom"]


def sequence(name, where, templates, s):
    """Split s into consecutive statements."""
    out, pos = [], 0
    while pos < len(s):
        if s.startswith(";", pos):
            pos += 1
            continue
        r = match(templates, s, pos)
        if not r:
            raise SystemExit("read%s: unknown %s: %s" % (name, where, s[pos:pos + 600]))
        out.append((r[0], r[1]))
        pos = r[2]
    return out


def parse_readers(src):
    result = {}
    for m, body in functions(src, r"^(Time|Space)Constraint\* Rules::read(\w+)\("):
        name, b = m[2], norm(body)
        if name in BY_HAND:
            result[name] = None
            continue
        i = b.index(LOOP)
        e = close(b, i + len(LOOP) - 1, "{", "}")
        head = sequence(name, "declaration", HEAD, b[:i])
        branches, pos, inner = [], i + len(LOOP), b[: e]
        while not inner.startswith("ELSE", pos):
            r = re.compile(r'(?:else )?if\(xmlReader\.name\(\)==QString\("(\w+)"\)(?:\|\|xmlReader\.name\(\)==QString\("(\w+)"\))?\)\{').match(inner, pos)
            if not r:
                raise SystemExit("read%s: unknown branch: %s" % (name, inner[pos:pos + 300]))
            end = close(b, r.end() - 1, "{", "}")
            t = match(BRANCH, b[r.end():end], full=True)
            if not t:
                raise SystemExit("read%s: unknown branch for %s: %s" % (name, r[1], b[r.end():end]))
            if "tag" in t[1] and t[1]["tag"] != r[1]:
                raise SystemExit("read%s: tag %s is reported as %s" % (name, r[1], t[1]["tag"]))
            if '||xmlReader.name()==QString("Day")' in b[r.end():end]:
                t[1]["alt"] = "Day"  # the slot's elements also have the plain names Day and Hour
            branches.append((r[1], r[2], t[0], t[1]))
            pos = end + 1
        if inner[pos:] != "ELSE":
            raise SystemExit("read%s: unexpected end" % name)
        result[name] = {"space": m[1] == "Space", "head": head, "branches": branches, "tail": sequence(name, "check", TAIL, b[e + 1:])}
    return result


V6 = "(version6AndAbove||(!probably5Morocco&&!probably5Algeria&&!probably5MA))&&"
OLD_MA = "(!version6AndAbove&&(probably5Morocco||probably5Algeria||probably5MA))&&"
BUTTONS = 'tr("Skip rest"),tr("See next"),QString(),1,0);if(t==0)'
DISPATCH = [
    ("read", "crt_constraint=read<r>(parent,xmlReader,xmlReadingLog);"),
    ("read", "crt_constraint=read<r>(parent,xmlReader,xmlReadingLog,<a>);"),
    ("read", "crt_constraint=read<r>(parent,xmlReader,xmlReadingLog,<a>,<b>);"),
    ("message", "if(<flag>){int t=" + INFO[:-1] + ")," + BUTTONS + "<flag>=false;}"),
    ("message2", "if(<flag>){int t=" + INFO[:-1] + ')+"\\n\\n"+tr(<msg2$>),' + BUTTONS + "<flag>=false;}"),
    ("ignore", 'int t=RulesReconcilableMessage::warning(parent,tr("FET warning"),tr(<msg$>),' + BUTTONS + "skipDeprecatedConstraints=true;crt_constraint=nullptr;xmlReader.skipCurrentElement();"),
]


def parse_dispatch(src):
    """Rows of (space, tag, when, message, reader) in the original's order; `when` is always, new, old or deprecated."""
    a = src.index("bool Rules::read(QWidget* parent, const QString& fileName")
    b = norm(src[a:src.index("\nbool Rules::write(", a)])
    rows = []
    for part, end, space in (("Time_Constraints_List", "Space_Constraints_List", False), ("Space_Constraints_List", "Timetable_Generation_Options_List", True)):
        s = b[b.index('xmlReader.name()==QString("%s")' % part):b.index('xmlReader.name()==QString("%s")' % end)]
        pos = s.index("crt_constraint=nullptr;") + len("crt_constraint=nullptr;")
        while not s.startswith("ELSE", pos):
            m = re.compile(r"(?:else )?if\(").match(s, pos)
            if not m:
                raise SystemExit("dispatch: " + s[pos:pos + 300])
            ce = close(s, m.end() - 1, "(", ")")
            cond = s[m.end():ce]
            if s[ce + 1] != "{":
                raise SystemExit("dispatch: " + s[pos:pos + 300])
            e = close(s, ce + 1, "{", "}")
            when = "always"
            for prefix, w in ((V6, "new"), (OLD_MA, "old")):
                if cond.startswith(prefix):
                    cond, when = cond[len(prefix):], w
            if cond.endswith("&&!skipDeprecatedConstraints"):
                cond, when = cond[:-len("&&!skipDeprecatedConstraints")], "deprecated"
            if cond.startswith("("):
                cond = cond[1:-1]
            tags = []
            for c in cond.split("||"):
                k = re.fullmatch(r'xmlReader\.name\(\)==QString\("(\w+)"\)', c)
                if not k:
                    raise SystemExit("dispatch condition: " + cond)
                tags.append(k[1])
            seq = sequence("", "dispatch for " + tags[0], DISPATCH, s[ce + 2:e])
            msg, reader = "", ""
            for key, g in seq:
                if key == "read":
                    reader = g["r"]
                else:
                    msg = literal(g["msg"]) + ("\n\n" + literal(g["msg2"]) if key == "message2" else "")
            if (when == "deprecated") != (reader == ""):
                raise SystemExit("dispatch: deprecated mismatch for " + tags[0])
            for t in tags:
                rows.append((space, t, when, msg, reader))
            pos = e + 1
    return rows


if __name__ == "__main__":
    import collections, sys
    text = open(sys.argv[1], encoding="utf-8").read()
    r = parse_readers(text)
    c = collections.Counter(b[2] for x in r.values() if x for b in x["branches"])
    d = parse_dispatch(text)
    print(len(r), len(d), c, collections.Counter(x[2] for x in d))
    used = {x[4] for x in d}
    print("readers not used", set(r) - used, "missing", used - set(r) - {""})

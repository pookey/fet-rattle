"""Extracts, for each constraint type, the checks of computeInternalStructure in order, with their exact messages. Strict: every
`return false` must belong to a message whose condition is known."""
import re
from cxx import STR, functions, literal, norm

S = "(" + STR + "(?:" + STR + ")*)(?:," + STR + "(?:" + STR + ")*)?"
CONDITIONS = [
    (r"teacher_ID<0|teacherIndex<0", "NoTeacher"), (r"ss==nullptr", "NoStudents"), (r"room_ID<0|_room<0", "NoRoom"), (r"t<0", "NoRoomInList"), (r"rr<0", "NoRealRoom"),
    (r"(days|selectedDays|oDays)\.at\(k\)>=r\.nDaysPerWeek|(p_)?days_L\[k\]>=r\.nDaysPerWeek", "SlotDay"),
    (r"hours\.at\(k\)>=r\.nHoursPerDay", "SlotHour"),
    (r"(selectedHours|oHours)\.at\(k\)==r\.nHoursPerDay|(p_)?hours_L\[k\]==r\.nHoursPerDay", "SlotHourLate"),
    (r"(selectedHours|oHours)\.at\(k\)>r\.nHoursPerDay|(p_)?hours_L\[k\]>r\.nHoursPerDay", "SlotHourRemoved"),
    (r"p_hours_L\[k\]<0\|\|p_days_L\[k\]<0|(selected|o)Days\.at\(k\)<0\|\|\1Hours\.at\(k\)<0", "SlotEmpty"),
    (r"day>=r\.nDaysPerWeek", "Day"), (r"hour==r\.nHoursPerDay", "HourLate"), (r"hour>r\.nHoursPerDay", "HourRemoved"),
    (r"_n_activities<=1|_activitiesIndices\.count\(\)(<=1|<2)", "FewActivities"), (r"activityTagsNames\.count\(\)<2", "FewTags"),
    (r"activitiesIndicesLists\.at\(i\)\.count\(\)<1", "UnusedTag"), (r"i==r\.nInternalActivities|ac==r\.nInternalActivities", "NoActivity"),
    (r"firstActivityIndex==secondActivityIndex(\|\|.*)?", "SameActivities"), (r"firstActivitiesIndicesList\.isEmpty\(\)", "NoFirstSet"),
    (r"secondActivitiesIndicesList\.isEmpty\(\)", "NoSecondSet"), (r"intersect", "SetsMeet"), (r"startHour>=endHour", "StartAfterEnd"), (r"startHour<0", "StartNegative"),
    (r"endHour>r\.nHoursPerDay", "EndTooLate"), (r"tgi==-1", "NoTag"), (r"day1>=r\.nDaysPerWeek", "FirstDay"), (r"hour1>=r\.nHoursPerDay", "FirstHour"),
    (r"day2>=r\.nDaysPerWeek", "SecondDay"), (r"hour2>=r\.nHoursPerDay", "SecondHour"), (r"day1==day2&&hour1==hour2", "SameSlot"),
    (r"selectedDays1\.count\(\)==0", "FirstSlotsEmpty"), (r"selectedDays2\.count\(\)==0", "SecondSlotsEmpty"), (r"timeSlotsSet1\.intersects\(timeSlotsSet2\)", "SlotsMeet"),
    (r"selectedDays\.count\(\)<2", "FewSets"), (r"tl\.count\(\)==0", "EmptySet"), (r"_activitiesIndices\.count\(\)==0", "NoActivities"), (r"dur==1", "DurationOne"),
    (r"maxDays<1", "MaxDays"), (r"allowEmpty\w+==false", "EmptyNotAllowed"),
]
OTHERWISE = [("does not affect any activity", "Useless"), ("refers to no activities", "NoActivities"), ("different durations", "DifferentDurations"), ("contain(s) no active activities", "NoActivitiesInSets")]


def parse_failures(src):
    out = {}
    for m, body in functions(src, r"^bool (Constraint\w+)::computeInternalStructure\("):
        t, rows = norm(body), []
        pat = re.compile(r"(?:if\(((?:[^(){}]|\((?:[^()]|\([^()]*\))*\))*)\)|(else))\{"
                         r"(?:\w+ConstraintIrreconcilableMessage::(warning|information)\(parent,tr\(" + S + r"\),tr\(" + S + r"\)((?:\.arg\([^;]*)?)\);"
                         r"|QString s=tr\(" + S + r"\);s\+=\"\\n\\n\";s\+=tr\(\"Constraint is:\"\)\+\"\\n\"\+getDetailedDescription\(r\);\w+::warning\(parent,tr\(\"FET warning\"\),s\);)return false;\}")
        for k in pat.finditer(t):
            if k[7]:
                title, text = "FET warning", literal(k[7]) + "\n\nConstraint is:\n%1"
            else:
                title, text = literal(k[4]), literal(k[5])
            if k[2]:
                fail = next((f for w, f in OTHERWISE if w in text), None)
            elif k[1] == "set1.intersects(set2)":
                fail = "SetsShareSlot" if "%2" in text and "%3" in text else "SlotsMeet"
            else:
                fail = next((f for p, f in CONDITIONS if re.fullmatch(p, k[1])), None)
            if not fail:
                raise SystemExit("%s: unknown check %s: %s" % (m[1], k[1], text))
            if (fail, title, text) not in rows:
                rows.append((fail, title, text))
            t2 = k[0]
        if t.count("return false;") != len(pat.findall(t)):
            raise SystemExit("%s: a check without a known message: %s" % (m[1], pat.sub("OK", t)[-900:]))
        out[m[1]] = rows
    return out


INACTIVE = [  # hasInactiveActivities, as patterns on the normalised body
    (r"Q_UNUSED\(r\);return false;", "Never"),
    (r"for\(int aid:std::as_const\(activitiesIds\)\)if\(!r\.inactiveActivities\.contains\(aid\)\)return false;return true;", "WhenNoneLeft"),
    (r"int count=0;for\(int i=0;i<n_activities;i\+\+\)if\(r\.inactiveActivities\.contains\(activitiesIds\[i\]\)\)count\+\+;if\(n_activities-count<=1\)return true;else return false;", "WhenOneLeft"),
    (r"int count=0;for\(int aid:std::as_const\(activitiesIds\)\)if\(r\.inactiveActivities\.contains\(aid\)\)count\+\+;if\(activitiesIds\.count\(\)-count<=1\)return true;else return false;", "WhenOneLeft"),
    (r"int cnt=0;.*?if\(activitiesIds\.count\(\)>=2&&\(cnt==activitiesIds\.count\(\)\|\|cnt==activitiesIds\.count\(\)-1\)\)return true;else return false;", "WhenOneLeftOfSeveral"),
    (r"(if\(r\.inactiveActivities\.contains\(\w*ctivityId\)\)return true;)+return false;", "WhenAny"),
    (r"QList<int> ?localActiveActs;.*if\(localActiveActs\.count\(\)==0&&localAllActs\.count\(\)>0\)return true;else return false;", "WhenNoMatchLeft"),
    (r"bool okf=false;.*if\(!okf\|\|!oks\)return true;return false;", "WhenEitherSetEmpty"),
    (r"for\(int aid:std::as_const\(activitiesAIds\)\)if\(!r\.inactiveActivities\.contains\(aid\)\)return false;for\(int aid:std::as_const\(activitiesBIds\)\)if\(!r\.inactiveActivities\.contains\(aid\)\)return false;return true;", "WhenBothSetsEmpty"),
]


def parse_inactive(src):
    out = {}
    for m, body in functions(src, r"^bool (Constraint\w+)::hasInactiveActivities\("):
        t = norm(body)
        out[m[1]] = next((n for p, n in INACTIVE if re.fullmatch(p, t)), None)
        if not out[m[1]]:
            raise SystemExit("%s: unknown hasInactiveActivities: %s" % (m[1], t))
    return out

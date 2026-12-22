#!/usr/bin/env python3
"""Writes minimal hand-made .fet files, one per constraint type that no example file uses.

Made-up data only (generic names). Each file is the same small school plus one extra constraint.
Run: python3 -I oracle/cases/make_cases.py   (writes oracle/cases/<ConstraintName>.fet)
The XML shapes come from each class's getXmlDescription in the original source.
"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"]
HOURS = ["P%d" % i for i in range(1, 9)]
SUBJECTS = ["Maths", "English", "Science"]
TAGS = ["Core", "Practical"]
MA_DAYS = ["Mon-am", "Mon-pm", "Tue-am", "Tue-pm", "Wed-am", "Wed-pm", "Thu-am", "Thu-pm"]
TERM_DAYS = ["t1-" + d for d in DAYS] + ["t2-" + d for d in DAYS]
TEACHERS = ["T1", "T2", "T3", "T4"]
# (teacher, subject, tags, students, duration, id, group id)
ACTS = [
    ("T1", "Maths", [], "G1", 1, 1, 1), ("T1", "Maths", [], "G1", 1, 2, 1), ("T1", "Maths", [], "G1", 1, 3, 1),
    ("T2", "English", ["Core"], "G1", 1, 4, 4), ("T2", "English", ["Core"], "G1", 1, 5, 4),
    ("T1", "Maths", [], "G2", 1, 6, 6), ("T1", "Maths", [], "G2", 1, 7, 6), ("T1", "Maths", [], "G2", 1, 8, 6),
    ("T3", "Science", ["Practical"], "G2", 2, 9, 9),
    ("T4", "English", ["Core"], "G2", 1, 10, 10), ("T4", "English", ["Core"], "G2", 1, 11, 10),
    ("T3", "Science", ["Practical"], "G1", 2, 12, 12),
]


def lst(tag, items):
    return "".join("<%s>%s</%s>" % (tag, i, tag) for i in items)


def base(time_extra, space_extra, mode="Official"):
    days = DAYS if mode == "Official" else (MA_DAYS if mode == "Mornings_Afternoons" else TERM_DAYS)
    # Kept at 7.14.0, so that the files stay the ones that the golden results were made from. FET 7.14.1 reads them the same way.
    o = ['<?xml version="1.0" encoding="UTF-8"?>', '<fet version="7.14.0">', "<Mode>%s</Mode>" % mode,
         "<Institution_Name>Example</Institution_Name>", "<Comments></Comments>"]
    if mode == "Terms":
        o.append("<Number_of_Terms>2</Number_of_Terms><Number_of_Days_Per_Term>5</Number_of_Days_Per_Term>")
    o.append("<Days_List><Number_of_Days>%d</Number_of_Days>" % len(days))
    o += ["<Day><Name>%s</Name></Day>" % d for d in days] + ["</Days_List>"]
    o.append("<Hours_List><Number_of_Hours>%d</Number_of_Hours>" % len(HOURS))
    o += ["<Hour><Name>%s</Name></Hour>" % h for h in HOURS] + ["</Hours_List>"]
    o.append("<Subjects_List>" + "".join("<Subject><Name>%s</Name></Subject>" % s for s in SUBJECTS) + "</Subjects_List>")
    o.append("<Activity_Tags_List>" + "".join("<Activity_Tag><Name>%s</Name></Activity_Tag>" % s for s in TAGS) + "</Activity_Tags_List>")
    o.append("<Teachers_List>" + "".join("<Teacher><Name>%s</Name>%s</Teacher>" % (t, "<Mornings_Afternoons_Behavior>Unrestricted</Mornings_Afternoons_Behavior>" if mode == "Mornings_Afternoons" else "") for t in TEACHERS) + "</Teachers_List>")
    o.append("<Students_List><Year><Name>Y1</Name><Number_of_Students>20</Number_of_Students>")
    for g in ("G1", "G2"):
        o.append("<Group><Name>%s</Name><Number_of_Students>20</Number_of_Students>"
                 "<Subgroup><Name>%ss</Name><Number_of_Students>20</Number_of_Students></Subgroup></Group>" % (g, g))
    o.append("</Year></Students_List>")
    o.append("<Activities_List>")
    for t, s, tags, st, d, i, gi in ACTS:
        o.append("<Activity><Teacher>%s</Teacher><Subject>%s</Subject>%s<Students>%s</Students><Duration>%d</Duration>"
                 "<Total_Duration>%d</Total_Duration><Id>%d</Id><Activity_Group_Id>%d</Activity_Group_Id><Active>true</Active>"
                 "<Comments></Comments></Activity>" % (t, s, lst("Activity_Tag", tags), st, d, d, i, 0 if gi == i and False else gi))
    o.append("</Activities_List>")
    o.append("<Buildings_List><Building><Name>B1</Name></Building><Building><Name>B2</Name></Building></Buildings_List>")
    o.append("<Rooms_List>"
             "<Room><Name>R1</Name><Building>B1</Building><Capacity>30</Capacity></Room>"
             "<Room><Name>R2</Name><Building>B1</Building><Capacity>30</Capacity></Room>"
             "<Room><Name>R3</Name><Building>B2</Building><Capacity>30</Capacity></Room></Rooms_List>")
    o.append("<Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage>"
             "<Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime>%s</Time_Constraints_List>" % time_extra)
    o.append("<Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage>"
             "<Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace>%s</Space_Constraints_List>" % space_extra)
    o.append("</fet>")
    return "\n".join(o) + "\n"


def c(name, *fields):
    """fields: (tag, value) pairs; weight 100, active, no comment are added."""
    body = "<Weight_Percentage>100</Weight_Percentage>"
    for tag, val in fields:
        body += "<%s>%s</%s>" % (tag, val, tag)
    body += "<Active>true</Active><Comments></Comments>"
    return "<%s>%s</%s>" % (name, body, name)


def acts(ids):
    return [("Number_of_Activities", len(ids))] + [("Activity_Id", i) for i in ids]


def slot(tag, d, h):
    return [(tag, "<Day>%s</Day><Hour>%s</Hour>" % (d, h))]


def selslots(pairs):
    return [("Number_of_Selected_Time_Slots", len(pairs))] + [
        ("Selected_Time_Slot", "<Day>%s</Day><Hour>%s</Hour>" % p) for p in pairs]


def two_slots(a, b):
    return [("First_Time_Slot", "<Day>%s</Day><Hour>%s</Hour>" % a), ("Second_Time_Slot", "<Day>%s</Day><Hour>%s</Hour>" % b)]


SET = (("Mon", "P1"), ("Mon", "P2"), ("Tue", "P1"), ("Tue", "P2"))
A, B = ("Mon", "P1"), ("Tue", "P1")


def sets_of(sets):
    f = [("Number_of_Selected_Sets_of_Time_Slots", len(sets))]
    for s in sets:
        f.append(("Selected_Set_of_Time_Slots",
                  "<Number_of_Selected_Time_Slots>%d</Number_of_Selected_Time_Slots>" % len(s)
                  + "".join("<Selected_Time_Slot><Day>%s</Day><Hour>%s</Hour></Selected_Time_Slot>" % p for p in s)))
    return f


def pair_sets(s1, s2):
    return [("Number_of_Sets_of_Time_Slots_1", len(s1))] if False else None


# name -> (time constraint xml or "", space constraint xml or "")
CASES = {}
MODES = {}
CUR = ["Official"]


def T(name, *fields):
    CASES[name] = (c(name, *fields), "")
    MODES[name] = CUR[0]


def S(name, *fields):
    CASES[name] = ("", c(name, *fields))
    MODES[name] = CUR[0]


T("ConstraintStudentsSetMaxDaysPerWeek", ("Students", "G1"), ("Max_Days_Per_Week", 4))
T("ConstraintStudentsSetMaxHoursContinuously", ("Maximum_Hours_Continuously", 3), ("Students", "G1"))
T("ConstraintStudentsSetMaxHoursDailyInInterval", ("Students", "G1"), ("Interval_Start_Hour", "P1"), ("Interval_End_Hour", "P4"), ("Maximum_Hours_Daily", 3))
T("ConstraintTeacherMaxHoursDailyInInterval", ("Teacher", "T1"), ("Interval_Start_Hour", "P1"), ("Interval_End_Hour", "P4"), ("Maximum_Hours_Daily", 2))
T("ConstraintStudentsSetMaxSpanPerDay", ("Max_Span", 6), ("Students", "G1"))
T("ConstraintTeacherNoTwoConsecutiveDays", ("Teacher", "T3"))
T("ConstraintActivitiesOverlapCompletelyOrDoNotOverlap", *acts([9, 12]))
T("ConstraintActivitiesMaxHourlySpan", *acts([1, 4, 5]), ("MaxHourlySpan", 4))
T("ConstraintMaxDaysBetweenEachPairOfConsecutiveActivities", *acts([1, 2, 3]), ("MaxDays", 2), ("Circular", "false"))
T("ConstraintTwoSetsOfActivitiesOrdered",
  ("First_Activities_Ids_Set", "<Number_of_Activities>2</Number_of_Activities><Activity_Id>1</Activity_Id><Activity_Id>2</Activity_Id>"),
  ("Second_Activities_Ids_Set", "<Number_of_Activities>2</Number_of_Activities><Activity_Id>6</Activity_Id><Activity_Id>7</Activity_Id>"))
T("ConstraintActivityBeginsStudentsDay", ("Activity_Id", 4))
T("ConstraintActivityBeginsTeachersDay", ("Activity_Id", 1))
T("ConstraintActivityEndsTeachersDay", ("Activity_Id", 2))
T("ConstraintActivitiesBeginStudentsDay", ("Teacher", ""), ("Students", "G1"), ("Subject", "English"), ("Activity_Tag", ""))
T("ConstraintActivitiesBeginTeachersDay", ("Teacher", "T2"), ("Students", ""), ("Subject", ""), ("Activity_Tag", ""))
T("ConstraintTeachersMaxHoursPerTerm", ("Max_Hours_Per_Term", 20))
T("ConstraintTeacherPairOfMutuallyExclusiveTimeSlots", ("Teacher", "T1"), *two_slots(A, B))
T("ConstraintStudentsSetPairOfMutuallyExclusiveTimeSlots", ("Students", "G1"), *two_slots(A, B))
T("ConstraintActivitiesPairOfMutuallyExclusiveTimeSlots", *acts([1, 2]), *two_slots(A, B))
T("ConstraintTeacherOccupiesMaxSetsOfTimeSlotsFromSelection", ("Teacher", "T1"), ("Maximum_Number_of_Occupied_Sets", 1),
  *sets_of([[("Mon", "P1"), ("Mon", "P2")], [("Tue", "P1"), ("Tue", "P2")]]))
T("ConstraintStudentsSetOccupiesMaxSetsOfTimeSlotsFromSelection", ("Students", "G1"), ("Maximum_Number_of_Occupied_Sets", 1),
  *sets_of([[("Mon", "P1"), ("Mon", "P2")], [("Tue", "P1"), ("Tue", "P2")]]))
T("ConstraintStudentsSetMaxActivityTagsPerDayFromSet", ("Students", "G1"), ("Number_of_Activity_Tags", 2),
  ("Activity_Tag", "Core"), ("Activity_Tag", "Practical"), ("Maximum_Allowed_Activity_Tags", 1))
T("ConstraintTeacherMaxActivityTagsPerDayFromSet", ("Teacher", "T3"), ("Number_of_Activity_Tags", 2),
  ("Activity_Tag", "Core"), ("Activity_Tag", "Practical"), ("Maximum_Allowed_Activity_Tags", 1))
T("ConstraintStudentsSetMaxSingleGapsInSelectedTimeSlots", ("Students", "G1"), ("Max_Single_Gaps", 0), *selslots([(d, h) for d in DAYS for h in HOURS[:6]]))
T("ConstraintStudentsSetMinGapsBetweenActivityTag", ("Students", "G1"), ("Activity_Tag", "Core"), ("MinGaps", 1))
T("ConstraintTeacherMinGapsBetweenActivityTag", ("Teacher", "T3"), ("Activity_Tag", "Practical"), ("MinGaps", 1))
T("ConstraintStudentsSetMinGapsBetweenOrderedPairOfActivityTags", ("Students", "G1"), ("First_Activity_Tag", "Core"), ("Second_Activity_Tag", "Practical"), ("MinGaps", 1))
T("ConstraintActivitiesMaxTotalNumberOfStudentsInSelectedTimeSlots", *acts([1, 6]), *selslots([("Mon", "P1"), ("Mon", "P2")]), ("Max_Total_Number_of_Students", 20))
S("ConstraintTeacherMaxActivitiesInRoom", ("Teacher", "T1"), ("Room", "R1"), ("Max_Activities_In_Room", 2), ("Keep_Same_Room_In_A_Building", "false"))
S("ConstraintStudentsSetMaxRoomChangesPerDay", ("Students", "G1"), ("Max_Room_Changes_Per_Day", 1))
S("ConstraintStudentsSetMaxBuildingChangesPerWeek", ("Students", "G1"), ("Max_Building_Changes_Per_Week", 2))
S("ConstraintTeacherMinGapsBetweenRoomChanges", ("Teacher", "T1"), ("Min_Gaps_Between_Room_Changes", 1))
S("ConstraintRoomPairOfMutuallyExclusiveTimeSlots", ("Room", "R1"), *two_slots(A, B))


CUR[0] = "Mornings_Afternoons"
T("ConstraintTeacherMaxThreeConsecutiveDays", ("Teacher", "T1"), ("Allow_Afternoon_Morning_Afternoon_Morning_Exception", "false"))
T("ConstraintMaxHalfDaysBetweenActivities", *acts([1, 2, 3]), ("MaxDays", 4))
T("ConstraintMinHalfDaysBetweenActivities", ("Consecutive_If_Same_Day", "true"), *acts([1, 2, 3]), ("MinDays", 1))
T("ConstraintTeacherMaxZeroGapsPerAfternoon", ("Teacher", "T1"))
T("ConstraintTeacherMinMorningsPerWeek", ("Teacher", "T1"), ("Minimum_Mornings_Per_Week", 2))
T("ConstraintTeacherMinAfternoonsPerWeek", ("Teacher", "T1"), ("Minimum_Afternoons_Per_Week", 1))
T("ConstraintStudentsSetMinMorningsPerWeek", ("Students", "G1"), ("Min_Mornings_Per_Week", 2))
T("ConstraintStudentsSetMaxRealDaysPerWeek", ("Students", "G1"), ("Max_Days_Per_Week", 3))
T("ConstraintTeacherMinHoursPerMorning", ("Teacher", "T1"), ("Minimum_Hours_Per_Morning", 2), ("Allow_Empty_Mornings", "true"))
T("ConstraintTeacherMaxTwoConsecutiveMornings", ("Teacher", "T1"))
T("ConstraintTeacherMorningIntervalMaxDaysPerWeek", ("Teacher", "T1"), ("Interval_Start_Hour", "P1"), ("Interval_End_Hour", "P4"), ("Max_Days_Per_Week", 3))
T("ConstraintStudentsSetMinHoursPerMorning", ("Minimum_Hours_Per_Morning", 2), ("Students", "G1"), ("Allow_Empty_Mornings", "true"))
T("ConstraintTeacherMaxHoursPerAllAfternoons", ("Teacher", "T1"), ("Maximum_Hours_Per_All_Afternoons", 3))
T("ConstraintStudentsSetMaxGapsPerRealDay", ("Max_Gaps", 1), ("Students", "G1"))
T("ConstraintTeacherMaxGapsPerWeekForRealDays", ("Teacher", "T1"), ("Max_Gaps", 2))
T("ConstraintTeachersMinRealDaysPerWeek", ("Minimum_Days_Per_Week", 2))
T("ConstraintTeacherMorningsEarlyMaxBeginningsAtSecondHour", ("Max_Beginnings_At_Second_Hour", 1), ("Teacher", "T1"))
T("ConstraintStudentsSetMaxSpanPerRealDay", ("Max_Span", 6), ("Students", "G1"))
T("ConstraintStudentsSetMinRestingHoursBetweenMorningAndAfternoon", ("Minimum_Resting_Hours", 1), ("Students", "G1"))
T("ConstraintTeacherMaxSpanPerRealDay", ("Teacher", "T1"), ("Max_Span", 6), ("Allow_One_Day_Exception_of_Plus_One", "false"))
T("ConstraintTeacherMinRestingHoursBetweenMorningAndAfternoon", ("Teacher", "T1"), ("Minimum_Resting_Hours", 1))
CUR[0] = "Terms"
T("ConstraintTeachersMaxHoursPerTerm", ("Max_Hours_Per_Term", 20))
T("ConstraintActivitiesMinInATerm", *acts([1, 2, 3]), ("Min_Number_of_Activities_in_A_Term", 1), ("Allow_Empty_Terms", "true"))
T("ConstraintMaxTermsBetweenActivities", *acts([1, 2, 3]), ("MaxTerms", 1))


# FET refuses a min-hours-per-morning constraint unless min hours daily also covers the same teacher or students.
CASES["ConstraintTeacherMinHoursPerMorning"] = (
    c("ConstraintTeacherMinHoursDaily", ("Teacher", "T1"), ("Minimum_Hours_Daily", 1), ("Allow_Empty_Days", "true"))
    + CASES["ConstraintTeacherMinHoursPerMorning"][0], "")
CASES["ConstraintStudentsSetMinHoursPerMorning"] = (
    c("ConstraintStudentsSetMinHoursDaily", ("Students", "G1"), ("Minimum_Hours_Daily", 1), ("Allow_Empty_Days", "true"))
    + CASES["ConstraintStudentsSetMinHoursPerMorning"][0], "")


# A case the original rejects while precomputing (T1 is never available but has activities). It is recorded as outcome "rejected".
CASES["impossible_teacher_never_available"] = (
    c("ConstraintTeacherNotAvailableTimes", ("Teacher", "T1"), ("Number_of_Not_Available_Times", len(DAYS) * len(HOURS)),
      *[("Not_Available_Time", "<Day>%s</Day><Hour>%s</Hour>" % (d, h)) for d in DAYS for h in HOURS]), "")
MODES["impossible_teacher_never_available"] = "Official"


def main():
    for name, (t, s) in sorted(CASES.items()):
        with open(os.path.join(HERE, name + ".fet"), "w", encoding="utf-8") as fh:
            fh.write(base(t, s, MODES[name]))
    print("wrote %d files" % len(CASES))


if __name__ == "__main__":
    main()

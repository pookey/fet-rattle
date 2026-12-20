#!/usr/bin/env python3
"""Writes made-up schools of several sizes that use only the trial's constraints:  make_inputs.py FOLDER

Every class has a full week but for a few free hours, and lessons of one subject are on different days if possible.
Teachers have times when they aren't available and at most a few gaps in a week."""
import pathlib, random, sys

# name, classes, hours in a day, free hours of a class in a week, lessons of a teacher, gaps in a week, share of hours that a teacher is off
SIZES = [
    ("tiny", 4, 6, 4, 18, 3, 0.05),
    ("small", 12, 6, 2, 20, 3, 0.06),
    ("medium", 30, 7, 3, 22, 3, 0.06),
    ("large", 60, 7, 3, 22, 4, 0.05),
    ("huge", 120, 7, 4, 21, 5, 0.04),
    ("nogaps", 30, 7, 3, 22, None, 0.06),
    ("hard-1", 24, 7, 1, 25, 1, 0.08),
    ("hard-2", 30, 7, 1, 24, 2, 0.07),
    ("hard-3", 40, 7, 1, 24, 2, 0.06),
    ("hard-4", 40, 6, 0, 22, 2, 0.05),
    ("hard-5", 60, 7, 1, 23, 2, 0.06),
    ("hard-6", 60, 7, 0, 24, None, 0.06),
]
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"]


def tags(name, *fields):
    inner = "".join("<%s>%s</%s>" % (t, v, t) for t, v in fields)
    return "<%s>%s<Active>true</Active><Comments></Comments></%s>" % (name, inner, name)


def school(name, classes, hours, free, load, gaps, off):
    rnd = random.Random("trial " + name)
    hour_names = ["P%d" % (h + 1) for h in range(hours)]
    week = len(DAYS) * hours
    lessons = []  # class, subject, durations
    for c in range(classes):
        left, subject = week - free, 0
        while left > 0:
            durations = rnd.choice([[1] * 5, [1] * 4, [1] * 4, [2, 1, 1], [1] * 3, [2, 1], [2, 2], [1] * 2, [1]])
            while sum(durations) > left:
                durations = durations[:-1] if sum(durations[:-1]) > 0 else [1]
            lessons.append((c, subject, durations))
            left -= sum(durations)
            subject += 1
    subjects = max(s for _, s, _ in lessons) + 1
    teachers, taken, of = [], [], {}
    order = sorted(range(len(lessons)), key=lambda i: (lessons[i][1], rnd.random()))
    for i in order:
        need = sum(lessons[i][2])
        fit = [t for t in range(len(teachers)) if taken[t] + need <= load and abs(teachers[t] - lessons[i][1]) <= 1]
        if not fit:
            teachers.append(lessons[i][1])
            taken.append(0)
            fit = [len(teachers) - 1]
        t = fit[0]
        taken[t] += need
        of[i] = t
    out = ['<?xml version="1.0" encoding="UTF-8"?>', '<fet version="7.14.0">', "<Mode>Official</Mode>",
           "<Institution_Name>Example</Institution_Name>", "<Comments></Comments>"]
    out.append("<Days_List><Number_of_Days>%d</Number_of_Days>%s</Days_List>" % (len(DAYS), "".join("<Day><Name>%s</Name></Day>" % d for d in DAYS)))
    out.append("<Hours_List><Number_of_Hours>%d</Number_of_Hours>%s</Hours_List>" % (hours, "".join("<Hour><Name>%s</Name></Hour>" % h for h in hour_names)))
    out.append("<Subjects_List>%s</Subjects_List>" % "".join("<Subject><Name>S%d</Name></Subject>" % s for s in range(subjects)))
    out.append("<Activity_Tags_List></Activity_Tags_List>")
    out.append("<Teachers_List>%s</Teachers_List>" % "".join("<Teacher><Name>T%d</Name></Teacher>" % t for t in range(len(teachers))))
    out.append("<Students_List>%s</Students_List>" % "".join("<Year><Name>C%d</Name><Number_of_Students>25</Number_of_Students></Year>" % c for c in range(classes)))
    activities, time = [], [tags("ConstraintBasicCompulsoryTime", ("Weight_Percentage", 100))]
    number = 0
    for i, (c, s, durations) in enumerate(lessons):
        first = number + 1
        for d in durations:
            number += 1
            activities.append("<Activity><Teacher>T%d</Teacher><Subject>S%d</Subject><Students>C%d</Students><Duration>%d</Duration>"
                              "<Total_Duration>%d</Total_Duration><Id>%d</Id><Activity_Group_Id>%d</Activity_Group_Id><Active>true</Active>"
                              "<Comments></Comments></Activity>" % (of[i], s, c, d, sum(durations), number, first if len(durations) > 1 else 0))
        if len(durations) > 1:
            ids = [("Activity_Id", k) for k in range(first, number + 1)]
            time.append(tags("ConstraintMinDaysBetweenActivities", ("Weight_Percentage", rnd.choice([95, 95, 100])),
                             ("Consecutive_If_Same_Day", rnd.choice(["true", "false"])), ("Number_of_Activities", len(ids)), *ids,
                             ("MinDays", 2 if len(durations) == 2 and rnd.random() < 0.5 else 1)))
    out.append("<Activities_List>%s</Activities_List>" % "\n".join(activities))
    out.append("<Buildings_List></Buildings_List><Rooms_List></Rooms_List>")
    for t in range(len(teachers)):
        times = [(d, h) for d in DAYS for h in hour_names if rnd.random() < off]
        if times:
            time.append(tags("ConstraintTeacherNotAvailableTimes", ("Weight_Percentage", 100), ("Teacher", "T%d" % t),
                             ("Number_of_Not_Available_Times", len(times)),
                             *[("Not_Available_Time", "<Day>%s</Day><Hour>%s</Hour>" % x) for x in times]))
        if gaps is not None:
            time.append(tags("ConstraintTeacherMaxGapsPerWeek", ("Weight_Percentage", 100), ("Teacher_Name", "T%d" % t), ("Max_Gaps", gaps)))
    out.append("<Time_Constraints_List>%s</Time_Constraints_List>" % "\n".join(time))
    out.append("<Space_Constraints_List>%s</Space_Constraints_List>" % tags("ConstraintBasicCompulsorySpace", ("Weight_Percentage", 100)))
    out.append("</fet>")
    return "\n".join(out) + "\n", number, len(teachers)


folder = pathlib.Path(sys.argv[1])
folder.mkdir(parents=True, exist_ok=True)
for size in SIZES:
    text, activities, teachers = school(*size)
    (folder / (size[0] + ".fet")).write_text(text, encoding="utf-8")
    print("%s: %d activities, %d teachers, %d classes" % (size[0], activities, teachers, size[1]))

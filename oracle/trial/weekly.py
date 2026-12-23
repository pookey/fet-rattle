#!/usr/bin/env python3
"""Adds limits on the days and hours of a week to a made-up school:  weekly.py IN.fet OUT.fet SEED [KIND..]

KIND is `days` or `hours` (in an interval of the day), `span`, `rest`, `gaps` (students' max gaps per day), `min` (teachers' min days per week) or
`two` (no two consecutive days). Without it, all are added. `early` and `late` say how often students' days can begin late: never or twice.
`free` takes the limits on gaps, hours and days away, and `breaks` adds breaks. Some of these schools have no timetable, which tests the search
as well.
"""
import sys
from school import School

s = School(sys.argv[1], sys.argv[3])
rnd = s.rnd
hours = len(s.hours)


def people(teachers, students, inner, each=0.35, some=(True, True)):
    """The same kind for all teachers or some of them, and for all students or some classes."""
    for kinds, tag, names, on in ((teachers, 'Teacher', s.teachers, some[0]), (students, 'Students', s.classes, some[1])):
        if kinds and on:
            if rnd.random() < 0.4:
                s.add(kinds[0], '100', inner(kinds[0]))
            for name in names:
                if rnd.random() < each:
                    for _ in range(rnd.choice([1, 1, 1, 2])):
                        s.add(kinds[1], '100', '<%s>%s</%s>' % (tag, name, tag) + inner(kinds[1]))


def interval():
    start = rnd.randrange(0, hours)
    if rnd.random() < 0.5:
        start = rnd.choice([0, hours - rnd.choice([1, 2, 2, 3])])
    end = rnd.randrange(start + 1, hours + 1)
    if rnd.random() < 0.4:
        end = hours if start else rnd.choice([1, 2])
    return start, end


def edge(start, end):
    return '<Interval_Start_Hour>%s</Interval_Start_Hour><Interval_End_Hour>%s</Interval_End_Hour>' % (s.hours[start], '' if end == hours else s.hours[end])


def days():
    people(('TeachersIntervalMaxDaysPerWeek', 'TeacherIntervalMaxDaysPerWeek'), ('StudentsIntervalMaxDaysPerWeek', 'StudentsSetIntervalMaxDaysPerWeek'),
           lambda _: edge(*interval()) + '<Max_Days_Per_Week>%d</Max_Days_Per_Week>' % rnd.choice([1, 2, 3, 3, 4]))


def in_hours():
    def inner(_):
        start, end = interval()
        most = rnd.randrange(0 if rnd.random() < 0.1 else 1, max(2, end - start + 1))
        return edge(start, end) + '<Maximum_Hours_Daily>%d</Maximum_Hours_Daily>' % most
    people(('TeachersMaxHoursDailyInInterval', 'TeacherMaxHoursDailyInInterval'), ('StudentsMaxHoursDailyInInterval', 'StudentsSetMaxHoursDailyInInterval'), inner, 0.25)


def span():
    """Only as short as everyone's hours allow: FET refuses to start if they don't fit."""
    days = len(s.days)
    need = lambda key, name: -(-sum(int(a['Duration']) for a in s.acts if a[key] == name) // days)
    for kinds, tag, key, names in ((('TeachersMaxSpanPerDay', 'TeacherMaxSpanPerDay'), 'Teacher', 'Teacher', s.teachers),
                                   (('StudentsMaxSpanPerDay', 'StudentsSetMaxSpanPerDay'), 'Students', 'Students', s.classes)):
        extra = lambda: ('<Allow_One_Day_Exception_of_Plus_One>%s</Allow_One_Day_Exception_of_Plus_One>' % rnd.choice(['true', 'false'])
                         if key == 'Teacher' else '')
        least = {name: need(key, name) for name in names}
        if rnd.random() < 0.4:
            s.add(kinds[0], '100', '<Max_Span>%d</Max_Span>' % min(hours, max(3, max(least.values()) + rnd.choice([0, 1, 1]))) + extra())
        for name in names:
            if rnd.random() < 0.5:
                most = min(hours, max(2, least[name] + rnd.choice([0, 1, 1, 2])))
                s.add(kinds[1], '100', '<%s>%s</%s><Max_Span>%d</Max_Span>' % (tag, name, tag, most) + extra())


def rest():
    people(('TeachersMinRestingHours', 'TeacherMinRestingHours'), ('StudentsMinRestingHours', 'StudentsSetMinRestingHours'),
           lambda _: '<Minimum_Resting_Hours>%d</Minimum_Resting_Hours><Circular>%s</Circular>' % (rnd.choice([1, 2, 2, 3]), rnd.choice(['true', 'false'])), 0.25)


def gaps():
    people(None, ('StudentsMaxGapsPerDay', 'StudentsSetMaxGapsPerDay'), lambda _: '<Max_Gaps>%d</Max_Gaps>' % rnd.choice([0, 1, 1, 2]))


def least():
    people(('TeachersMinDaysPerWeek', 'TeacherMinDaysPerWeek'), None,
           lambda _: '<Minimum_Days_Per_Week>%d</Minimum_Days_Per_Week>' % rnd.choice([2, 2, 3, 4, len(s.days)]), 0.5)


def two():
    """For teachers whose hours fit in every second day."""
    fit = [t for t in s.teachers if sum(int(a['Duration']) for a in s.acts if a['Teacher'] == t) <= hours * ((len(s.days) + 1) // 2) - 2]
    for t in fit:
        if rnd.random() < 0.5:
            s.add('TeacherNoTwoConsecutiveDays', '100', '<Teacher>%s</Teacher>' % t)
    if len(fit) == len(s.teachers) and rnd.random() < 0.3:
        s.add('TeachersNoTwoConsecutiveDays', '100', '')


def early(most):
    s.free()
    s.add('StudentsEarlyMaxBeginningsAtSecondHour', '100', '<Max_Beginnings_At_Second_Hour>%d</Max_Beginnings_At_Second_Hour>' % most)


def breaks():
    if 'ConstraintBreakTimes' not in s.text:
        slots = [(d, h) for d in s.days for h in rnd.sample(s.hours[:-1], 1) if rnd.random() < 0.8]
        s.add('BreakTimes', '100', '<Number_of_Break_Times>%d</Number_of_Break_Times>' % len(slots)
              + ''.join('<Break_Time><Day>%s</Day><Hour>%s</Hour></Break_Time>' % x for x in slots))


KINDS = {'days': days, 'hours': in_hours, 'span': span, 'rest': rest, 'gaps': gaps, 'min': least, 'two': two}
MORE = {'free': s.free, 'early': lambda: early(0), 'late': lambda: early(2), 'breaks': breaks}
for kind in sys.argv[4:] or KINDS:
    (KINDS.get(kind) or MORE[kind])()
s.write(sys.argv[2])

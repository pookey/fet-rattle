#!/usr/bin/env python3
"""Writes a made-up school in the mode for mornings and afternoons:  halves.py OUT.fet SEED [KIND..]

KIND is `both` (teachers who can work both in the morning and in the afternoon on none or a few days), `apart` (min half days between activities),
`near` (max half days, max days and max days between consecutive activities), `least` (students' min hours daily), `teachers` (min and max hours
daily and min days per week of teachers), `gaps` (max gaps per week), `early` (early beginnings) or `days` (max days per week, which are half days).
Without it, some of them are added by chance. Some of these schools have no timetable, which tests the search as well.
"""
import random
import sys
from school import School

rnd = random.Random(' '.join(sys.argv[2:]))
KINDS = ['both', 'apart', 'near', 'least', 'teachers', 'gaps', 'early', 'days']
kinds = sys.argv[3:] or [k for k in KINDS if rnd.random() < 0.45]
real, hours = rnd.choice([3, 4, 5, 5, 6]), rnd.choice([3, 4, 4, 5, 6])
days = 2 * real
classes = rnd.choice([3, 4, 6, 8])
WHERE = ['Unrestricted', 'Exclusive', 'One day exception', 'Two days exception', 'Three days exception', 'Four days exception', 'Five days exception']


def tags(name, *fields):
    return '<%s>%s</%s>' % (name, ''.join('<%s>%s</%s>' % (t, v, t) for t, v in fields), name)


def number(tag, value):
    return '<%s>%d</%s>' % (tag, value, tag)


def named(tag, names, *more):
    return ''.join(tags(tag, ('Name', n), *more) for n in names)


full = rnd.choice([0.5, 0.6, 0.7, 0.8, 0.9])
lessons = []
for c in range(classes):
    left, subject = int(days * hours * full * rnd.uniform(0.85, 1.05)), 0
    while left > 0:
        parts = rnd.choice([[1] * 5, [1] * 4, [1] * 3, [2, 1, 1], [2, 1], [2, 2], [1, 1], [1], [3], [2, 2, 2]])
        while sum(parts) > left:
            parts = parts[:-1] if len(parts) > 1 else [1]
        lessons.append((c, subject, parts))
        left -= sum(parts)
        subject += 1
most = [-1] * 200
if 'both' in kinds:
    most = [rnd.choice([-1, 0, 0, 1, 1, 2, 2, 3, 4, 5]) for _ in most]
load = [int(hours * (days if m < 0 else real + min(m, real)) * rnd.choice([0.6, 0.75, 0.85])) for m in most]
taken, of = [], {}
for i in sorted(range(len(lessons)), key=lambda i: (lessons[i][1], rnd.random())):
    need = sum(lessons[i][2])
    fit = [t for t in range(len(taken)) if taken[t] + need <= load[t]]
    if not fit or rnd.random() < 0.1:
        taken.append(0)
        fit = [len(taken) - 1]
    of[i] = rnd.choice(fit[-3:])
    taken[of[i]] += need
acts, time, n = [], [], 0
for i, (c, s, parts) in enumerate(lessons):
    first = n + 1
    for d in parts:
        n += 1
        acts.append(tags('Activity', ('Teacher', 'T%d' % of[i]), ('Subject', 'S%d' % s), ('Students', 'C%d' % c), ('Duration', d),
                         ('Total_Duration', sum(parts)), ('Id', n), ('Activity_Group_Id', first if len(parts) > 1 else 0), ('Active', 'true'),
                         ('Comments', '')))
    if len(parts) > 1 and len(parts) <= real and rnd.random() < 0.9:
        time.append(tags('ConstraintMinDaysBetweenActivities', ('Weight_Percentage', rnd.choice([50, 90, 95, 100])),
                         ('Consecutive_If_Same_Day', rnd.choice(['true', 'false'])), ('Number_of_Activities', len(parts)),
                         *[('Activity_Id', k) for k in range(first, n + 1)], ('MinDays', 1), ('Active', 'true'), ('Comments', '')))
for t in range(len(taken)):
    off = [(d, h) for d in range(days) for h in range(hours) if rnd.random() < 0.05]
    if off:
        time.append(tags('ConstraintTeacherNotAvailableTimes', ('Weight_Percentage', 100), ('Teacher', 'T%d' % t), (
            'Number_of_Not_Available_Times', len(off)), *[('Not_Available_Time', '<Day>D%d</Day><Hour>P%d</Hour>' % x) for x in off], ('Active', 'true'),
            ('Comments', '')))
teachers = ''.join(tags('Teacher', ('Name', 'T%d' % t), ('Mornings_Afternoons_Behavior', WHERE[most[t] + 1]), ('Comments', '')) for t in range(len(taken)))
open(sys.argv[1], 'w', encoding='utf-8').write('\n'.join([
    '<?xml version="1.0" encoding="UTF-8"?>', '<fet version="7.14.1">', '<Mode>Mornings_Afternoons</Mode>',
    '<Institution_Name>Example</Institution_Name>', '<Comments></Comments>',
    '<Days_List>%s%s</Days_List>' % (number('Number_of_Days', days), named('Day', ['D%d' % d for d in range(days)])),
    '<Hours_List>%s%s</Hours_List>' % (number('Number_of_Hours', hours), named('Hour', ['P%d' % h for h in range(hours)])),
    '<Subjects_List>%s</Subjects_List>' % named('Subject', ['S%d' % s for s in range(1 + max(s for _, s, _ in lessons))]),
    '<Activity_Tags_List></Activity_Tags_List>', '<Teachers_List>%s</Teachers_List>' % teachers,
    '<Students_List>%s</Students_List>' % named('Year', ['C%d' % c for c in range(classes)], ('Number_of_Students', 25)),
    '<Activities_List>%s</Activities_List>' % '\n'.join(acts), '<Buildings_List></Buildings_List><Rooms_List></Rooms_List>',
    '<Time_Constraints_List>%s%s</Time_Constraints_List>' % (tags('ConstraintBasicCompulsoryTime', ('Weight_Percentage', 100), ('Active', 'true'), (
        'Comments', '')), '\n'.join(time)),
    '<Space_Constraints_List>%s</Space_Constraints_List>' % tags('ConstraintBasicCompulsorySpace', ('Weight_Percentage', 100), ('Active', 'true'), (
        'Comments', '')), '</fet>']) + '\n')

s = School(sys.argv[1], ' '.join(sys.argv[2:]))
rnd = s.rnd
HOURS = {key: {who: sum(int(a['Duration']) for a in s.acts if a[key] == who) for who in names}
         for key, names in (('Teacher', s.teachers), ('Students', s.classes))}


def ids(some):
    return number('Number_of_Activities', len(some)) + ''.join('<Activity_Id>%s</Activity_Id>' % a['Id'] for a in some)


def mixed(top):
    some = s.some(rnd.randint(2, top))
    rnd.shuffle(some)
    return some


def flag(tag, chance=0.5):
    return '<%s>%s</%s>' % (tag, 'true' if rnd.random() < chance else 'false', tag)


def apart():
    for _ in range(rnd.randint(3, 14)):
        some = mixed(4)
        s.add('MinHalfDaysBetweenActivities', s.weight(), flag('Consecutive_If_Same_Day') + ids(some) + number(
            'MinDays', rnd.choice([1, 1, 2, 3])))


def near():
    for _ in range(rnd.randint(2, 8)):
        s.add('MaxHalfDaysBetweenActivities', s.weight(), ids(mixed(4)) + number('MaxDays', rnd.choice([0, 1, 1, 2, 3, 5])))
    for _ in range(rnd.randint(1, 6)):
        s.add('MaxDaysBetweenActivities', s.weight(), ids(mixed(4)) + number('MaxDays', rnd.choice([0, 1, 1, 2])))
    for _ in range(rnd.randint(1, 4)):
        s.add('MaxDaysBetweenEachPairOfConsecutiveActivities', s.weight(), ids(mixed(5)) + number('MaxDays', rnd.choice([1, 1, 2, 3])) + flag('Circular'))


def least():
    """No class can have too few hours for it: FET refuses to start then."""
    for who in s.classes:
        if rnd.random() < 0.8:
            top = HOURS['Students'][who] // real
            empty = rnd.random() < 0.5
            low = rnd.randint(1, min(hours, 4) if empty else max(1, min(hours, top)))
            s.add('StudentsSetMinHoursDaily', '100', number('Minimum_Hours_Daily', low) + '<Students>%s</Students>' % who + (
                '<Allow_Empty_Days>%s</Allow_Empty_Days>' % ('true' if empty else 'false')))


def of_teachers():
    for who in s.teachers:
        name = '<Teacher>%s</Teacher>' % who
        if rnd.random() < 0.4:
            s.add('TeacherMinHoursDaily', '100', name + number('Minimum_Hours_Daily', rnd.choice([1, 2, 2, 3])) + '<Allow_Empty_Days>true</Allow_Empty_Days>')
        if rnd.random() < 0.3:
            s.add('TeacherMinDaysPerWeek', '100', name + number('Minimum_Days_Per_Week', rnd.choice([2, 3, 4])))
        if rnd.random() < 0.4:
            s.add('TeacherMaxHoursDaily', rnd.choice(['100', '100', '90']), name + number('Maximum_Hours_Daily', rnd.randint(max(1, min(3, hours - 1)), hours)))


def gaps():
    for kind, tag, names, top in (('TeacherMaxGapsPerWeek', 'Teacher', s.teachers, 6), ('StudentsSetMaxGapsPerWeek', 'Students', s.classes, 3)):
        for who in names:
            if rnd.random() < 0.6:
                s.add(kind, '100', '<%s>%s</%s>' % (tag, who, tag) + number('Max_Gaps', rnd.randint(0, top)))


def early():
    for who in s.classes:
        if rnd.random() < 0.7:
            s.add('StudentsSetEarlyMaxBeginningsAtSecondHour', '100', number('Max_Beginnings_At_Second_Hour', rnd.choice([0, 1, 2, 4])) + (
                '<Students>%s</Students>' % who))


def in_days():
    for kind, tag, key in (('TeacherMaxDaysPerWeek', 'Teacher_Name', 'Teacher'), ('StudentsSetMaxDaysPerWeek', 'Students', 'Students')):
        for who, need in HOURS[key].items():
            low = -(-need // hours)
            if rnd.random() < 0.5 and low <= days:
                s.add(kind, '100', '<%s>%s</%s>' % (tag, who, tag) + number('Max_Days_Per_Week', rnd.randint(min(days, low + 1), days)))


DO = {'both': lambda: None, 'apart': apart, 'near': near, 'least': least, 'teachers': of_teachers, 'gaps': gaps, 'early': early, 'days': in_days}
for kind in kinds:
    DO[kind]()
s.write(sys.argv[1])

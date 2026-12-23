#!/usr/bin/env python3
"""Writes a made-up school in the mode for block planning or for terms:  modes.py OUT.fet SEED blocks|terms [KIND..]

For block planning, KIND is `total` (max total activities from a set in some slots), `gaps` (max gaps between activities), `sections` (two sets of
activities with the same sections) or `rooms`; for terms, `between` (max terms between activities), `most`, `least` (max and min activities in a
term), `occupy` (max terms with an activity) or `hours` (max hours per term of teachers). Without it, all are added. With `tight`, classes have no
free hours. Some of these schools have no timetable, which tests the search as well.
"""
import sys
from school import School
import random

rnd = random.Random(' '.join(sys.argv[2:]))
terms = sys.argv[3] == 'terms'
kinds = [k for k in sys.argv[4:] if k != 'tight'] or (['between', 'most', 'least', 'occupy', 'hours'] if terms else ['total', 'gaps', 'sections', 'rooms'])
tight = 'tight' in sys.argv


def tags(name, *fields):
    return '<%s>%s</%s>' % (name, ''.join('<%s>%s</%s>' % (t, v, t) for t, v in fields), name)


def named(tag, names, *more):
    return ''.join(tags(tag, ('Name', n), *more) for n in names)


if terms:
    count, length, hours = rnd.choice([2, 3, 3, 4, 5]), rnd.choice([1, 2, 3, 4]), rnd.choice([4, 5, 6])
    days = count * length
    week = days * hours
else:
    days, hours = rnd.choice([2, 3, 4, 5]), rnd.choice([10, 14, 18, 24])
    week = hours
classes = rnd.choice([4, 6, 8, 12])
lessons = []
for c in range(classes):
    left, subject = week - (0 if tight else rnd.randint(1, 1 + week // 8)), 0
    while left > 0:
        parts = rnd.choice([[1] * 5, [1] * 4, [1] * 3, [2, 1, 1], [2, 1], [2, 2], [1, 1], [1], [3], [2, 2, 2]])
        while sum(parts) > left:
            parts = parts[:-1] if len(parts) > 1 else [1]
        lessons.append((c, subject, parts))
        left -= sum(parts)
        subject += 1
load = int(days * hours * 0.8) if terms else int(hours * rnd.choice([0.8, 1.0, 1.6]))
teachers = []
order = sorted(range(len(lessons)), key=lambda i: (lessons[i][1], rnd.random()))
of = {}
for i in order:
    need = sum(lessons[i][2])
    fit = [t for t in range(len(teachers)) if teachers[t] + need <= load]
    if not fit or rnd.random() < 0.1:
        teachers.append(0)
        fit = [len(teachers) - 1]
    of[i] = rnd.choice(fit[-3:])
    teachers[of[i]] += need
out = ['<?xml version="1.0" encoding="UTF-8"?>', '<fet version="7.14.1">', '<Mode>%s</Mode>' % ('Terms' if terms else 'Block_Planning'),
       '<Institution_Name>Example</Institution_Name>', '<Comments></Comments>']
if terms:
    out.append('<Number_of_Terms>%d</Number_of_Terms><Number_of_Days_Per_Term>%d</Number_of_Days_Per_Term>' % (count, length))
out.append('<Days_List><Number_of_Days>%d</Number_of_Days>%s</Days_List>' % (days, named('Day', ['D%d' % d for d in range(days)])))
out.append('<Hours_List><Number_of_Hours>%d</Number_of_Hours>%s</Hours_List>' % (hours, named('Hour', ['P%d' % h for h in range(hours)])))
out.append('<Subjects_List>%s</Subjects_List>' % named('Subject', ['S%d' % s for s in range(1 + max(s for _, s, _ in lessons))]))
out.append('<Activity_Tags_List></Activity_Tags_List>')
out.append('<Teachers_List>%s</Teachers_List>' % named('Teacher', ['T%d' % t for t in range(len(teachers))]))
out.append('<Students_List>%s</Students_List>' % named('Year', ['C%d' % c for c in range(classes)], ('Number_of_Students', 25)))
acts, time, n = [], [], 0
for i, (c, s, parts) in enumerate(lessons):
    first = n + 1
    for d in parts:
        n += 1
        acts.append(tags('Activity', ('Teacher', 'T%d' % of[i]), ('Subject', 'S%d' % s), ('Students', 'C%d' % c), ('Duration', d),
                         ('Total_Duration', sum(parts)), ('Id', n), ('Activity_Group_Id', first if len(parts) > 1 else 0), ('Active', 'true'),
                         ('Comments', '')))
    if len(parts) > 1 and (terms or rnd.random() < 0.3) and len(parts) <= days:
        time.append(tags('ConstraintMinDaysBetweenActivities', ('Weight_Percentage', rnd.choice([90, 95, 100])), ('Consecutive_If_Same_Day', 'true'),
                         ('Number_of_Activities', len(parts)), *[('Activity_Id', k) for k in range(first, n + 1)], ('MinDays', 1), ('Active', 'true'),
                         ('Comments', '')))
for t in range(len(teachers)):
    off = [(d, h) for d in range(days) for h in range(hours) if rnd.random() < 0.06]
    if off:
        time.append(tags('ConstraintTeacherNotAvailableTimes', ('Weight_Percentage', 100), ('Teacher', 'T%d' % t), (
            'Number_of_Not_Available_Times', len(off)), *[('Not_Available_Time', '<Day>D%d</Day><Hour>P%d</Hour>' % x) for x in off], ('Active', 'true'),
            ('Comments', '')))
out.append('<Activities_List>%s</Activities_List>' % '\n'.join(acts))
rooms, space = [], []
if 'rooms' in kinds:
    rooms = ['R%d' % r for r in range(max(2, round(sum(sum(p) for _, _, p in lessons) / hours / rnd.choice([0.75, 0.9, 0.95]))))]
    for k in range(1, n + 1):
        if rnd.random() < 0.9:
            some = rnd.sample(rooms, rnd.randint(1, len(rooms)))
            space.append(tags('ConstraintActivityPreferredRooms', ('Weight_Percentage', 100), ('Activity_Id', k), ('Number_of_Preferred_Rooms', len(some)),
                              *[('Preferred_Room', r) for r in some], ('Active', 'true'), ('Comments', '')))
out.append('<Buildings_List></Buildings_List><Rooms_List>%s</Rooms_List>' % ''.join(
    tags('Room', ('Name', r), ('Building', ''), ('Capacity', 30), ('Virtual', 'false'), ('Comments', '')) for r in rooms))
out.append('<Time_Constraints_List>%s%s</Time_Constraints_List>' % (tags('ConstraintBasicCompulsoryTime', ('Weight_Percentage', 100), ('Active', 'true'), (
    'Comments', '')), '\n'.join(time)))
out.append('<Space_Constraints_List>%s%s</Space_Constraints_List>' % (tags('ConstraintBasicCompulsorySpace', ('Weight_Percentage', 100), (
    'Active', 'true'), ('Comments', '')), '\n'.join(space)))
out.append('</fet>')
open(sys.argv[1], 'w', encoding='utf-8').write('\n'.join(out) + '\n')

s = School(sys.argv[1], ' '.join(sys.argv[2:]))
rnd = s.rnd
ALL = [(d, h) for d in range(days) for h in range(hours)]


def number(tag, value):
    return '<%s>%d</%s>' % (tag, value, tag)


def ids(some):
    return number('Number_of_Activities', len(some)) + ''.join('<Activity_Id>%s</Activity_Id>' % a['Id'] for a in some)


def slots(some, tag):
    return number('Number_of_%ss' % tag, len(some)) + ''.join('<%s><Day>D%d</Day><Hour>P%d</Hour></%s>' % (tag, d, h, tag) for d, h in some)


def mixed(most):
    some = s.some(rnd.randint(2, most))
    rnd.shuffle(some)
    return some


def total():
    for _ in range(rnd.randint(2, 8)):
        some = mixed(14)
        hour = rnd.randrange(hours)
        block = rnd.choice([[(d, h) for d, h in ALL if h == hour], [(d, h) for d, h in ALL if hour <= h < hour + 4],
                            rnd.sample(ALL, rnd.randint(2, len(ALL) // 2))])
        s.add('MaxTotalActivitiesFromSetInSelectedTimeSlots', '100', ids(some) + slots(block, 'Selected_Time_Slot') + number(
            'Max_Total_Number_of_Activities', rnd.choice([0, 1, 1, 2, 2, 3, 5])))


def gaps():
    for _ in range(rnd.randint(2, 10)):
        s.add('MaxGapsBetweenActivities', s.weight(), ids(mixed(5)) + number('MaxGaps', rnd.choice([0, 1, 1, 2, 3, 5])))


def sections():
    """Each pair has two activities of a class, all of the same duration, which FET asks for."""
    for _ in range(rnd.randint(1, 3)):
        length = rnd.choice(['1', '1', '1', '2'])
        pairs = []
        for who in s.classes:
            some = [a for a in s.acts if a['Students'] == who and a['Duration'] == length]
            rnd.shuffle(some)
            pairs += list(zip(some[::2], some[1::2]))[:rnd.choice([1, 2, 4])]
        rnd.shuffle(pairs)
        pairs = pairs[:rnd.randint(2, 10)]
        if len(pairs) < 2:
            continue
        s.add('TwoSetsOfActivitiesSameSections', '100', '<First_Activities_Ids_Set>%s</First_Activities_Ids_Set><Second_Activities_Ids_Set>%s'
              '</Second_Activities_Ids_Set>' % (ids([a for a, _ in pairs]), ids([b for _, b in pairs])) + slots(
                  rnd.sample(ALL, rnd.choice([0, 0, 1, len(ALL) // 4])), 'Exception_Time_Slot'))


def between():
    for _ in range(rnd.randint(2, 12)):
        s.add('MaxTermsBetweenActivities', s.weight(), ids(mixed(6)) + number('MaxTerms', rnd.randint(0, max(0, count - 1))))


def most():
    for _ in range(rnd.randint(2, 8)):
        some = mixed(12)
        s.add('ActivitiesMaxInATerm', '100', ids(some) + number('Max_Number_of_Activities_in_A_Term', -(-len(some) // count) + rnd.choice([0, 0, 1, 2])))


def least():
    for _ in range(rnd.randint(1, 5)):
        some = mixed(14)
        empty = rnd.random() < 0.6
        top = len(some) if empty else len(some) // count
        if top > 0:
            s.add('ActivitiesMinInATerm', '100', ids(some) + number('Min_Number_of_Activities_in_A_Term', min(top, rnd.choice([1, 2, 2, 3, 4]))) + (
                '<Allow_Empty_Terms>%s</Allow_Empty_Terms>' % ('true' if empty else 'false')))


def occupy():
    for _ in range(rnd.randint(2, 10)):
        s.add('ActivitiesOccupyMaxTerms', '100', ids(mixed(8)) + number('Max_Number_of_Occupied_Terms', rnd.randint(1, count)))


def hours_of():
    of = {t: sum(int(a['Duration']) for a in s.acts if a['Teacher'] == t) for t in s.teachers}
    if rnd.random() < 0.4:
        s.add('TeachersMaxHoursPerTerm', '100', number('Max_Hours_Per_Term', -(-max(of.values()) // count) + rnd.choice([0, 1, 3])))
    for t in s.teachers:
        if rnd.random() < 0.6:
            s.add('TeacherMaxHoursPerTerm', '100', '<Teacher>%s</Teacher>' % t + number('Max_Hours_Per_Term', -(-of[t] // count) + rnd.choice([0, 1, 2])))


KINDS = {'total': total, 'gaps': gaps, 'sections': sections, 'between': between, 'most': most, 'least': least, 'occupy': occupy, 'hours': hours_of}
for kind in kinds:
    KINDS.get(kind, lambda: None)()
s.write(sys.argv[1])

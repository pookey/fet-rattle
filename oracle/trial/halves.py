#!/usr/bin/env python3
"""Writes a made-up school in the mode for mornings and afternoons:  halves.py OUT.fet SEED [KIND..]

KIND is `both` (teachers who can work both in the morning and in the afternoon on none or a few days), `apart` (min half days between activities),
`near` (max half days, max days and max days between consecutive activities), `least` (students' min hours daily), `teachers` (min and max hours
daily and min days per week of teachers), `gaps` (max gaps per week), `early` (early beginnings), `days` (max days per week, which are half days),
`part` (max mornings and max afternoons per week), `real` (max real days per week), `runs` (max three consecutive days, and max two consecutive
mornings or afternoons), `during` (max mornings and afternoons in an interval), `pairs` (some activities with two teachers), or for real days
`after` (max hours in all afternoons, and teachers' afternoons without gaps), `rest` (min resting hours between a morning and its afternoon),
`unbroken` (max hours continuously), `span` (max span), `long` (max hours daily) or `loose` (max gaps per morning and afternoon, per real day and
per week). Without it, some of the first eight are added by chance. Some of these schools have no timetable, which tests the search as well.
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
        more = [t for t in range(len(taken)) if t != of[i] and taken[t] + d <= load[t]] if 'pairs' in kinds and rnd.random() < 0.3 else []
        others = [('Teacher', 'T%d' % t) for t in more[:1]]
        for t in more[:1]:
            taken[t] += d
        acts.append(tags('Activity', ('Teacher', 'T%d' % of[i]), *others, ('Subject', 'S%d' % s), ('Students', 'C%d' % c), ('Duration', d),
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


def few(one, name, all_, body, low, top, weight='100'):
    """A limit for some of the teachers or classes, or for all of them, each between the least that they need and `top`."""
    names, key = (s.teachers, 'Teacher') if name == 'Teacher' else (s.classes, 'Students')
    if rnd.random() < 0.2:
        s.add(all_, weight, body(rnd.randint(min(top, max([low(HOURS[key][who]) for who in names])), top)))
    for who in names:
        least_ = low(HOURS[key][who])
        if rnd.random() < 0.55 and least_ <= top:
            s.add(one, weight, '<%s>%s</%s>' % (name, who, name) + body(rnd.randint(least_, top)))


def halves_needed(need):
    return -(-need // hours)


def part():
    for name, one, all_ in (('Teacher', 'Teacher', 'Teachers'), ('Students', 'StudentsSet', 'Students')):
        for what in ('Mornings', 'Afternoons'):
            few('%sMax%sPerWeek' % (one, what), name, '%sMax%sPerWeek' % (all_, what), lambda n: number('Max_%s_Per_Week' % what, n),
                lambda need: min(real, max(0, halves_needed(need) - real) + rnd.choice([0, 1, 1, 2])), real)


def whole():
    for name, one, all_ in (('Teacher', 'Teacher', 'Teachers'), ('Students', 'StudentsSet', 'Students')):
        few('%sMaxRealDaysPerWeek' % one, name, '%sMaxRealDaysPerWeek' % all_, lambda n: number('Max_Days_Per_Week', n),
            lambda need: min(real, max(1, -(-halves_needed(need) // 2) + rnd.choice([0, 1, 1]))), real)


def runs():
    exception = 'Allow_Afternoon_Morning_Afternoon_Morning_Exception'
    for name, one, names in (('Teacher', 'Teacher', s.teachers), ('Students', 'StudentsSet', s.classes)):
        if rnd.random() < 0.1:
            s.add(('Teachers' if name == 'Teacher' else 'Students') + 'MaxThreeConsecutiveDays', '100', flag(exception))
        for who in names:
            if rnd.random() < 0.5:
                s.add(one + 'MaxThreeConsecutiveDays', '100', '<%s>%s</%s>' % (name, who, name) + flag(exception, 0.7))
    for what in ('Mornings', 'Afternoons'):
        if rnd.random() < 0.15:
            s.add('TeachersMaxTwoConsecutive' + what, '100', '')
        for who in s.teachers:
            if rnd.random() < 0.5:
                s.add('TeacherMaxTwoConsecutive' + what, '100', '<Teacher>%s</Teacher>' % who)


def during():
    for name, one, all_ in (('Teacher', 'Teacher', 'Teachers'), ('Students', 'StudentsSet', 'Students')):
        for what in ('Morning', 'Afternoon'):
            for _ in range(rnd.choice([1, 1, 2])):
                start = rnd.randrange(hours)
                end = rnd.randint(start + 1, hours)
                body = '<Interval_Start_Hour>P%d</Interval_Start_Hour><Interval_End_Hour>%s</Interval_End_Hour>' % (start, 'P%d' % end if end < hours else '')
                few('%s%sIntervalMaxDaysPerWeek' % (one, what), name, '%s%sIntervalMaxDaysPerWeek' % (all_, what),
                    lambda n: body + number('Max_Days_Per_Week', n), lambda need: rnd.choice([1, 2, 2, 3, 3]) if real > 2 else 1, real)


PEOPLE = (('Teacher', 'Teacher', 'Teachers'), ('Students', 'StudentsSet', 'Students'))
EXCEPTION = 'Allow_One_Day_Exception_of_Plus_One'


def after():
    for name, one, all_ in PEOPLE:
        few('%sMaxHoursPerAllAfternoons' % one, name, '%sMaxHoursPerAllAfternoons' % all_, lambda n: number('Maximum_Hours_Per_All_Afternoons', n),
            lambda need: min(real * hours, max(0, need - real * hours) + rnd.choice([0, 1, 2, 4])), real * hours)
    if rnd.random() < 0.15:
        s.add('TeachersMaxZeroGapsPerAfternoon', '100', '')
    for who in s.teachers:
        if rnd.random() < 0.6:
            s.add('TeacherMaxZeroGapsPerAfternoon', '100', '<Teacher>%s</Teacher>' % who)
        if rnd.random() < 0.4:
            s.add('TeacherMaxGapsPerDay', '100', '<Teacher>%s</Teacher>' % who + number('Max_Gaps', rnd.choice([0, 1, 1, 2])))


def rest():
    for name, one, all_ in PEOPLE:
        few('%sMinRestingHoursBetweenMorningAndAfternoon' % one, name, '%sMinRestingHoursBetweenMorningAndAfternoon' % all_,
            lambda n: number('Minimum_Resting_Hours', n), lambda need: 1, rnd.choice([1, 2, hours]))


def unbroken():
    few('StudentsSetMaxHoursContinuouslyRealDays', 'Students', 'StudentsMaxHoursContinuouslyRealDays',
        lambda n: number('Maximum_Hours_Continuously', n), lambda need: rnd.randint(3, hours + 1), 2 * hours - 1, rnd.choice(['100', '100', '90', '60']))


def span():
    for name, one, all_ in PEOPLE:
        few('%sMaxSpanPerRealDay' % one, name, '%sMaxSpanPerRealDay' % all_,
            lambda n: number('Max_Span', n) + (flag(EXCEPTION) if name == 'Teacher' else ''),
            lambda need: min(2 * hours, max(3, -(-need // real) + rnd.choice([0, 1, 2, 3]))), 2 * hours)


def long():
    for name, one, all_ in PEOPLE:
        few('%sMaxHoursDailyRealDays' % one, name, '%sMaxHoursDailyRealDays' % all_, lambda n: number('Maximum_Hours_Daily', n),
            lambda need: min(2 * hours, max(3, -(-need // real) + rnd.choice([0, 0, 1, 2]))), 2 * hours - 1, rnd.choice(['100', '100', '95', '60']))


def loose():
    few('TeacherMaxGapsPerMorningAndAfternoon', 'Teacher', 'TeachersMaxGapsPerMorningAndAfternoon', lambda n: number('Max_Gaps', n), lambda need: 0, 2)
    for name, one, all_ in PEOPLE:
        few('%sMaxGapsPerRealDay' % one, name, '%sMaxGapsPerRealDay' % all_,
            lambda n: number('Max_Gaps', n) + (flag(EXCEPTION) if name == 'Teacher' else ''), lambda need: rnd.choice([0, 1, 2]), hours)
        few('%sMaxGapsPerWeekForRealDays' % one, name, '%sMaxGapsPerWeekForRealDays' % all_, lambda n: number('Max_Gaps', n),
            lambda need: rnd.choice([0, 2, 4]), 2 * hours)


def begin():
    """The mornings and the afternoons that can start late. Some have both limits, or the one for all days too."""
    for name, one, all_ in PEOPLE:
        for half in ('Mornings', 'Afternoons'):
            few('%s%sEarlyMaxBeginningsAtSecondHour' % (one, half), name, '%s%sEarlyMaxBeginningsAtSecondHour' % (all_, half),
                lambda n: number('Max_Beginnings_At_Second_Hour', n), lambda need: rnd.choice([0, 0, 1, 2]), real)


def can_be_empty(half, yes):
    return '<Allow_Empty_%ss>%s</Allow_Empty_%ss>' % (half, 'true' if yes else 'false', half)


def floor():
    """The least hours of a morning and of an afternoon, which FET only takes with those of a day, and not below 2. If a class can't have empty
    ones, it needs the hours for them."""
    for name, one, all_ in PEOPLE:
        for who in s.teachers if name == 'Teacher' else s.classes:
            if rnd.random() < 0.3:
                continue
            person = '<%s>%s</%s>' % (name, who, name)
            s.add(one + 'MinHoursDaily', '100', person + number('Minimum_Hours_Daily', rnd.choice([1, 1, 2])) + '<Allow_Empty_Days>true</Allow_Empty_Days>')
            for half in ('Morning', 'Afternoon'):
                empty = name == 'Teacher' or rnd.random() < 0.6
                top = min(hours, 3 if empty else HOURS[name][who] // days)
                if rnd.random() < 0.7 and top >= 2:
                    s.add('%sMinHoursPer%s' % (one, half), '100', person + number('Minimum_Hours_Per_' + half, rnd.randint(2, top)) + can_be_empty(half, empty))


def many():
    """The least mornings, afternoons and real days."""
    for name, one, all_ in PEOPLE:
        for half in ('Mornings', 'Afternoons'):
            tag = 'Minimum_%s_Per_Week' % half if name == 'Teacher' else 'Min_%s_Per_Week' % half
            names = s.teachers if name == 'Teacher' else s.classes
            for who in names:
                top = min(real, HOURS[name][who] // 2)
                if rnd.random() < 0.5 and top > 0:
                    s.add('%sMin%sPerWeek' % (one, half), '100', '<%s>%s</%s>' % (name, who, name) + number(tag, rnd.randint(1, top)))
            if rnd.random() < 0.1:
                s.add('%sMin%sPerWeek' % (all_, half), '100', number(tag, 1))
    for who in s.teachers:
        if rnd.random() < 0.5:
            s.add('TeacherMinRealDaysPerWeek', '100', '<Teacher>%s</Teacher>' % who + number('Minimum_Days_Per_Week', rnd.randint(1, min(
                real, max(1, HOURS['Teacher'][who] // 2)))))
    if rnd.random() < 0.1:
        s.add('TeachersMinRealDaysPerWeek', '100', number('Minimum_Days_Per_Week', 1))


def filled():
    """The least hours of a teacher's real day."""
    for who in s.teachers:
        if rnd.random() < 0.6:
            s.add('TeacherMinHoursDailyRealDays', '100', '<Teacher>%s</Teacher>' % who + number('Minimum_Hours_Daily', rnd.choice([2, 2, 3, 4])) + (
                '<Allow_Empty_Days>true</Allow_Empty_Days>'))
    if rnd.random() < 0.2:
        s.add('TeachersMinHoursDailyRealDays', '100', number('Minimum_Hours_Daily', 2) + '<Allow_Empty_Days>true</Allow_Empty_Days>')


DO = {'both': lambda: None, 'pairs': lambda: None, 'apart': apart, 'near': near, 'least': least, 'teachers': of_teachers, 'gaps': gaps, 'early': early, 'days': in_days,
      'part': part, 'real': whole, 'runs': runs, 'during': during, 'after': after,
      'rest': rest, 'unbroken': unbroken, 'span': span, 'long': long, 'loose': loose,
      'begin': begin, 'floor': floor, 'many': many, 'filled': filled}
for kind in kinds:
    DO[kind]()
s.write(sys.argv[1])

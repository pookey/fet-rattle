#!/usr/bin/env python3
"""Adds relations between activities to a made-up school:  relations.py IN.fet OUT.fet SEED [KIND..]

KIND is `apart` (max days between activities), `chain` (between each and the next), `span`, `whole` (overlap completely or not at all), `two`
and `three` grouped, `order`, `sets`, `onday`, `tags`, or an end of a day: `begin`, `teachers` or `either`. Without it, all are added.
`breaks` adds a break in the middle of days, unless the school has breaks. `free` takes the limits on gaps, hours and days away. Some of these schools have no timetable, which tests the search as well.
"""
import sys
from school import School

s = School(sys.argv[1], sys.argv[3])
rnd = s.rnd
n = len(s.acts)
hours = len(s.hours)


def ids(acts):
    return '<Number_of_Activities>%d</Number_of_Activities>' % len(acts) + ''.join('<Activity_Id>%s</Activity_Id>' % a['Id'] for a in acts)


def many(kind, count, inner, weight=None, same=None, size=(2, 2, 3, 4, 6)):
    for _ in range(count):
        acts = s.some(rnd.choice(size), same)
        if len(acts) >= 2:
            for _ in range(rnd.choice([1, 1, 1, 2])):
                s.add(kind, weight or s.weight(), ids(acts) + inner(acts))


def few(kind, count, size=2):
    names = ['First', 'Second', 'Third'][:size]
    for _ in range(count):
        acts = s.some(size)
        if len(acts) == size:
            for _ in range(rnd.choice([1, 1, 1, 2])):
                rnd.shuffle(acts)
                s.add(kind, s.weight(), ''.join('<%s_Activity_Id>%s</%s_Activity_Id>' % (x, a['Id'], x) for x, a in zip(names, acts)))


def apart():
    many('MaxDaysBetweenActivities', max(3, n // 12), lambda _: '<MaxDays>%d</MaxDays>' % rnd.choice([0, 1, 1, 2, 3]))


def chain():
    many('MaxDaysBetweenEachPairOfConsecutiveActivities', max(3, n // 15), lambda _: '<MaxDays>%d</MaxDays><Circular>%s</Circular>'
         % (rnd.choice([1, 1, 2, 2, 3]), rnd.choice(['true', 'false'])), size=(2, 3, 4, 5, 7))


def span():
    many('ActivitiesMaxHourlySpan', max(3, n // 12), lambda acts: '<MaxHourlySpan>%d</MaxHourlySpan>'
         % min(hours, max(int(a['Duration']) for a in acts) + rnd.choice([0, 0, 1, 2, 3])))


def whole():
    for _ in range(max(3, n // 12)):
        acts = [a for a in s.some(rnd.choice([3, 5, 8]), 'Duration') if a['Duration'] != '1']
        if len(acts) >= 2:
            s.add('ActivitiesOverlapCompletelyOrDoNotOverlap', '100', ids(acts))


def sets():
    for _ in range(max(1, n // 60)):
        acts = s.some(rnd.choice([3, 4, 6]))
        if len(acts) >= 2:
            cut = rnd.randrange(1, len(acts))
            s.add('TwoSetsOfActivitiesOrdered', s.weight(), ''.join('<%s_Activities_Ids_Set>%s</%s_Activities_Ids_Set>' % (x, ids(part), x)
                                                                    for x, part in (('First', acts[:cut]), ('Second', acts[cut:]))))


def tags():
    used = sorted({t for a in s.acts for t in a['Tags']})
    bad = {(t, u) for a in s.acts for t in a['Tags'] for u in a['Tags'] if t != u}
    for _ in range(3):
        some = rnd.sample(used, min(len(used), rnd.choice([2, 2, 3])))
        if len(some) >= 2 and not any((t, u) in bad for t in some for u in some):
            s.add('ActivityTagsNotOverlapping', rnd.choice(['100', '95', '60']), '<Number_of_Activity_Tags>%d</Number_of_Activity_Tags>' % len(some)
                  + ''.join('<Activity_Tag>%s</Activity_Tag>' % t for t in some))


def edge(one, all_of, count):
    """Mostly few activities, since each class can have only one or two at the ends of a day."""
    for a in rnd.sample(s.acts, max(2, count)):
        s.add(one, s.weight(), '<Activity_Id>%s</Activity_Id>' % a['Id'])
    a = rnd.choice(s.acts)
    use = rnd.choice([['Teacher', 'Students'], ['Students', 'Subject'], ['Teacher', 'Subject']])
    s.add(all_of, s.weight(), ''.join('<%s>%s</%s>' % (tag, a[tag] if tag in use else '', tag)
                                      for tag in ('Teacher', 'Students', 'Subject')) + '<Activity_Tag></Activity_Tag>')


def teachers():
    edge('ActivityBeginsTeachersDay', 'ActivitiesBeginTeachersDay', n // 25)
    edge('ActivityEndsTeachersDay', 'ActivitiesEndTeachersDay', n // 25)


def either():
    edge('ActivityBeginsOrEndsStudentsDay', 'ActivitiesBeginOrEndStudentsDay', n // 12)
    edge('ActivityBeginsOrEndsTeachersDay', 'ActivitiesBeginOrEndTeachersDay', n // 10)


def breaks():
    slots = [(d, h) for d in s.days for h in rnd.sample(s.hours[1:-1], 1) if rnd.random() < 0.8]
    if slots and 'ConstraintBreakTimes' not in s.text:
        s.add('BreakTimes', '100', '<Number_of_Break_Times>%d</Number_of_Break_Times>' % len(slots)
              + ''.join('<Break_Time><Day>%s</Day><Hour>%s</Hour></Break_Time>' % x for x in slots))


KINDS = {
    'apart': apart, 'chain': chain, 'span': span, 'whole': whole, 'sets': sets, 'tags': tags, 'teachers': teachers, 'either': either, 'free': s.free, 'breaks': breaks,
    'two': lambda: few('TwoActivitiesGrouped', max(3, n // 12)), 'three': lambda: few('ThreeActivitiesGrouped', max(2, n // 25), 3),
    'order': lambda: few('TwoActivitiesOrdered', max(3, n // 12)), 'onday': lambda: few('TwoActivitiesOrderedIfSameDay', max(4, n // 8)),
    'begin': lambda: edge('ActivityBeginsStudentsDay', 'ActivitiesBeginStudentsDay', n // 25),
}
for kind in sys.argv[4:] or KINDS:
    KINDS[kind]()
s.write(sys.argv[2])

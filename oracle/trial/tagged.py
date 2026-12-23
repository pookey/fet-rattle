#!/usr/bin/env python3
"""Adds limits on activities with an activity tag to a made-up school:  tagged.py IN.fet OUT.fet SEED [KIND..]

KIND is `daily` or `run` (max hours daily and continuously), `min` (min hours daily and min days with the tag), `ordered` (min gaps between an
ordered pair of tags), `same` (min gaps between activities with a tag), `sets` (max tags per day from a set) or `changes` (max tag changes per
day and per week). Without it, all are added. For schools in the mode for mornings and afternoons there are also `real_daily`, `real_ordered`,
`real_same` and `real_sets`, for real days, and `noon_ordered` and `noon_same`, for the gaps between a morning and its afternoon. Most of the activities get one of six new tags, or two. `free` takes the limits on gaps, hours and
days away. Some of these schools have no timetable, which tests the search as well.
"""
import re
import sys
from school import School

s = School(sys.argv[1], sys.argv[3])
rnd = s.rnd
hours, days = len(s.hours), len(s.days)
ONE = ['Red', 'Green', 'Blue', 'Dawn', 'Dusk']
TAGS = ONE + ['Loud']


def tag_all():
    """Gives the activities tags. Those with two have Loud as the second one, so the others can be in one set."""
    chance = rnd.choice([0.4, 0.6, 0.9])
    ones = ONE[:rnd.choice([2, 3, 3, 5])]
    of = {}
    for a in s.acts:
        if a['Activity_Group_Id'] != '0' and rnd.random() < 0.7 and a['Activity_Group_Id'] in of:
            a['New'] = of[a['Activity_Group_Id']]
        else:
            a['New'] = [rnd.choice(ones)] if rnd.random() < chance else []
            if rnd.random() < 0.25:
                a['New'] = a['New'] + ['Loud']
        of[a['Activity_Group_Id']] = a['New']
    new = {a['Id']: ''.join('<Activity_Tag>%s</Activity_Tag>' % t for t in a['New']) for a in s.acts}

    def put(m):
        i = re.search(r'<Id>(.*?)</Id>', m.group(0)).group(1)
        return m.group(0).replace('</Subject>', '</Subject>' + new.get(i, ''), 1)
    s.text = re.sub(r'<Activity>.*?</Activity>', put, s.text, flags=re.S)
    names = ''.join('<Activity_Tag><Name>%s</Name><Printable>true</Printable><Comments></Comments></Activity_Tag>' % t for t in TAGS)
    if '</Activity_Tags_List>' in s.text:
        s.text = s.text.replace('</Activity_Tags_List>', names + '</Activity_Tags_List>', 1)
    else:
        s.text = re.sub(r'<Activity_Tags_List\s*/>', '<Activity_Tags_List>' + names + '</Activity_Tags_List>', s.text, count=1)


def total(kind, name, tag):
    """The hours of a teacher or class with the tag."""
    return sum(int(a['Duration']) for a in s.acts if a[kind] == name and tag in a['New'])


def people(kind, inner, each=0.35, weights=False, field=lambda who, rest: who + rest):
    """The same kind for all teachers or some, and for all students or some classes. `inner` gets the names that it is about."""
    for pattern, tag, names in (('Teacher%s' + kind, 'Teacher', s.teachers), ('Students%s' + kind, 'Students', s.classes)):
        if rnd.random() < 0.35:
            one = inner(tag, names)
            if one:
                s.add(pattern % ('s' if tag == 'Teacher' else ''), s.weight() if weights else '100', one)
        for name in names:
            if rnd.random() < each:
                one = inner(tag, [name])
                if one:
                    s.add(pattern % ('' if tag == 'Teacher' else 'Set'), s.weight() if weights else '100', field('<%s>%s</%s>' % (tag, name, tag), one))


def tag(t, field='Activity_Tag'):
    return '<%s>%s</%s>' % (field, t, field)


def turned(who, rest):
    """In the max hours of a students set, the number comes before the set and the tag."""
    m = re.match(r'(<Activity_Tag>.*?</Activity_Tag>)(.*)', rest)
    return m.group(2) + who + m.group(1) if who.startswith('<Students>') else who + rest


def most(kind, field, choices, top=hours, of=days):
    def inner(who, names):
        t = rnd.choice(TAGS[:3] + ['Loud'])
        need = max(total(who, name, t) for name in names)
        number = rnd.choice(choices)
        if field == 'Maximum_Hours_Daily' and number * of < need:
            number = -(-need // of) + rnd.choice([0, 1])
        return tag(t) + '<%s>%d</%s>' % (field, min(top, max(1, number)), field)
    people(kind, inner, 0.5, True, turned)


def least():
    def inner(who, names):
        for t in rnd.sample(TAGS, len(TAGS)):
            all_hours = [total(who, name, t) for name in names]
            fewest = min(h for h in all_hours + [99] if h > 0)
            if fewest < 99:
                hours_a_day = min(rnd.choice([1, 2, 2, 3]), fewest)
                return tag(t) + '<Minimum_Hours_Daily>%d</Minimum_Hours_Daily><Minimum_Days_With_Tag>%d</Minimum_Days_With_Tag>' % (
                    hours_a_day, min(rnd.choice([0, 0, 1, 2, 3]), fewest // hours_a_day, days))
    people('ActivityTagMinHoursDaily', inner, 0.5)


def ordered(when='', gaps=(1, 1, 2, 3)):
    def inner(who, names):
        one, two = rnd.sample(ONE[:3], 2)
        return tag(one, 'First_Activity_Tag') + tag(two, 'Second_Activity_Tag') + '<MinGaps>%d</MinGaps>' % rnd.choice(gaps)
    people('MinGapsBetweenOrderedPairOfActivityTags' + when, inner)


def same(when='', gaps=(1, 1, 2)):
    people('MinGapsBetweenActivityTag' + when, lambda *_: tag(rnd.choice(TAGS[:3] + ['Loud'])) + '<MinGaps>%d</MinGaps>' % rnd.choice(gaps), 0.25)


def sets(day='Day'):
    def inner(who, names):
        some = rnd.sample(ONE, rnd.choice([2, 3, 4, 5]))
        return '<Number_of_Activity_Tags>%d</Number_of_Activity_Tags>' % len(some) + ''.join(tag(t) for t in some) + (
            '<Maximum_Allowed_Activity_Tags>%d</Maximum_Allowed_Activity_Tags>' % rnd.choice([1, 1, 2, 2, 3]))
    people('MaxActivityTagsPer%sFromSet' % day, inner, 0.5)


def changes():
    for per, numbers in (('Day', [0, 1, 1, 2, 2]), ('Week', [1, 3, 4, 6, 8])):
        people('MaxActivityTagChangesPer' + per, lambda *_: '<Max_Activity_Tag_Changes_Per_%s>%d</Max_Activity_Tag_Changes_Per_%s>' % (
            per, rnd.choice(numbers), per), 0.3)


KINDS = {
    'daily': lambda: most('ActivityTagMaxHoursDaily', 'Maximum_Hours_Daily', [1, 1, 2, 2, 3]),
    'run': lambda: most('ActivityTagMaxHoursContinuously', 'Maximum_Hours_Continuously', [1, 1, 2, 3]),
    'min': least, 'ordered': ordered, 'same': same, 'sets': sets, 'changes': changes,
}
REAL_DAY, NOON, LONG = 'PerRealDay', 'BetweenMorningAndAfternoon', (1, 2, 3, 4, 6)
REAL = {
    'real_daily': lambda: most('ActivityTagMaxHoursDailyRealDays', 'Maximum_Hours_Daily', [1, 1, 2, 2, 3, 4], 2 * hours, days // 2),
    'real_ordered': lambda: ordered(REAL_DAY, LONG), 'noon_ordered': lambda: ordered(NOON, LONG),
    'real_same': lambda: same(REAL_DAY, LONG), 'noon_same': lambda: same(NOON, LONG), 'real_sets': lambda: sets('RealDay'),
}
wanted = sys.argv[4:] or list(KINDS)
tag_all()
for kind in wanted:
    (KINDS.get(kind) or REAL.get(kind) or s.free)()
s.write(sys.argv[2])

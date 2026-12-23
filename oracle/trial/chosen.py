#!/usr/bin/env python3
"""Adds constraints about chosen slots of the week to a made-up school:  chosen.py IN.fet OUT.fet SEED [KIND..]

KIND is `pair`, `two` (only one of two slots, or of two sets of slots), `sets` (max sets of slots occupied), `gaps` (max single gaps in slots),
`early` (max single early gaps), `together` (max simultaneous), `slots` (max slots occupied), `tags` (max activity tags), `students` (max total
number of students), `fill` (min slots occupied) or `least` (min simultaneous). The first five are also for teachers and students. Without it, all
are added. `noons` (max single gaps of mornings, of afternoons and between them) is only for schools with those. `free` takes the limits on gaps, hours and days away. Some of these schools have no timetable, which tests the search as well.
"""
import re
import sys
from school import School

s = School(sys.argv[1], sys.argv[3])
rnd = s.rnd
hours, days = len(s.hours), len(s.days)
ALL = [(d, h) for d in range(days) for h in range(hours)]


def number(tag, n):
    return '<%s>%d</%s>' % (tag, n, tag)


def slot(tag, at):
    return '<%s><Day>%s</Day><Hour>%s</Hour></%s>' % (tag, s.days[at[0]], s.hours[at[1]], tag)


def slots(some, tag='Selected_Time_Slot', count='Number_of_Selected_Time_Slots'):
    return number(count, len(some)) + ''.join(slot(tag, at) for at in some)


def block():
    """Some hours of some days: an evening, a day, a random choice."""
    way = rnd.choice(['hours', 'day', 'some', 'some'])
    if way == 'hours':
        hour = rnd.randrange(hours)
        some = [(d, h) for d, h in ALL if h == hour]
    elif way == 'day':
        day = rnd.randrange(days)
        some = [(d, h) for d, h in ALL if d == day]
    else:
        some = rnd.sample(ALL, rnd.randint(2, max(2, len(ALL) // 2)))
    rnd.shuffle(some)
    return some


def apart(count):
    """`count` sets without a slot in common: parts of the days, whole days or a random choice."""
    way = rnd.choice(['days', 'hours', 'some'])
    if way == 'days' and count <= days:
        sets = [[(d, h) for h in range(hours)] for d in rnd.sample(range(days), count)]
    elif way == 'hours' and count <= hours:
        sets = [[(d, h) for d in range(days)] for h in rnd.sample(range(hours), count)]
    else:
        some = rnd.sample(ALL, min(len(ALL), count * rnd.randint(1, 4)))
        sets = [some[i::count] for i in range(count)]
    for one in sets:
        rnd.shuffle(one)
    return [one for one in sets if one]


def ids(acts):
    return number('Number_of_Activities', len(acts)) + ''.join('<Activity_Id>%s</Activity_Id>' % a['Id'] for a in acts)


def people(name, inner, each=0.3, some='Occupy', one='Occupies'):
    """For all teachers or some, all students or some classes, and for some activities if `name` allows."""
    if rnd.random() < 0.3:
        s.add('Teachers' + name.replace('VERB', some), '100', inner())
    if rnd.random() < 0.3:
        s.add('Students' + name.replace('VERB', some), '100', inner())
    for who in s.teachers:
        if rnd.random() < each:
            s.add('Teacher' + name.replace('VERB', one), '100', '<Teacher>%s</Teacher>' % who + inner())
    for who in s.classes:
        if rnd.random() < each:
            s.add('StudentsSet' + name.replace('VERB', one), '100', '<Students>%s</Students>' % who + inner())


def groups(name, inner, count=4, size=(2, 12)):
    for _ in range(rnd.randint(1, count)):
        acts = s.some(rnd.randint(*size))
        rnd.shuffle(acts)
        one = inner(acts)
        if one:
            s.add('Activities' + name, '100', ids(acts) + one)


def pair():
    def inner(*_):
        one, two = rnd.sample(ALL, 2)
        return slot('First_Time_Slot', one) + slot('Second_Time_Slot', two)
    people('PairOfMutuallyExclusiveTimeSlots', inner)
    groups('PairOfMutuallyExclusiveTimeSlots', inner)


def two():
    def inner(*_):
        sets = apart(2)
        return ''.join(slots(one, 'Selected_Time_Slot_in_%s_Set' % name, 'Number_of_Selected_Time_Slots_in_%s_Set' % name)
                       for name, one in zip(('First', 'Second'), sets))
    people('PairOfMutuallyExclusiveSetsOfTimeSlots', inner, 0.2)
    groups('PairOfMutuallyExclusiveSetsOfTimeSlots', inner)


def sets():
    def inner(*_):
        some = apart(rnd.choice([2, 3, 4, 5]))
        most = min(rnd.choice([1, 2, 2, 3, 3, 4]), len(some))
        return number('Maximum_Number_of_Occupied_Sets', most) + number('Number_of_Selected_Sets_of_Time_Slots', len(some)) + ''.join(
            '<Selected_Set_of_Time_Slots>%s</Selected_Set_of_Time_Slots>' % slots(one) for one in some)
    people('VERBMaxSetsOfTimeSlotsFromSelection', inner, 0.2)
    groups('OccupyMaxSetsOfTimeSlotsFromSelection', inner)


def gaps():
    people('MaxSingleGapsInSelectedTimeSlots', lambda: number('Max_Single_Gaps', rnd.choice([0, 0, 1, 1, 2])) + slots(
        rnd.sample(ALL, len(ALL)) if rnd.random() < 0.4 else block()))


def early():
    people('MaxSingleEarlyGaps', lambda: number('Max_Single_Gaps', min(days, rnd.choice([0, 0, 1, 2]))))


def noons():
    """Only for a school with mornings and afternoons, and only for students."""
    for name in ('EarlyMorningGaps', 'EarlyAfternoonGaps', 'GapsBetweenMorningAndAfternoon'):
        if rnd.random() < 0.8:
            if rnd.random() < 0.3:
                s.add('StudentsMaxSingle' + name, '100', number('Max_Single_Gaps', rnd.choice([0, 1, 1, 2, 3])))
            for who in s.classes:
                if rnd.random() < 0.6:
                    s.add('StudentsSetMaxSingle' + name, '100', '<Students>%s</Students>' % who + number('Max_Single_Gaps', rnd.choice([0, 0, 1, 1, 2])))


def length(acts):
    return sum(int(a['Duration']) for a in acts)


def together():
    groups('MaxSimultaneousInSelectedTimeSlots', lambda acts: slots(block()) + number(
        'Max_Number_of_Simultaneous_Activities', rnd.choice([0, 1, 1, 2, 2, 3])), 4, (3, 30))


def fewer():
    groups('OccupyMaxTimeSlotsFromSelection', lambda acts: (lambda some: slots(some) + number(
        'Max_Number_of_Occupied_Time_Slots', rnd.randint(0, max(1, len(some) // 2))))(block()), 4, (3, 25))


def students():
    groups('MaxTotalNumberOfStudentsInSelectedTimeSlots', lambda acts: slots(block()) + number(
        'Max_Total_Number_of_Students', rnd.choice([30, 40, 60, 60, 90, 120])), 4, (3, 30))


def fill():
    def inner(acts):
        some = block()
        return slots(some) + number('Min_Number_of_Occupied_Time_Slots', rnd.randint(1, max(1, min(len(some), length(acts)) * 2 // 3)))
    groups('OccupyMinTimeSlotsFromSelection', inner, 4, (2, 25))


def least():
    def inner(acts):
        some = block()
        empty = rnd.random() < 0.6
        most = 3 if empty else min(3, length(acts) // len(some))
        if most == 0:
            return None
        return slots(some) + number('Min_Number_of_Simultaneous_Activities', rnd.randint(1, most)) + (
            '<Allow_Empty_Slots>%s</Allow_Empty_Slots>' % ('true' if empty else 'false'))
    groups('MinSimultaneousInSelectedTimeSlots', inner, 3, (4, 30))


def tags():
    """New tags for some activities, each at most one."""
    names = ['Red', 'Green', 'Blue', 'Dawn', 'Dusk']
    of = {a['Id']: rnd.choice(names[:4]) for a in s.acts}

    def put(m):
        i = re.search(r'<Id>(.*?)</Id>', m.group(0)).group(1)
        return m.group(0).replace('</Subject>', '</Subject><Activity_Tag>%s</Activity_Tag>' % of[i], 1) if i in of else m.group(0)
    s.text = re.sub(r'<Activity>.*?</Activity>', put, s.text, flags=re.S)
    new = ''.join('<Activity_Tag><Name>%s</Name><Printable>true</Printable><Comments></Comments></Activity_Tag>' % t for t in names)
    if '</Activity_Tags_List>' in s.text:
        s.text = s.text.replace('</Activity_Tags_List>', new + '</Activity_Tags_List>', 1)
    else:
        s.text = re.sub(r'<Activity_Tags_List\s*/>', '<Activity_Tags_List>' + new + '</Activity_Tags_List>', s.text, count=1)

    def inner(acts):
        some = names[:]
        rnd.shuffle(some)
        return number('Number_of_Activity_Tags', len(some)) + ''.join('<Activity_Tag>%s</Activity_Tag>' % t for t in some) + number(
            'Maximum_Allowed_Activity_Tags', rnd.choice([1, 1, 2, 2, 3])) + slots(rnd.sample(ALL, rnd.randint(1, 6)))
    groups('MaxActivityTagsFromSetInSelectedTimeSlots', inner, 6, (3, 30))


KINDS = {'pair': pair, 'two': two, 'sets': sets, 'gaps': gaps, 'early': early, 'together': together, 'slots': fewer, 'tags': tags,
         'students': students, 'fill': fill, 'least': least}
for kind in sys.argv[4:] or list(KINDS):
    (KINDS.get(kind) or {'noons': noons, 'free': s.free}[kind])()
s.write(sys.argv[2])

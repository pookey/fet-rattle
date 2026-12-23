#!/usr/bin/env python3
"""Gives a made-up school buildings and rooms, with constraints about them:  places.py IN.fet OUT.fet SEED [KIND..]

The rooms and space constraints that it had go. Each activity can have a few of the new rooms, so that there is a choice.
KIND is `houses` and `rooms` (changes of building and of room), `different` (max different rooms), `same` (same room if consecutive), `pair`, `two`
and `sets` (chosen slots of rooms), `tags` (max activity tags in a room), `most` (max activities per teacher in a room), `own` (the same for one
teacher and room), `off` (when a teacher can't use a room) or `least` (min activities in each building). Without it, all are added. `real_tags`
is `tags` with limits for real days too, in the mode that has those, and `real_houses` and `real_rooms` are the changes in a real day. `free` takes the limits on gaps, hours and days away, and `pairs` gives some
activities a second teacher. Some of these schools have no timetable, which tests the search as well.
"""
import re
import sys
from school import School

s = School(sys.argv[1], sys.argv[3])
rnd = s.rnd
kinds = sys.argv[4:]
hours, days = len(s.hours), len(s.days)
ALL = [(d, h) for d in range(days) for h in range(hours)]
rooms = ['R%d' % i for i in range(max(4, len(s.classes) * rnd.choice([10, 13, 16, 20]) // 10))]
houses = ['B%d' % i for i in range(rnd.choice([1, 2, 2, 3, 3, 4]))]
rnd.shuffle(rooms)
rnd.shuffle(houses)
# With the least activities in each building, each activity has to be in one.
house = {r: '' if 'least' not in kinds and kinds and rnd.random() < 0.1 else rnd.choice(houses) for r in rooms}
tags = ['Red', 'Green', 'Blue', 'Dawn']


def number(tag, n):
    return '<%s>%d</%s>' % (tag, n, tag)


def slot(tag, at):
    return '<%s><Day>%s</Day><Hour>%s</Hour></%s>' % (tag, s.days[at[0]], s.hours[at[1]], tag)


def slots(some, tag='Selected_Time_Slot', count='Number_of_Selected_Time_Slots'):
    return number(count, len(some)) + ''.join(slot(tag, at) for at in some)


def apart(count):
    """`count` sets without a slot in common: whole days, hours or a random choice."""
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


def people(name, inner, each):
    if rnd.random() < 0.3:
        s.add('Teachers' + name, '100', inner())
    if rnd.random() < 0.3:
        s.add('Students' + name, '100', inner())
    for who in s.teachers:
        if rnd.random() < each:
            s.add('Teacher' + name, '100', '<Teacher>%s</Teacher>' % who + inner())
    for who in s.classes:
        if rnd.random() < each:
            s.add('StudentsSet' + name, '100', '<Students>%s</Students>' % who + inner())


def changes(what):
    def interval():
        a, b = sorted(rnd.sample(range(hours + 1), 2))
        end = s.hours[b] if b < hours else ''
        return '<Interval_Start_Hour>%s</Interval_Start_Hour><Interval_End_Hour>%s</Interval_End_Hour>' % (s.hours[a], end)
    day = 'Max_%s_Changes_Per_Day' % what
    each = rnd.choice([0.1, 0.3])
    if rnd.random() < 0.6:
        people('Max%sChangesPerDay' % what, lambda: number(day, rnd.choice([0, 1, 1, 2, 3])), each)
    if rnd.random() < 0.6:
        people('Max%sChangesPerWeek' % what, lambda: number('Max_%s_Changes_Per_Week' % what, rnd.choice([0, 2, 4, 6, 10])), each)
    if rnd.random() < 0.6:
        people('Min%s' % 'GapsBetween%sChanges' % what, lambda: number('Min_Gaps_Between_%s_Changes' % what, rnd.choice([1, 1, 2])), each)
    if rnd.random() < 0.6:
        people('Max%sChangesPerDayInInterval' % what, lambda: interval() + number(day, rnd.choice([0, 0, 1, 2])), each)


def real_changes(what):
    def interval():
        a, b = sorted(rnd.sample(range(2 * hours + 1), 2))
        out = ''
        for part, at in (('Start', a), ('End', b)):
            half, hour = ('Morning', at) if at < hours else ('Afternoon', at - hours)
            out += '<Interval_%s_Day>%s</Interval_%s_Day><Interval_%s_Hour>%s</Interval_%s_Hour>' % (
                part, half, part, part, s.hours[hour] if hour < hours else '', part)
        return out
    day = 'Max_%s_Changes_Per_Day' % what
    each = rnd.choice([0.2, 0.5])
    if rnd.random() < 0.7:
        people('Max%sChangesPerRealDay' % what, lambda: number(day, rnd.choice([0, 1, 1, 2, 3])), each)
    if rnd.random() < 0.7:
        people('Max%sChangesPerRealDayInInterval' % what, lambda: interval() + number(day, rnd.choice([0, 0, 1, 2])), each)


def groups(name, inner, count, size):
    for _ in range(rnd.randint(1, count)):
        acts = s.some(rnd.randint(*size))
        rnd.shuffle(acts)
        if len(acts) > 1:
            s.add('Activities' + name, '100', ids(acts) + inner())


def per_room(name, inner, each=0.4, verb=('', '')):
    if rnd.random() < 0.3:
        s.add('Rooms' + verb[1] + name, '100', inner())
    for r in rooms:
        if rnd.random() < each:
            s.add('Room' + verb[0] + name, '100', '<Room>%s</Room>' % r + inner())


def pair():
    per_room('PairOfMutuallyExclusiveTimeSlots', lambda: (lambda two: slot('First_Time_Slot', two[0]) + slot('Second_Time_Slot', two[1]))(
        rnd.sample(ALL, 2)))


def two():
    per_room('PairOfMutuallyExclusiveSetsOfTimeSlots', lambda: ''.join(
        slots(one, 'Selected_Time_Slot_in_%s_Set' % name, 'Number_of_Selected_Time_Slots_in_%s_Set' % name)
        for name, one in zip(('First', 'Second'), apart(2))), 0.3)


def sets():
    def inner():
        some = apart(rnd.choice([2, 3, 4, 5]))
        most = min(rnd.choice([1, 2, 2, 3, 3, 4]), len(some))
        return number('Maximum_Number_of_Occupied_Sets', most) + number('Number_of_Selected_Sets_of_Time_Slots', len(some)) + ''.join(
            '<Selected_Set_of_Time_Slots>%s</Selected_Set_of_Time_Slots>' % slots(one) for one in some)
    per_room('MaxSetsOfTimeSlotsFromSelection', inner, 0.4, ('Occupies', 'Occupy'))


def tagged(times=('Day', 'Week')):
    """New tags for some activities, each at most one."""
    of = {a['Id']: rnd.choice(tags) for a in s.acts if rnd.random() < 0.8}

    def put(m):
        i = re.search(r'<Id>(.*?)</Id>', m.group(0)).group(1)
        return m.group(0).replace('</Subject>', '</Subject><Activity_Tag>%s</Activity_Tag>' % of[i], 1) if i in of else m.group(0)
    s.text = re.sub(r'<Activity>.*?</Activity>', put, s.text, flags=re.S)
    new = ''.join('<Activity_Tag><Name>%s</Name><Printable>true</Printable><Comments></Comments></Activity_Tag>' % t for t in tags)
    if '</Activity_Tags_List>' in s.text:
        s.text = s.text.replace('</Activity_Tags_List>', new + '</Activity_Tags_List>', 1)
    else:
        s.text = re.sub(r'<Activity_Tags_List\s*/>', '<Activity_Tags_List>' + new + '</Activity_Tags_List>', s.text, count=1)
    for name in times:
        def inner():
            some = tags[:]
            rnd.shuffle(some)
            return number('Number_of_Activity_Tags', len(some)) + ''.join('<Activity_Tag>%s</Activity_Tag>' % t for t in some) + number(
                'Maximum_Allowed_Activity_Tags', rnd.choice([1, 2, 2, 3]))
        if rnd.random() < 0.8:
            per_room('MaxActivityTagsPer%sFromSet' % name, inner, 0.3)


def keep():
    return '<Keep_Same_Room_In_A_Building>%s</Keep_Same_Room_In_A_Building>' % rnd.choice(['true', 'false'])


def most():
    per_room('MaxActivitiesPerTeacher', lambda: number('Max_Activities_Per_Teacher', rnd.choice([1, 2, 2, 3, 3, 4, 6])) + keep(), 0.4)


def own():
    for t in s.teachers:
        for r in rnd.sample(rooms, min(len(rooms), rnd.choice([0, 1, 2, 4]))):
            s.add('TeacherMaxActivitiesInRoom', '100', '<Teacher>%s</Teacher><Room>%s</Room>' % (t, r) + number(
                'Max_Activities_In_Room', rnd.choice([1, 2, 2, 3])) + keep())


def off():
    for t in s.teachers:
        for r in rnd.sample(rooms, min(len(rooms), rnd.choice([0, 1, 2, 3]))):
            some = rnd.sample(ALL, rnd.randint(1, max(1, len(ALL) // 3)))
            s.add('TeacherRoomNotAvailableTimes', rnd.choice(['100', '95', '80', '50', '10']), '<Teacher>%s</Teacher><Room>%s</Room>' % (t, r)
                  + slots(some, 'Not_Available_Time', 'Number_of_Not_Available_Times'))


def least():
    if rnd.random() < 0.4:
        s.add('BuildingsMinActivitiesInEachAvailableTimeSlot', '100', number('Min_Activities', 1))
    for b in houses:
        if rnd.random() < 0.7:
            s.add('BuildingMinActivitiesInEachAvailableTimeSlot', '100', '<Building>%s</Building>' % b + number('Min_Activities', rnd.choice([1, 1, 2, 3])))


def second():
    """A second teacher for some activities."""
    some = {a['Id'] for a in s.acts if rnd.random() < 0.15}

    def put(m):
        i = re.search(r'<Id>(.*?)</Id>', m.group(0)).group(1)
        other = [t for t in s.teachers if '<Teacher>%s</Teacher>' % t not in m.group(0)]
        return m.group(0).replace('<Subject>', '<Teacher>%s</Teacher><Subject>' % rnd.choice(other), 1) if i in some and other else m.group(0)
    s.text = re.sub(r'<Activity>.*?</Activity>', put, s.text, flags=re.S)


KINDS = {
    'houses': lambda: changes('Building'), 'rooms': lambda: changes('Room'),
    'different': lambda: groups('OccupyMaxDifferentRooms', lambda: number('Max_Number_of_Different_Rooms', rnd.choice([1, 1, 2, 2, 3])), 8, (2, 14)),
    'same': lambda: groups('SameRoomIfConsecutive', lambda: '', 12, (2, 14)),
    'pair': pair, 'two': two, 'sets': sets, 'tags': tagged, 'most': most, 'own': own, 'off': off, 'least': least,
}
REAL = {'real_tags': lambda: tagged(('Day', 'RealDay', 'Week')), 'real_houses': lambda: real_changes('Building'),
        'real_rooms': lambda: real_changes('Room')}
if 'pairs' in kinds:
    second()
if 'free' in kinds:
    s.free()
for kind in [k for k in kinds if k not in ('free', 'pairs')] or list(KINDS):
    (KINDS.get(kind) or REAL[kind])()
size = rnd.choice([2, 3, 5, len(rooms)])
for a in s.acts:
    if a['Students'] or a['Teacher']:
        some = rnd.sample(rooms, min(len(rooms), size))
        s.add('ActivityPreferredRooms', rnd.choice(['100'] * 9 + ['90']) if 'least' not in kinds else '100', '<Activity_Id>%s</Activity_Id>' % a['Id'] + number(
            'Number_of_Preferred_Rooms', len(some)) + ''.join('<Preferred_Room>%s</Preferred_Room>' % r for r in some))
s.text = re.sub(r'<Buildings_List\s*/>|<Buildings_List>.*?</Buildings_List>', '<Buildings_List>' + ''.join(
    '<Building><Name>%s</Name><Comments></Comments></Building>' % b for b in houses) + '</Buildings_List>', s.text, count=1, flags=re.S)
s.text = re.sub(r'<Rooms_List\s*/>|<Rooms_List>.*?</Rooms_List>', '<Rooms_List>' + ''.join(
    '<Room><Name>%s</Name><Building>%s</Building><Capacity>1000</Capacity><Virtual>false</Virtual><Comments></Comments></Room>' % (r, house[r])
    for r in rooms) + '</Rooms_List>', s.text, count=1, flags=re.S)
rnd.shuffle(s.out)
s.text = re.sub(r'<Space_Constraints_List>.*</Space_Constraints_List>',
                '<Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active>'
                '<Comments></Comments></ConstraintBasicCompulsorySpace>' + ''.join(s.out) + '</Space_Constraints_List>', s.text, count=1, flags=re.S)
open(sys.argv[2], 'w', encoding='utf-8').write(s.text)

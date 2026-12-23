#!/usr/bin/env python3
"""Adds rooms to made-up schools, with every kind of preferred and home room and all kinds of weights:  rooms.py IN.fet OUT.fet SEED [loose]

oracle/bench/rattle/add_rooms.py adds rooms that always hold, for timing. These are for comparing results: constraints below 100%, several for one
activity, home rooms, rooms that are too small, rooms that are sometimes not available, and activities that always have the same room.
Most of these schools have no timetable. With `loose`, there are more rooms and fewer constraints of 100%, so that most have one."""
import random
import re
import sys

text = open(sys.argv[1], encoding='utf-8').read()
rnd = random.Random(sys.argv[3])
loose = sys.argv[4:] == ['loose']
days = re.findall(r'<Day><Name>(\w+)</Name>', text)
hours = re.findall(r'<Hour><Name>(\w+)</Name>', text)
acts = [{t: re.search(r'<%s>(.*?)</%s>' % (t, t), a).group(1) for t in ('Id', 'Teacher', 'Subject', 'Students', 'Duration')}
        for a in re.findall(r'<Activity>.*?</Activity>', text, re.S)]
number = lambda name: (len(name), name)
subjects = sorted({a['Subject'] for a in acts}, key=number)
teachers = sorted({a['Teacher'] for a in acts}, key=number)
classes = sorted({a['Students'] for a in acts}, key=number)
slots = [(d, h) for d in days for h in hours]
rooms, constraints = {}, []


def weight():
    return rnd.choice(['100', '100', '99.5', '95', '80', '50', '10'] if not loose else ['100', '95', '80', '50', '10'])


def add(kind, inner, percent):
    constraints.append('<Constraint%s><Weight_Percentage>%s</Weight_Percentage>%s<Active>true</Active><Comments></Comments></Constraint%s>'
                       % (kind, percent, inner, kind))


def prefer(kind, inner, names, percent):
    """One room, or the plural of the constraint."""
    if len(names) == 1 and rnd.random() < 0.8:
        locked = '<Permanently_Locked>false</Permanently_Locked>' if kind == 'ActivityPreferredRoom' else ''
        add(kind, inner + '<Room>%s</Room>' % names[0] + locked, percent)
    else:
        add(kind + 's', inner + '<Number_of_Preferred_Rooms>%d</Number_of_Preferred_Rooms>' % len(names)
            + ''.join('<Preferred_Room>%s</Preferred_Room>' % n for n in names), percent)


def make(name, capacity):
    rooms[name] = capacity
    return name


# Home rooms: of the classes, of the teachers, or both, where each teacher's list has the rooms of all classes.
homes = {c: [make('H' + c, 40)] for c in classes}
way = rnd.randrange(3)
if way != 1:
    for c in classes:
        if rnd.random() < 0.2:
            homes[c].append(make('J' + c, rnd.choice([10, 40])))
        prefer('StudentsSetHomeRoom', '<Students>%s</Students>' % c, homes[c], rnd.choice(['100', '100', '90', '40']))
if way != 0:
    every = [n for names in homes.values() for n in names]
    for t in teachers:
        own = [make('D' + t, 40)] if rnd.random() < 0.7 else [make('D' + t, 40), homes[classes[0]][0]]
        if way == 2:
            own = every + own
        if way == 2 or rnd.random() < 0.7:
            prefer('TeacherHomeRoom', '<Teacher>%s</Teacher>' % t, own, rnd.choice(['100', '95', '60']))

# Preferred rooms: a few subjects have special rooms. Some have a second constraint below 100%, and single activities want fewer rooms.
length = sum(int(a['Duration']) for a in acts) / len(subjects)
for s in subjects:
    if rnd.random() < 0.6:
        count = int(length / len(slots) * (rnd.choice([1.2, 1.6]) if not loose else 2.5)) + (2 if loose else 1)
        pool = [make('%s%d' % (s, i), 40 if i == 0 or loose else rnd.choice([10, 40, 40, 40])) for i in range(count)]
        percent = weight()
        field = '<Subject>%s</Subject>' % s
        prefer('SubjectPreferredRoom', field, pool, percent)
        if rnd.random() < 0.4:
            prefer('SubjectPreferredRoom', field, [pool[0], make('X' + s, 40)], rnd.choice(['90', '50']))
        if rnd.random() < 0.4 and not loose:
            prefer('SubjectActivityTagPreferredRoom', field + '<Activity_Tag>lab</Activity_Tag>', pool[:2], weight())
        own = [a for a in acts if a['Subject'] == s]
        for a in rnd.sample(own, len(own) // 6):
            prefer('ActivityPreferredRoom', '<Activity_Id>%s</Activity_Id>' % a['Id'], rnd.choice([pool[:1], pool]), weight() if not loose else rnd.choice(['95', '80', '30']))
prefer('ActivityTagPreferredRoom', '<Activity_Tag>film</Activity_Tag>', [make('film%d' % i, 40) for i in range(rnd.choice([1, 3]))], '97')
for n in rooms:
    if rnd.random() < 0.3:
        times = rnd.sample(slots, 3)
        add('RoomNotAvailableTimes', '<Room>%s</Room><Number_of_Not_Available_Times>3</Number_of_Not_Available_Times>%s' % (
            n, ''.join('<Not_Available_Time><Day>%s</Day><Hour>%s</Hour></Not_Available_Time>' % t for t in times)), rnd.choice(['100', '100', '70']))


def tag(match):
    tags = [t for t, share in (('lab', 0.3), ('film', 0.05)) if rnd.random() < share]
    return match.group(0) + ''.join('<Activity_Tag>%s</Activity_Tag>' % t for t in tags)


def once(old, new):
    global text
    assert text.count(old) == 1, (old, text.count(old))
    text = text.replace(old, new)


text = re.sub(r'(?<=<Activity>)<Teacher>.*?</Subject>', tag, text)
once('<Activity_Tags_List></Activity_Tags_List>', '<Activity_Tags_List>%s</Activity_Tags_List>' % ''.join(
    '<Activity_Tag><Name>%s</Name><Printable>true</Printable><Comments></Comments></Activity_Tag>' % t for t in ('lab', 'film')))
text = re.sub(r'(<Year><Name>\w+</Name><Number_of_Students>)\d+', r'\g<1>25', text)
# In any order, so that it matters whether lists of rooms are in the order of a constraint or of the file.
rooms = rnd.sample(sorted(rooms.items()), len(rooms))
once('<Rooms_List></Rooms_List>', '<Rooms_List>%s</Rooms_List>' % ''.join(
    '<Room><Name>%s</Name><Building></Building><Capacity>%d</Capacity><Virtual>false</Virtual><Comments></Comments></Room>' % r for r in rooms))
once('</Space_Constraints_List>', '\n'.join(constraints) + '</Space_Constraints_List>')
open(sys.argv[2], 'w', encoding='utf-8').write(text)

#!/usr/bin/env python3
"""Adds max gaps per day, max hours continuously and activities that must follow each other to made-up schools:  runs.py IN.fet OUT.fet SEED [KIND]

KIND is `gaps`, `hours`, `follow`, `breaks`, `weeks`, `last`, `both`, `free`, `near` or `parts` for only some of them, and without it the first three are added.
`last` adds activities that should end the students' day, `near` gaps between activities, and `parts` times for parts of split activities. `both` gives
two classes some activities together, a few of which should end the day. `free` takes the limits on gaps, hours and days away. `weeks` only loosens the
max gaps per week that a school has, so that the limits per day and per week both matter. Everything is chosen by chance from SEED: who has a
limit, its weight, and pairs of
activities, some of which share a class or a teacher, are in two constraints, or make a chain. Some weights and limits make the original warn
that an activity is longer than a limit and go on. Many of these schools have no timetable, which tests the search as well.
"""
import random
import re
import sys

text = open(sys.argv[1], encoding='utf-8').read()
rnd = random.Random(sys.argv[3])
kinds = sys.argv[4:] or ['gaps', 'hours', 'follow']
acts = [{t: re.search(r'<%s>(.*?)</%s>' % (t, t), a).group(1) for t in ('Id', 'Activity_Group_Id', 'Teacher', 'Students', 'Subject', 'Duration')}
        for a in re.findall(r'<Activity>.*?</Activity>', text, re.S) if '<Active>true</Active>' in a]
teachers = sorted({a['Teacher'] for a in acts})
classes = sorted({a['Students'] for a in acts})
day_names, hour_names = (re.findall(r'<%s>\s*<Name>(.*?)</Name>' % tag, text) for tag in ('Day', 'Hour'))
hours = len(hour_names)
out = []


def add(kind, weight, inner):
    out.append('<Constraint%s><Weight_Percentage>%s</Weight_Percentage>%s<Active>true</Active><Comments></Comments></Constraint%s>'
               % (kind, weight, inner, kind))


def longest(key, who):
    return max(int(a['Duration']) for a in acts if who is None or a[key] == who)


def gaps():
    if rnd.random() < 0.5:
        add('TeachersMaxGapsPerDay', 100, '<Max_Gaps>%d</Max_Gaps>' % rnd.choice([1, 2, 3]))
    for t in rnd.sample(teachers, max(1, len(teachers) // 2)):
        add('TeacherMaxGapsPerDay', 100, '<Teacher_Name>%s</Teacher_Name><Max_Gaps>%d</Max_Gaps>' % (t, rnd.choice([0, 0, 1, 1, 2])))


def limit(least):
    """A limit and its weight: at 100% no shorter than the longest activity, which the original would refuse."""
    weight = rnd.choice(['100', '100', '95', '80', '50', '10'])
    n = rnd.choice([2, 3, 3, 4, 4, 5])
    if weight == '100' or rnd.random() < 0.8:
        n = max(n, least)
    return weight, '<Maximum_Hours_Continuously>%d</Maximum_Hours_Continuously>' % min(n, hours)


def continuously():
    if rnd.random() < 0.5:
        add('TeachersMaxHoursContinuously', *limit(longest('Teacher', None)))
    for t in rnd.sample(teachers, max(1, len(teachers) // 3)):
        weight, n = limit(longest('Teacher', t))
        add('TeacherMaxHoursContinuously', weight, '<Teacher_Name>%s</Teacher_Name>' % t + n)
    if rnd.random() < 0.5:
        add('StudentsMaxHoursContinuously', *limit(longest('Students', None)))
    for c in rnd.sample(classes, max(1, len(classes) // 3)):
        weight, n = limit(longest('Students', c))
        add('StudentsSetMaxHoursContinuously', weight, n + '<Students>%s</Students>' % c)


def follow():
    for _ in range(max(3, len(acts) // 12)):
        a = rnd.choice(acts)
        key = rnd.choice(['Teacher', 'Students', None])
        others = [b for b in acts if b is not a and (key is None or b[key] == a[key])]
        if not others:
            continue
        chain = [a, rnd.choice(others)]
        if rnd.random() < 0.2:
            third = rnd.choice(acts)
            if third not in chain:
                chain.append(third)
        pairs = list(zip(chain, chain[1:]))
        if rnd.random() < 0.2:
            pairs.append(rnd.choice([pairs[0], pairs[0][::-1]]))
        for x, y in pairs:
            add('TwoActivitiesConsecutive', rnd.choice(['100', '100', '95', '85', '70', '30']),
                '<First_Activity_Id>%s</First_Activity_Id><Second_Activity_Id>%s</Second_Activity_Id>' % (x['Id'], y['Id']))


def breaks():
    """An hour in the middle of some days. The day gets an hour more at its end, since most of these schools are nearly full."""
    global text
    text = text.replace('<Number_of_Hours>%d<' % hours, '<Number_of_Hours>%d<' % (hours + 1)).replace(
        '</Hours_List>', '<Hour><Name>Last</Name></Hour></Hours_List>')
    times = [(d, hour_names[rnd.randrange(1, hours - 1)]) for d in rnd.sample(day_names, rnd.randint(1, len(day_names)))]
    add('BreakTimes', 100, '<Number_of_Break_Times>%d</Number_of_Break_Times>' % len(times)
        + ''.join('<Break_Time><Day>%s</Day><Hour>%s</Hour></Break_Time>' % t for t in times))


def weeks():
    global text
    text = re.sub(r'(GapsPerWeek>(?:(?!</Constraint).)*?<Max_Gaps>)\d+', lambda m: m.group(1) + str(rnd.randint(2, 6)), text, flags=re.S)


def last():
    """Mostly few activities, since each class can have only one at the end of a day."""
    def weight():
        return rnd.choice(['100', '100', '95', '90', '60', '20'])
    for a in rnd.sample(acts, max(2, len(acts) // 25)):
        add('ActivityEndsStudentsDay', weight(), '<Activity_Id>%s</Activity_Id>' % a['Id'])
    for _ in range(rnd.choice([1, 2, 3])):
        a = rnd.choice(acts)
        use = rnd.choice([['Subject'], ['Teacher', 'Students'], ['Students', 'Subject'], ['Teacher', 'Subject']])
        add('ActivitiesEndStudentsDay', rnd.choice(['100', '95', '70', '30', '30']), ''.join(
            '<%s>%s</%s>' % (tag, a[key] if key in use else '', tag)
            for tag, key in (('Teacher_Name', 'Teacher'), ('Students_Name', 'Students'), ('Subject_Name', 'Subject'), ('Activity_Tag_Name', 'Tag'))))


def both():
    global text
    text = re.sub(r'<Capacity>\d+<', '<Capacity>1000<', text)
    for _ in range(max(2, len(classes) // 3)):
        one, two = rnd.sample(classes, 2)
        for a in rnd.sample([a for a in acts if a['Students'] == one], 5):
            b = next((b for b in acts if b['Students'] == two and b['Duration'] == a['Duration']), None)
            if b is None:
                continue
            for x, old, new in ((a, '</Students>', '</Students><Students>%s</Students>' % two), (b, '<Active>true<', '<Active>false<')):
                text = re.sub(r'<Activity>(?:(?!</Activity>).)*<Id>%s</Id>.*?</Activity>' % x['Id'],
                              lambda m: m.group(0).replace(old, new, 1), text, count=1, flags=re.S)
            acts.remove(b)
            if rnd.random() < 0.5:
                add('ActivityEndsStudentsDay', rnd.choice(['100', '90', '60', '40']), '<Activity_Id>%s</Activity_Id>' % a['Id'])


def free():
    """Without the school's limits on gaps, hours and days, a slot draws numbers only for what is added here."""
    global text
    text = re.sub(r'<Constraint(\w*(?:Gaps|Hours|Days|Beginnings)\w*)>(?:(?!</Constraint).)*</Constraint\1>',
                  lambda m: m.group(0) if m.group(1).startswith('MinDaysBetween') else '', text, flags=re.S)


def near():
    for _ in range(max(3, len(acts) // 10)):
        a = rnd.choice(acts)
        key = rnd.choice(['Teacher', 'Students', 'Students', None])
        others = [b for b in acts if b is not a and (key is None or b[key] == a[key])]
        ids = [a['Id']] + [b['Id'] for b in rnd.sample(others, min(len(others), rnd.choice([1, 1, 2, 3, 4])))]
        if len(ids) < 2:
            continue
        for _ in range(rnd.choice([1, 1, 1, 2])):
            add('MinGapsBetweenActivities', rnd.choice(['100', '100', '95', '80', '50', '10']),
                '<Number_of_Activities>%d</Number_of_Activities>' % len(ids) + ''.join('<Activity_Id>%s</Activity_Id>' % i for i in ids)
                + '<MinGaps>%d</MinGaps>' % rnd.choice([1, 1, 2, 3, hours]))


def parts():
    slots = [(d, h) for d in day_names for h in hour_names]
    most = max(int(a['Id']) - int(a['Activity_Group_Id']) + 1 for a in acts if a['Activity_Group_Id'] != '0')
    for _ in range(rnd.choice([2, 3, 4, 6])):
        a = rnd.choice(acts)
        use = rnd.choice([[], ['Teacher'], ['Students'], ['Subject'], ['Students', 'Subject'], ['Duration']])
        times = rnd.sample(slots, max(1, len(slots) * rnd.choice([3, 5, 6, 7]) // 8))
        name, one = rnd.choice([('Starting_Times', 'Starting_Time'), ('Time_Slots', 'Time_Slot')])
        day, hour = ('Preferred_Starting_Day', 'Preferred_Starting_Hour') if one == 'Starting_Time' else ('Preferred_Day', 'Preferred_Hour')
        inner = '<Component_Number>%d</Component_Number>' % rnd.randint(1, most) + ''.join(
            '<%s>%s</%s>' % (tag, a[key] if key in use else '', tag)
            for tag, key in (('Teacher_Name', 'Teacher'), ('Students_Name', 'Students'), ('Subject_Name', 'Subject'), ('Activity_Tag_Name', 'Tag'),
                             ('Duration', 'Duration')))
        add('SubactivitiesPreferred' + name.replace('_', ''), rnd.choice(['100', '95', '80', '50']), inner
            + '<Number_of_Preferred_%s>%d</Number_of_Preferred_%s>' % (name, len(times), name)
            + ''.join('<Preferred_%s><%s>%s</%s><%s>%s</%s></Preferred_%s>' % (one, day, d, day, hour, h, hour, one) for d, h in times))


for kind in kinds:
    {'last': last, 'both': both, 'free': free, 'near': near, 'parts': parts, 'weeks': weeks, 'breaks': breaks, 'gaps': gaps, 'hours': continuously, 'follow': follow}[kind]()
rnd.shuffle(out)
assert text.count('</Time_Constraints_List>') == 1
open(sys.argv[2], 'w', encoding='utf-8').write(text.replace('</Time_Constraints_List>', ''.join(out) + '</Time_Constraints_List>'))

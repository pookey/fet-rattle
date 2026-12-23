#!/usr/bin/env python3
"""Writes small made-up .fet files, each of which makes precompute give one kind of message:  messages.py OUT_FOLDER

Every name is made up. Each case is a base school with one change; the comments say which message it is for.
"""
import os
import re
import sys

DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
HOURS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']


def students(years):
    """years: list of (name, groups), groups a list of (name, subgroups)."""
    out = []
    for name, groups in years:
        out.append('<Year><Name>%s</Name><Number_of_Students>20</Number_of_Students>' % name)
        for g, subs in groups:
            out.append('<Group><Name>%s</Name><Number_of_Students>10</Number_of_Students>' % g)
            for s in subs:
                out.append('<Subgroup><Name>%s</Name><Number_of_Students>5</Number_of_Students></Subgroup>' % s)
            out.append('</Group>')
        out.append('</Year>')
    return ''.join(out)


def activity(i, teacher, students_, duration=1, total=None, group=None, active=True, subject='S0'):
    total = duration if total is None else total
    group = 0 if group is None else group
    ts = ''.join('<Teacher>%s</Teacher>' % t for t in ([teacher] if isinstance(teacher, str) else teacher))
    ss = ''.join('<Students>%s</Students>' % s for s in ([students_] if isinstance(students_, str) else students_))
    return ('<Activity>%s<Subject>%s</Subject>%s<Duration>%d</Duration><Total_Duration>%d</Total_Duration><Id>%d</Id>'
            '<Activity_Group_Id>%d</Activity_Group_Id><Active>%s</Active><Comments></Comments></Activity>'
            % (ts, subject, ss, duration, total, i, group, 'true' if active else 'false'))


def weight(w):
    return '<Weight_Percentage>%s</Weight_Percentage>' % w


def basic_time(w=100):
    return '<ConstraintBasicCompulsoryTime>%s<Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime>' % weight(w)


def basic_space(w=100):
    return '<ConstraintBasicCompulsorySpace>%s<Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace>' % weight(w)


def times(tag, slots):
    return ''.join('<%s><Day>%s</Day><Hour>%s</Hour></%s>' % (tag, DAYS[d], HOURS[h], tag) for d, h in slots)


def teacher_off(t, slots, w=100):
    return ('<ConstraintTeacherNotAvailableTimes>%s<Teacher>%s</Teacher><Number_of_Not_Available_Times>%d</Number_of_Not_Available_Times>%s'
            '<Active>true</Active><Comments></Comments></ConstraintTeacherNotAvailableTimes>' % (weight(w), t, len(slots), times('Not_Available_Time', slots)))


def students_off(s, slots, w=100):
    return ('<ConstraintStudentsSetNotAvailableTimes>%s<Students>%s</Students><Number_of_Not_Available_Times>%d</Number_of_Not_Available_Times>%s'
            '<Active>true</Active><Comments></Comments></ConstraintStudentsSetNotAvailableTimes>' % (weight(w), s, len(slots), times('Not_Available_Time', slots)))


def breaks(slots, w=100):
    return ('<ConstraintBreakTimes>%s<Number_of_Break_Times>%d</Number_of_Break_Times>%s<Active>true</Active><Comments></Comments></ConstraintBreakTimes>'
            % (weight(w), len(slots), times('Break_Time', slots)))


def min_days(ids, days, w=95, consecutive=True, active=True):
    return ('<ConstraintMinDaysBetweenActivities>%s<Consecutive_If_Same_Day>%s</Consecutive_If_Same_Day><Number_of_Activities>%d</Number_of_Activities>%s'
            '<MinDays>%d</MinDays><Active>%s</Active><Comments></Comments></ConstraintMinDaysBetweenActivities>'
            % (weight(w), 'true' if consecutive else 'false', len(ids), ''.join('<Activity_Id>%d</Activity_Id>' % i for i in ids), days,
               'true' if active else 'false'))


def teacher_gaps(t, n, w=100):
    return ('<ConstraintTeacherMaxGapsPerWeek>%s<Teacher_Name>%s</Teacher_Name><Max_Gaps>%d</Max_Gaps><Active>true</Active><Comments></Comments>'
            '</ConstraintTeacherMaxGapsPerWeek>' % (weight(w), t, n))


def teachers_gaps(n, w=100):
    return '<ConstraintTeachersMaxGapsPerWeek>%s<Max_Gaps>%d</Max_Gaps><Active>true</Active><Comments></Comments></ConstraintTeachersMaxGapsPerWeek>' % (weight(w), n)


def real_days_inactive():
    return ('<ConstraintTeachersMaxHoursDailyRealDays>%s<Maximum_Hours_Daily>7</Maximum_Hours_Daily><Active>false</Active><Comments></Comments>'
            '</ConstraintTeachersMaxHoursDailyRealDays>' % weight(100))


def preferred_start(i, d, h, w=90):
    return ('<ConstraintActivityPreferredStartingTime>%s<Activity_Id>%d</Activity_Id><Preferred_Day>%s</Preferred_Day><Preferred_Hour>%s</Preferred_Hour>'
            '<Permanently_Locked>false</Permanently_Locked><Active>true</Active><Comments></Comments></ConstraintActivityPreferredStartingTime>'
            % (weight(w), i, DAYS[d], HOURS[h]))


def preferred_slots(slots, teacher='', students_='', subject='', tag='', duration='', w=100):
    return ('<ConstraintActivitiesPreferredTimeSlots>%s<Teacher_Name>%s</Teacher_Name><Students_Name>%s</Students_Name><Subject_Name>%s</Subject_Name>'
            '<Activity_Tag_Name>%s</Activity_Tag_Name><Duration>%s</Duration><Number_of_Preferred_Time_Slots>%d</Number_of_Preferred_Time_Slots>%s'
            '<Active>true</Active><Comments></Comments></ConstraintActivitiesPreferredTimeSlots>'
            % (weight(w), teacher, students_, subject, tag, duration, len(slots), times('Preferred_Time_Slot', slots).replace('<Day>', '<Preferred_Day>')
               .replace('</Day>', '</Preferred_Day>').replace('<Hour>', '<Preferred_Hour>').replace('</Hour>', '</Preferred_Hour>')))


def students_gaps(n, s=None, w=100):
    if s is None:
        return ('<ConstraintStudentsMaxGapsPerWeek>%s<Max_Gaps>%d</Max_Gaps><Active>true</Active><Comments></Comments>'
                '</ConstraintStudentsMaxGapsPerWeek>' % (weight(w), n))
    return ('<ConstraintStudentsSetMaxGapsPerWeek>%s<Max_Gaps>%d</Max_Gaps><Students>%s</Students><Active>true</Active><Comments></Comments>'
            '</ConstraintStudentsSetMaxGapsPerWeek>' % (weight(w), n, s))


def students_early(n, s=None, w=100):
    if s is None:
        return ('<ConstraintStudentsEarlyMaxBeginningsAtSecondHour>%s<Max_Beginnings_At_Second_Hour>%d</Max_Beginnings_At_Second_Hour>'
                '<Active>true</Active><Comments></Comments></ConstraintStudentsEarlyMaxBeginningsAtSecondHour>' % (weight(w), n))
    return ('<ConstraintStudentsSetEarlyMaxBeginningsAtSecondHour>%s<Max_Beginnings_At_Second_Hour>%d</Max_Beginnings_At_Second_Hour>'
            '<Students>%s</Students><Active>true</Active><Comments></Comments></ConstraintStudentsSetEarlyMaxBeginningsAtSecondHour>' % (weight(w), n, s))


def teacher_min(n, t=None, w=100, empty=True):
    e = '<Allow_Empty_Days>%s</Allow_Empty_Days><Active>true</Active><Comments></Comments>' % ('true' if empty else 'false')
    if t is None:
        return '<ConstraintTeachersMinHoursDaily>%s<Minimum_Hours_Daily>%d</Minimum_Hours_Daily>%s</ConstraintTeachersMinHoursDaily>' % (weight(w), n, e)
    return ('<ConstraintTeacherMinHoursDaily>%s<Teacher_Name>%s</Teacher_Name><Minimum_Hours_Daily>%d</Minimum_Hours_Daily>%s'
            '</ConstraintTeacherMinHoursDaily>' % (weight(w), t, n, e))


def students_min(n, s=None, w=100, empty=True):
    e = '<Allow_Empty_Days>%s</Allow_Empty_Days><Active>true</Active><Comments></Comments>' % ('true' if empty else 'false')
    if s is None:
        return '<ConstraintStudentsMinHoursDaily>%s<Minimum_Hours_Daily>%d</Minimum_Hours_Daily>%s</ConstraintStudentsMinHoursDaily>' % (weight(w), n, e)
    return ('<ConstraintStudentsSetMinHoursDaily>%s<Minimum_Hours_Daily>%d</Minimum_Hours_Daily><Students>%s</Students>%s'
            '</ConstraintStudentsSetMinHoursDaily>' % (weight(w), n, s, e))


def max_hours(n, who=None, w=100, students_=False):
    if students_:
        kind, tag = ('StudentsSetMaxHoursDaily', 'Students') if who else ('StudentsMaxHoursDaily', None)
    else:
        kind, tag = ('TeacherMaxHoursDaily', 'Teacher_Name') if who else ('TeachersMaxHoursDaily', None)
    who_xml = '<%s>%s</%s>' % (tag, who, tag) if tag else ''
    return ('<Constraint%s>%s%s<Maximum_Hours_Daily>%d</Maximum_Hours_Daily><Active>true</Active><Comments></Comments></Constraint%s>'
            % (kind, weight(w), who_xml, n, kind))


def max_days(n, who=None, w=100):
    kind, who_xml = ('TeacherMaxDaysPerWeek', '<Teacher>%s</Teacher>' % who) if who else ('TeachersMaxDaysPerWeek', '')
    return ('<Constraint%s>%s%s<Max_Days_Per_Week>%d</Max_Days_Per_Week><Active>true</Active><Comments></Comments></Constraint%s>'
            % (kind, weight(w), who_xml, n, kind))


def together(kind, ids, w=100):
    """`kind` is SameStartingTime, SameStartingHour, SameStartingDay or NotOverlapping."""
    return ('<ConstraintActivities%s>%s<Number_of_Activities>%d</Number_of_Activities>%s<Active>true</Active><Comments></Comments>'
            '</ConstraintActivities%s>' % (kind, weight(w), len(ids), ''.join('<Activity_Id>%d</Activity_Id>' % i for i in ids), kind))


def day_gaps(n, t=None, w=100):
    kind, who = ('TeacherMaxGapsPerDay', '<Teacher_Name>%s</Teacher_Name>' % t) if t else ('TeachersMaxGapsPerDay', '')
    return '<Constraint%s>%s%s<Max_Gaps>%d</Max_Gaps><Active>true</Active><Comments></Comments></Constraint%s>' % (kind, weight(w), who, n, kind)


def max_run(n, who=None, w=100, students_=False):
    return max_hours(n, who, w, students_).replace('MaxHoursDaily', 'MaxHoursContinuously').replace('Maximum_Hours_Daily', 'Maximum_Hours_Continuously')


def follow(first, second, w=100):
    return ('<ConstraintTwoActivitiesConsecutive>%s<First_Activity_Id>%d</First_Activity_Id><Second_Activity_Id>%d</Second_Activity_Id>'
            '<Active>true</Active><Comments></Comments></ConstraintTwoActivitiesConsecutive>' % (weight(w), first, second))


def part_times(number, slots, starts, teacher='', students_='', subject='', duration='', w=100):
    name, one, day = ('Starting_Times', 'Starting_Time', 'Preferred_Starting_') if starts else ('Time_Slots', 'Time_Slot', 'Preferred_')
    return ('<ConstraintSubactivitiesPreferred{4}>{0}<Component_Number>{1}</Component_Number>{2}<Number_of_Preferred_{5}>{3}</Number_of_Preferred_{5}>{6}'
            '<Active>true</Active><Comments></Comments></ConstraintSubactivitiesPreferred{4}>').format(
                weight(w), number, about(teacher, students_, subject) + '<Duration>%s</Duration>' % duration, len(slots), name.replace('_', ''), name,
                re.sub(r'(</?)(Day|Hour)>', r'\1%s\2>' % day, times('Preferred_' + one, slots)))


def about(teacher='', students_='', subject='', tag=''):
    return ('<Teacher_Name>%s</Teacher_Name><Students_Name>%s</Students_Name><Subject_Name>%s</Subject_Name><Activity_Tag_Name>%s</Activity_Tag_Name>'
            % (teacher, students_, subject, tag))


def last(i, w=100):
    return ('<ConstraintActivityEndsStudentsDay>%s<Activity_Id>%d</Activity_Id><Active>true</Active><Comments></Comments>'
            '</ConstraintActivityEndsStudentsDay>' % (weight(w), i))


def all_last(teacher='', students_='', subject='', w=100):
    return ('<ConstraintActivitiesEndStudentsDay>%s%s<Active>true</Active><Comments></Comments></ConstraintActivitiesEndStudentsDay>'
            % (weight(w), about(teacher, students_, subject)))


def min_gaps(ids, n, w=100):
    return ('<ConstraintMinGapsBetweenActivities>%s<Number_of_Activities>%d</Number_of_Activities>%s<MinGaps>%d</MinGaps><Active>true</Active>'
            '<Comments></Comments></ConstraintMinGapsBetweenActivities>' % (weight(w), len(ids), ''.join('<Activity_Id>%d</Activity_Id>' % i for i in ids), n))


def preferred_room(kind, about, rooms, w=100):
    """`about` has the fields before the rooms, as in <Subject>S0</Subject>. One room, or the kind with a list."""
    if isinstance(rooms, str):
        locked = '<Permanently_Locked>false</Permanently_Locked>' if kind == 'ActivityPreferredRoom' else ''
        return ('<Constraint%s>%s%s<Room>%s</Room>%s<Active>true</Active><Comments></Comments></Constraint%s>'
                % (kind, weight(w), about, rooms, locked, kind))
    return ('<Constraint%ss>%s%s<Number_of_Preferred_Rooms>%d</Number_of_Preferred_Rooms>%s<Active>true</Active><Comments></Comments></Constraint%ss>'
            % (kind, weight(w), about, len(rooms), ''.join('<Preferred_Room>%s</Preferred_Room>' % n for n in rooms), kind))


def activity_room(i, rooms, w=100):
    return preferred_room('ActivityPreferredRoom', '<Activity_Id>%d</Activity_Id>' % i, rooms, w)


def students_home(s, rooms, w=100):
    return preferred_room('StudentsSetHomeRoom', '<Students>%s</Students>' % s, rooms, w)


def teacher_home(t, rooms, w=100):
    return preferred_room('TeacherHomeRoom', '<Teacher>%s</Teacher>' % t, rooms, w)


def room_off(room, slots, w=100):
    return ('<ConstraintRoomNotAvailableTimes>%s<Room>%s</Room><Number_of_Not_Available_Times>%d</Number_of_Not_Available_Times>%s'
            '<Active>true</Active><Comments></Comments></ConstraintRoomNotAvailableTimes>' % (weight(w), room, len(slots), times('Not_Available_Time', slots)))


def relation(kind, inner, w=100):
    return '<Constraint%s>%s%s<Active>true</Active><Comments></Comments></Constraint%s>' % (kind, weight(w), inner, kind)


def id_list(ids):
    return '<Number_of_Activities>%d</Number_of_Activities>' % len(ids) + ''.join('<Activity_Id>%d</Activity_Id>' % i for i in ids)


def days_between(ids, n, w=100):
    return relation('MaxDaysBetweenActivities', id_list(ids) + '<MaxDays>%d</MaxDays>' % n, w)


def chain(ids, n, circle=False, w=100):
    return relation('MaxDaysBetweenEachPairOfConsecutiveActivities', id_list(ids) + '<MaxDays>%d</MaxDays><Circular>%s</Circular>'
                    % (n, str(circle).lower()), w)


def span(ids, n, w=100):
    return relation('ActivitiesMaxHourlySpan', id_list(ids) + '<MaxHourlySpan>%d</MaxHourlySpan>' % n, w)


def whole(ids, w=100):
    return relation('ActivitiesOverlapCompletelyOrDoNotOverlap', id_list(ids), w)


def few(kind, ids, w=100):
    """`kind` is TwoActivitiesGrouped, ThreeActivitiesGrouped, TwoActivitiesOrdered or TwoActivitiesOrderedIfSameDay."""
    return relation(kind, ''.join('<%s_Activity_Id>%d</%s_Activity_Id>' % (n, i, n) for n, i in zip(('First', 'Second', 'Third'), ids)), w)


def two_sets(first, second, w=100):
    return relation('TwoSetsOfActivitiesOrdered', ''.join('<%s_Activities_Ids_Set>%s</%s_Activities_Ids_Set>' % (n, id_list(ids), n)
                                                          for n, ids in (('First', first), ('Second', second))), w)


def tags_apart(tags, w=100):
    return relation('ActivityTagsNotOverlapping', '<Number_of_Activity_Tags>%d</Number_of_Activity_Tags>' % len(tags)
                    + ''.join('<Activity_Tag>%s</Activity_Tag>' % t for t in tags), w)


def tagged(act, *tags):
    return act.replace('</Subject>', '</Subject>' + ''.join('<Activity_Tag>%s</Activity_Tag>' % t for t in tags))


def edge(kind, i, w=100):
    """`kind` is ActivityBeginsStudentsDay and the like."""
    return relation(kind, '<Activity_Id>%d</Activity_Id>' % i, w)


def edges(kind, teacher='', students_='', subject='', w=100):
    """`kind` is ActivitiesBeginStudentsDay and the like."""
    return relation(kind, about(teacher, students_, subject).replace('_Name>', '>'), w)


# R4 and R5 have few seats.
ROOMS = ''.join('<Room><Name>R%d</Name><Building></Building><Capacity>%d</Capacity><Virtual>false</Virtual><Comments></Comments></Room>' % (i, n)
                for i, n in enumerate([30, 30, 100, 20, 9, 4]))


def school(acts, time, space=None, years=None, teachers=4, rooms=''):
    years = [('C0', []), ('C1', [('C1a', []), ('C1b', ['C1b1', 'C1b2'])]), ('C2', [])] if years is None else years
    space = [basic_space()] if space is None else space
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1">\n<Mode>Official</Mode>\n<Institution_Name>Example</Institution_Name>\n'
            '<Comments></Comments>\n<Days_List><Number_of_Days>%d</Number_of_Days>%s</Days_List>\n'
            '<Hours_List><Number_of_Hours>%d</Number_of_Hours>%s</Hours_List>\n'
            '<Subjects_List><Subject><Name>S0</Name></Subject><Subject><Name>S1</Name></Subject></Subjects_List>\n'
            '<Activity_Tags_List>%s</Activity_Tags_List>\n'
            '<Teachers_List>%s</Teachers_List>\n<Students_List>%s</Students_List>\n'
            '<Activities_List>%s</Activities_List>\n<Buildings_List></Buildings_List>\n<Rooms_List>%s</Rooms_List>\n'
            '<Time_Constraints_List>%s</Time_Constraints_List>\n<Space_Constraints_List>%s</Space_Constraints_List>\n</fet>\n'
            % (len(DAYS), ''.join('<Day><Name>%s</Name></Day>' % d for d in DAYS), len(HOURS), ''.join('<Hour><Name>%s</Name></Hour>' % h for h in HOURS),
               ''.join('<Activity_Tag><Name>A%d</Name></Activity_Tag>' % t for t in range(4)),
               ''.join('<Teacher><Name>T%d</Name></Teacher>' % t for t in range(teachers)), students(years), ''.join(acts), rooms, ''.join(time), ''.join(space)))


def base_acts():
    return [activity(1, 'T0', 'C0', 1, 3, 1), activity(2, 'T0', 'C0', 1, 3, 1), activity(3, 'T0', 'C0', 1, 3, 1),
            activity(4, 'T1', 'C1', 2), activity(5, 'T2', ['C1a', 'C2']), activity(6, ['T2', 'T3'], 'C1b1'), activity(7, 'T3', 'C1b2', 2)]


def relation_cases(c, own_school, own, with_inactive):
    """Relations between activities and the ends of a day. 99 is inactive, and 60 to 67 have a duration of 1 or 2."""
    two, order, on_day, three = 'TwoActivitiesGrouped', 'TwoActivitiesOrdered', 'TwoActivitiesOrderedIfSameDay', 'ThreeActivitiesGrouped'
    c['apart'] = own_school([days_between([1, 60, 62], 1), days_between([60, 1], 0, 90), chain([1, 2, 3, 60], 1, True), chain([61, 63], 2, w=80),
                             span([60, 61], 3), span([61, 60, 65], 2, 70), whole([61, 63, 65])])
    c['apart-wrong'] = own_school([whole([60, 61]), whole([60, 62])])
    c['apart-inactive'] = own_school([days_between([1, 99], 1), chain([1, 99], 1), span([99, 60], 3), whole([99, 61]), days_between([99, 1, 60], 2),
                                      whole([99, 61, 63])])
    c['whole-weak'] = own_school([whole([61, 63], 95), whole([63, 65], 50)])
    c['few-inactive'] = own_school([few(two, [1, 99]), few(order, [99, 1]), few(on_day, [99, 60]), few(three, [60, 99, 1])])
    c['few-order'] = own_school([few(two, [66, 1]), few(two, [62, 64], 80), few(two, [64, 66], 85), few(two, [63, 1], 79.9), few(three, [65, 67, 60]),
                                 few(order, [67, 61]), few(on_day, [61, 65]), few(two, [1, 66], 90)])
    c['sets-wrong'] = own_school([two_sets([99, 60], [99]), two_sets([99], [60]), two_sets([60, 61], [62, 61, 60])])
    c['sets'] = own_school([two_sets([60, 99, 61], [62, 99]), two_sets([1], [2, 60], 90)])
    marked = [tagged(a, *t) for a, t in zip(own, [('A0',), ('A1',), (), ('A0', 'A1', 'A2'), ('A1', 'A2')] + [()] * len(own))]
    c['tags'] = own_school([tags_apart(['A0', 'A3'], 90)], marked[:3] + own[3:4] + [tagged(own[4], 'A3')] + own[5:])
    c['tags-both'] = own_school([tags_apart(['A0', 'A1', 'A2']), tags_apart(['A1', 'A2'], 50)], marked)
    c['tags-unused'] = own_school([tags_apart(['A0', 'A3']), tags_apart(['A3', 'A1'], 80)], marked)
    c['tags-clash'] = own_school([tags_apart(['A0', 'A3']), together('SameStartingTime', [60, 1])], [tagged(own[0], 'A0')] + own[1:7] + [tagged(own[7], 'A3')] + own[8:])
    ends = ['%sStudentsDay', '%sTeachersDay']
    c['ends'] = own_school([k for e in ends for k in [
        edge('Activity' + e % 'Begins', 60), edge('Activity' + e % 'Ends', 61, 90), edge('Activity' + e % 'BeginsOrEnds', 62, 70),
        edges('Activities' + e % 'Begin', 'T1'), edges('Activities' + e % 'End', students_='C1b', w=95),
        edges('Activities' + e % 'BeginOrEnd', subject='S0', w=60)]])
    c['ends-useless'] = own_school([edges('Activities' + e % k, 'T1', 'C0') for e in ends for k in ('Begin', 'End', 'BeginOrEnd')])
    c['ends-inactive'] = with_inactive([edge('Activity' + e % k, i, 100 - i) for e in ends for k in ('Begins', 'Ends', 'BeginsOrEnds') for i in (3, 2)])


def weekly(kind, fields, who=None, w=100):
    """A limit on days or hours of a week, for a teacher or set or for all."""
    tag = 'Teacher' if kind.startswith('Teacher') else 'Students'
    kind = kind.replace('*', ('' if tag == 'Teacher' else 'Set') if who else ('s' if tag == 'Teacher' else ''))
    return relation(kind, ('<%s>%s</%s>' % (tag, who, tag) if who else '') + fields, w)


def between(start, end, field, most):
    """An interval from an hour up to, but not with, another one. 6 is the end of the day."""
    return '<Interval_Start_Hour>%s</Interval_Start_Hour><Interval_End_Hour>%s</Interval_End_Hour><%s>%d</%s>' % (
        HOURS[start], HOURS[end] if end < 6 else '', field, most, field)


def weekly_cases(c, acts):
    """Limits on the days and hours of a week. Numbers too large for the week never get here, since reading the file refuses or lowers them. T0 to T3 and C0, C1, C1b, C1b2, C2 are teachers and students of the base school."""
    def case(name, time, more=()):
        c[name] = school(acts + list(more), [basic_time()] + time)

    days_in = lambda s, e, n: between(s, e, 'Max_Days_Per_Week', n)
    hours_in = lambda s, e, n: between(s, e, 'Maximum_Hours_Daily', n)
    max_span = lambda n, extra=None: '<Max_Span>%d</Max_Span>' % n + (
        '' if extra is None else '<Allow_One_Day_Exception_of_Plus_One>%s</Allow_One_Day_Exception_of_Plus_One>' % str(extra).lower())
    rest = lambda n, circle: '<Minimum_Resting_Hours>%d</Minimum_Resting_Hours><Circular>%s</Circular>' % (n, str(circle).lower())
    gaps = lambda n: '<Max_Gaps>%d</Max_Gaps>' % n
    least = lambda n: '<Minimum_Days_Per_Week>%d</Minimum_Days_Per_Week>' % n
    T, S = 'Teacher*', 'Students*'
    for kind, inner in (('IntervalMaxDaysPerWeek', days_in), ('MaxHoursDailyInInterval', hours_in)):
        name = 'days-in' if inner is days_in else 'hours-in'
        case(name, [weekly(T + kind, inner(0, 2, 3)), weekly(T + kind, inner(0, 2, 3), 'T1'), weekly(T + kind, inner(4, 6, 1), 'T1'),
                    weekly(S + kind, inner(5, 6, 1)), weekly(S + kind, inner(0, 1, 2), 'C1b'), weekly(S + kind, inner(0, 1, 2), 'C1')])
        case(name + '-weights', [weekly(p + kind, inner(0, 2, 3), who, w) for p, who in ((T, 'T1'), (S, 'C1b')) for who, w in ((None, 95), (who, 90))])
        case(name + '-wrong', [weekly(p + kind, inner(s, e, 3), who) for p, who in ((T, 'T1'), (S, 'C1b')) for who in (None, who) for s, e in ((3, 2), (2, 2), (1, 3))])
    case('span', [weekly(T + 'MaxSpanPerDay', max_span(5, True)), weekly(T + 'MaxSpanPerDay', max_span(5, False), 'T0'),
                  weekly(T + 'MaxSpanPerDay', max_span(4, True), 'T1'), weekly(S + 'MaxSpanPerDay', max_span(5)), weekly(S + 'MaxSpanPerDay', max_span(4), 'C1b')])
    case('span-weights', [weekly(T + 'MaxSpanPerDay', max_span(5, True), w=95), weekly(T + 'MaxSpanPerDay', max_span(5, False), 'T0', 90),
                          weekly(S + 'MaxSpanPerDay', max_span(5), w=80), weekly(S + 'MaxSpanPerDay', max_span(4), 'C1b', 70)])
    case('span-students-weights', [weekly(S + 'MaxSpanPerDay', max_span(5), w=80), weekly(S + 'MaxSpanPerDay', max_span(4), 'C1b', 70)])
    full = [activity(70 + i, 'T2', 'C2') for i in range(9)]
    case('span-slots', [weekly(T + 'MaxSpanPerDay', max_span(1, True), 'T2')], full)
    case('span-slots-days', [weekly(T + 'MaxSpanPerDay', max_span(3, True), 'T2'), max_days(2, 'T2')], full)
    case('span-slots-students', [weekly(S + 'MaxSpanPerDay', max_span(1), 'C2')], full)
    case('rest', [weekly(p + 'MinRestingHours', rest(n, circle), who) for p, one in ((T, 'T1'), (S, 'C1b')) for who, n, circle in
                  ((None, 2, True), (None, 1, False), (one, 3, False), (one, 1, True))])
    case('rest-wrong', [weekly(p + 'MinRestingHours', rest(n, True), who, w) for p, one in ((T, 'T1'), (S, 'C1b')) for who in (None, one) for n, w in ((2, 90), (6, 50))])
    case('rest-students-wrong', [weekly(S + 'MinRestingHours', rest(n, False), who, w) for who in (None, 'C1b') for n, w in ((2, 90), (6, 50))])
    case('gaps-per-day', [weekly(S + 'MaxGapsPerDay', gaps(2)), weekly(S + 'MaxGapsPerDay', gaps(1), 'C1b'), students_gaps(4, 'C1')])
    case('gaps-per-day-weights', [weekly(S + 'MaxGapsPerDay', gaps(2), w=90), weekly(S + 'MaxGapsPerDay', gaps(1), 'C1b')])
    case('gaps-per-day-weights-other', [weekly(S + 'MaxGapsPerDay', gaps(2)), weekly(S + 'MaxGapsPerDay', gaps(1), 'C1b', 80)])
    case('least-days', [weekly(T + 'MinDaysPerWeek', least(1)), weekly(T + 'MinDaysPerWeek', least(2), 'T0'), max_days(2, 'T0')])
    case('least-days-wrong', [weekly(T + 'MinDaysPerWeek', least(2), w=90), weekly(T + 'MinDaysPerWeek', least(5)), weekly(T + 'MinDaysPerWeek', least(3), 'T0', 95),
                              weekly(T + 'MinDaysPerWeek', least(4), 'T1', 80)])
    case('least-days-hours', [weekly(T + 'MinDaysPerWeek', least(4), 'T0'), teacher_min(3, 'T0'), max_days(2, 'T0'), weekly(T + 'MinDaysPerWeek', least(2), 'T1'),
                              teacher_off('T1', [(d, h) for d in range(4) for h in range(6)])])
    case('least-days-free', [weekly(T + 'MinDaysPerWeek', least(3), 'T0'), teacher_min(1, 'T0'), teacher_off('T0', [(d, h) for d in range(3) for h in range(6)])])
    case('no-two-days', [weekly(T + 'NoTwoConsecutiveDays', '', 'T0'), weekly(T + 'NoTwoConsecutiveDays', '', 'T1')])
    case('no-two-days-weights', [weekly(T + 'NoTwoConsecutiveDays', '', 'T0', 95), weekly(T + 'NoTwoConsecutiveDays', '', w=90)])


def tag(name, field='Activity_Tag'):
    return '<%s>%s</%s>' % (field, name, field)


def tag_cases(c):
    """Limits on activities with a tag. All of T1, C1 and C1b have A0, T2 and C2 have A0 and A1, and the split activity of T0 and C0 has A2."""
    acts = base_acts()
    acts = [tagged(a, *names) for a, names in zip(acts, (['A2'], ['A2'], ['A2'], ['A0'], ['A1'], ['A0', 'A3'], ['A0']))]
    more = [tagged(activity(70 + i, 'T2', 'C2'), 'A0') for i in range(4)] + [tagged(activity(80, 'T1', 'C1b1', 3), 'A1', 'A2')]

    def case(name, time, of=acts + more):
        c[name] = school(of, [basic_time()] + time)

    def most(kind, n, a, who=None, w=100):
        """The set's number comes before its name."""
        field = 'Maximum_Hours_' + kind[8:]
        number = '<%s>%d</%s>' % (field, n, field)
        kind = 'ActivityTag' + kind
        if who and not who.startswith('T'):
            return relation('StudentsSet' + kind, number + '<Students>%s</Students>' % who + tag(a), w)
        if who:
            return relation('Teacher' + kind, '<Teacher>%s</Teacher>' % who + tag(a) + number, w)
        return relation(kind_of_all[0] + kind, tag(a) + number, w)

    least = lambda a, n, days: tag(a) + '<Minimum_Hours_Daily>%d</Minimum_Hours_Daily><Minimum_Days_With_Tag>%d</Minimum_Days_With_Tag>' % (n, days)
    pair = lambda a, b, n: tag(a, 'First_Activity_Tag') + tag(b, 'Second_Activity_Tag') + '<MinGaps>%d</MinGaps>' % n
    gaps = lambda a, n: tag(a) + '<MinGaps>%d</MinGaps>' % n
    sets = lambda names, n: '<Number_of_Activity_Tags>%d</Number_of_Activity_Tags>' % len(names) + ''.join(tag(a) for a in names) + (
        '<Maximum_Allowed_Activity_Tags>%d</Maximum_Allowed_Activity_Tags>' % n)
    changes = lambda per, n: '<Max_Activity_Tag_Changes_Per_%s>%d</Max_Activity_Tag_Changes_Per_%s>' % (per, n, per)
    people = (('Teacher*', None), ('Teacher*', 'T1'), ('Students*', None), ('Students*', 'C1b'))
    kind_of_all = ['Teachers']
    T, S = 'Teacher*', 'Students*'
    for kind in ('MaxHoursDaily', 'MaxHoursContinuously'):
        name = 'tag-' + kind[8:].lower()
        kind_of_all[0] = 'Teachers'
        some = [most(kind, 3, 'A0', 'T1'), most(kind, 4, 'A1', 'C1', 95), most(kind, 5, 'A0', None), most(kind, 6, 'A3', 'C2')]
        kind_of_all[0] = 'Students'
        some += [most(kind, 5, 'A1', None, 90), most(kind, 3, 'A1', 'T1')]
        case(name, some)
        for who, a in (('T1', 'A1'), ('C1b', 'A1')):
            case('%s-many-%s' % (name, who), [most(kind, n, a, who, w) for n, w in ((3, 50), (4, 60), (5, 70), (6, 80))])
            case('%s-two-%s' % (name, who), [most(kind, n, a, who, w) for n, w in ((4, 90), (5, 100), (3, 40), (3, 95), (6, 100))])
            case('%s-long-%s' % (name, who), [most(kind, 2, a, who), most(kind, 1, 'A2', who, 90), most(kind, 1, 'A0', who)])
        for whole in ('Teachers', 'Students'):
            kind_of_all[0] = whole
            case('%s-long-%s' % (name, whole.lower()), [most(kind, 1, 'A0'), most(kind, 2, 'A2')])
            case('%s-many-%s' % (name, whole.lower()), [most(kind, n, 'A0', None, w) for n, w in ((3, 50), (4, 60), (5, 70), (6, 80))])
    full = acts + [tagged(activity(70 + i, 'T2', 'C2'), 'A0') for i in range(9)]
    case('tag-daily-slots', [most('MaxHoursDaily', 1, 'A0', 'T2'), most('MaxHoursDaily', 1, 'A0', 'C2')], full)
    case('tag-daily-slots-90', [most('MaxHoursDaily', 1, 'A0', 'T2', 90), most('MaxHoursDaily', 1, 'A0', 'C2', 90)], full)
    case('tag-min', [weekly(S + 'ActivityTagMinHoursDaily', least('A0', 1, 0)), weekly(T + 'ActivityTagMinHoursDaily', least('A2', 1, 3), 'T0'),
                     weekly(S + 'ActivityTagMinHoursDaily', least('A2', 1, 2), 'C0'), weekly(T + 'ActivityTagMinHoursDaily', least('A0', 1, 1))])
    case('tag-min-weights', [weekly(p + 'ActivityTagMinHoursDaily', least('A0', 1, 0), who, 95) for p, who in people])
    case('tag-min-short', [weekly(p + 'ActivityTagMinHoursDaily', least('A0', n, days), who) for p, who in people for n, days in ((3, 0), (2, 2), (3, 4))])
    case('tag-min-above-max', [weekly(p + 'ActivityTagMinHoursDaily', least('A0', 3, 0), who) for p, who in ((T, 'T2'), (S, 'C2'))]
         + [most('MaxHoursDaily', 2, 'A0', who, 50) for who in ('T2', 'C2')])
    case('tag-ordered', [weekly(p + 'MinGapsBetweenOrderedPairOfActivityTags', pair('A0', 'A1', 2), who) for p, who in people])
    case('tag-ordered-weights', [weekly(p + 'MinGapsBetweenOrderedPairOfActivityTags', pair('A0', 'A1', 2), who, 90) for p, who in people])
    case('tag-ordered-both', [weekly(p + 'MinGapsBetweenOrderedPairOfActivityTags', pair('A2', 'A1', 1), who) for p, who in people])
    case('tag-ordered-same', [weekly(p + 'MinGapsBetweenOrderedPairOfActivityTags', pair('A0', 'A0', 1), who) for p, who in people])
    case('tag-same', [weekly(p + 'MinGapsBetweenActivityTag', gaps('A0', 2), who) for p, who in people])
    case('tag-same-weights', [weekly(p + 'MinGapsBetweenActivityTag', gaps('A0', 2), who, 90) for p, who in people])
    case('tag-sets', [weekly(p + 'MaxActivityTagsPerDayFromSet', sets(['A1', 'A0'], 1), who) for p, who in people])
    case('tag-sets-weights', [weekly(p + 'MaxActivityTagsPerDayFromSet', sets(['A1', 'A0'], 1), who, 90) for p, who in people])
    case('tag-sets-both', [weekly(p + 'MaxActivityTagsPerDayFromSet', sets(['A2', 'A0', 'A1'], 2), who) for p, who in people])
    for per in ('Day', 'Week'):
        case('tag-changes-' + per.lower(), [weekly(p + 'MaxActivityTagChangesPer' + per, changes(per, n), who) for p, who in people for n in (3, 2, 4)])
        case('tag-changes-weights-' + per.lower(), [weekly(p + 'MaxActivityTagChangesPer' + per, changes(per, 2), who, 90) for p, who in people])


def slot(field, at):
    return '<%s><Day>%s</Day><Hour>%s</Hour></%s>' % (field, DAYS[at[0]], HOURS[at[1]], field)


def slot_list(some, field='Selected_Time_Slot'):
    count = 'Number_of_' + field.replace('Time_Slot', 'Time_Slots')
    return '<%s>%d</%s>' % (count, len(some), count) + ''.join(slot(field, at) for at in some)


def slot_cases(c):
    """Constraints about chosen slots: the weights, what is wrong with the slots, and numbers that are too large for them."""
    acts = [tagged(a, *names) for a, names in zip(base_acts(), (['A2'], ['A2'], ['A2'], ['A0'], ['A1'], ['A0', 'A3'], ['A0']))]
    ids = [int(re.search('<Id>(.*?)</Id>', a).group(1)) for a in acts]
    people = (('Teacher*', None), ('Teacher*', 'T1'), ('Students*', None), ('Students*', 'C1b'))
    day = lambda d: [(d, h) for h in range(6)]
    number = lambda field, n: '<%s>%d</%s>' % (field, n, field)
    pair = lambda one, two: slot('First_Time_Slot', one) + slot('Second_Time_Slot', two)
    two = lambda one, other: slot_list(one, 'Selected_Time_Slot_in_First_Set') + slot_list(other, 'Selected_Time_Slot_in_Second_Set')
    sets = lambda n, some: number('Maximum_Number_of_Occupied_Sets', n) + number('Number_of_Selected_Sets_of_Time_Slots', len(some)) + ''.join(
        '<Selected_Set_of_Time_Slots>%s</Selected_Set_of_Time_Slots>' % slot_list(one) for one in some)
    gaps = lambda n, some: number('Max_Single_Gaps', n) + slot_list(some)

    def case(name, time):
        c['slot-' + name] = school(acts + [activity(99, 'T1', 'C1', active=False)], [basic_time()] + time)

    def all_of(kind, inner, w=100, own=ids):
        out = [weekly((p + kind).replace('VERB', 'Occupies' if who else 'Occupy'), inner, who, w) for p, who in people]
        return out + ([relation('Activities' + kind.replace('VERB', 'Occupy'), id_list(own) + inner, w)] if own else [])

    kinds = (('PairOfMutuallyExclusiveTimeSlots', pair((0, 0), (1, 1)), ids), ('PairOfMutuallyExclusiveSetsOfTimeSlots', two(day(0), day(1)), ids),
             ('VERBMaxSetsOfTimeSlotsFromSelection', sets(1, [day(0), day(2)]), ids),
             ('MaxSingleGapsInSelectedTimeSlots', gaps(1, day(3)), None), ('MaxSingleEarlyGaps', number('Max_Single_Gaps', 1), None))
    for i, (kind, inner, own) in enumerate(kinds):
        case('people-%d' % i, all_of(kind, inner, own=own))
        case('people-weights-%d' % i, all_of(kind, inner, 90, own))
    case('pair-same', all_of(kinds[0][0], pair((2, 2), (2, 2))))
    case('two-meet', all_of(kinds[1][0], two(day(0), [(1, 1), (0, 5)])))
    case('two-empty', all_of(kinds[1][0], two([], day(0))) + all_of(kinds[1][0], two(day(0), [])))
    case('sets-meet', all_of(kinds[2][0], sets(2, [day(0), day(1), [(3, 3), (1, 2)], [(1, 2)]])))
    case('sets-few', all_of(kinds[2][0], sets(1, [day(0)])))
    case('sets-empty', all_of(kinds[2][0], sets(2, [day(0), [], []])))
    case('gaps-none', all_of(kinds[3][0], gaps(1, []), own=None))
    fields = (('MaxSimultaneousInSelectedTimeSlots', 'Max_Number_of_Simultaneous_Activities', 2, ''),
              ('OccupyMaxTimeSlotsFromSelection', 'Max_Number_of_Occupied_Time_Slots', 3, ''),
              ('MaxTotalNumberOfStudentsInSelectedTimeSlots', 'Max_Total_Number_of_Students', 60, ''),
              ('OccupyMinTimeSlotsFromSelection', 'Min_Number_of_Occupied_Time_Slots', 2, ''),
              ('MinSimultaneousInSelectedTimeSlots', 'Min_Number_of_Simultaneous_Activities', 1, '<Allow_Empty_Slots>true</Allow_Empty_Slots>'),
              ('MinSimultaneousInSelectedTimeSlots', 'Min_Number_of_Simultaneous_Activities', 1, '<Allow_Empty_Slots>false</Allow_Empty_Slots>'))
    some = lambda i, n, at, own=ids, w=100: relation('Activities' + fields[i][0], id_list(own) + slot_list(at) + number(fields[i][1], n) + fields[i][3], w)
    tags = lambda names, n, at, own=ids, w=100: relation('ActivitiesMaxActivityTagsFromSetInSelectedTimeSlots', id_list(own) + '<Number_of_Activity_Tags>%d'
                                                         '</Number_of_Activity_Tags>' % len(names) + ''.join(tag(a) for a in names)
                                                         + number('Maximum_Allowed_Activity_Tags', n) + slot_list(at), w)
    for i in range(6):
        case('some-%d' % i, [some(i, fields[i][2], [(0, 0), (1, 1)]), some(i, fields[i][2], day(2), ids[2:5])])
        case('some-weight-%d' % i, [some(i, fields[i][2], [(0, 0), (1, 1)], w=95), some(i, fields[i][2], day(2), ids[2:5], 50)])
        case('some-empty-%d' % i, [some(i, 0, [])])
        case('some-inactive-%d' % i, [some(i, 1, day(0), [99])])
    case('fill-many', [some(3, 5, day(0)[:3]), some(3, 6, day(0), ids[:2])])
    case('least-many', [some(4, 40, day(0)), some(5, 9, day(1)), some(5, 1, day(2), ids[:2])])
    case('tags', [tags(['A0', 'A1', 'A2'], 2, day(1))])
    case('tags-weight', [tags(['A0', 'A1', 'A2'], 2, day(1), w=80)])
    case('tags-none', [tags(['A1', 'A2'], 1, day(1)), tags(['A1', 'A2'], 1, day(1), ids[4:5])])
    case('tags-many', [tags(['A0', 'A3', 'A1', 'A2'], 1, day(1))])
    case('tags-empty', [tags(['A0', 'A1', 'A2'], 1, [])])


def place_cases(c):
    """Constraints about rooms and buildings: the weights, who and what they name, and more than fits in the rooms."""
    acts = [tagged(a, *names) for a, names in zip(base_acts(), (['A2'], ['A2'], ['A2'], ['A0'], ['A1'], ['A0', 'A3'], ['A0']))]
    ids = [int(re.search('<Id>(.*?)</Id>', a).group(1)) for a in acts]
    houses = '<Buildings_List>%s</Buildings_List>' % ''.join('<Building><Name>H%d</Name><Comments></Comments></Building>' % b for b in range(3))
    number = lambda field, n: '<%s>%d</%s>' % (field, n, field)
    in_room = lambda r: '<Room>%s</Room>' % r
    keep = lambda flag: '<Keep_Same_Room_In_A_Building>%s</Keep_Same_Room_In_A_Building>' % str(flag).lower()

    def case(name, space, time=(), of=acts, own='001122'):
        """`own` gives the building of each room, `-` for none."""
        rooms = ROOMS
        for r, house in enumerate(own):
            if house != '-':
                rooms = rooms.replace('<Name>R%d</Name><Building></Building>' % r, '<Name>R%d</Name><Building>H%s</Building>' % (r, house))
        c['place-' + name] = school(of + [activity(99, 'T1', 'C1', active=False)], [basic_time()] + list(time), [basic_space()] + space,
                                    rooms=rooms).replace('<Buildings_List></Buildings_List>', houses)

    for what in ('Building', 'Room'):
        fields = {'Max%sChangesPerWeek': number('Max_%s_Changes_Per_Week' % what, 3), 'Max%sChangesPerDay': number('Max_%s_Changes_Per_Day' % what, 2),
                  'Max%sChangesPerDayInInterval': between(1, 4, 'Max_%s_Changes_Per_Day' % what, 1),
                  'MinGapsBetween%sChanges': number('Min_Gaps_Between_%s_Changes' % what, 1)}
        for i, (name, inner) in enumerate(fields.items()):
            for w in (100, 95):
                case('%s-%d-%d' % (what.lower(), i, w), [
                    relation(whose + name % what, ('<%s>%s</%s>' % (tag, who, tag) if who else '') + inner, w)
                    for whose, tag, who in (('Teacher', 'Teacher', 'T1'), ('Teachers', '', ''), ('StudentsSet', 'Students', 'C1b'), ('Students', '', ''))])
    different = lambda n, own=ids, w=100: relation('ActivitiesOccupyMaxDifferentRooms', id_list(own) + number('Max_Number_of_Different_Rooms', n), w)
    follow_on = lambda own=ids, w=100: relation('ActivitiesSameRoomIfConsecutive', id_list(own), w)
    for w in (100, 60):
        case('different-%d' % w, [different(2, w=w), different(1, ids[2:5], w)])
        case('same-%d' % w, [follow_on(w=w), follow_on(ids[1:3], w)])
        off = lambda t, r, at: relation('TeacherRoomNotAvailableTimes', '<Teacher>%s</Teacher>' % t + in_room(r) + number(
            'Number_of_Not_Available_Times', len(at)) + times('Not_Available_Time', at), w)
        case('off-%d' % w, [off('T0', 'R1', [(0, 0), (1, 1)]), off('T0', 'R1', [(0, 0)]), off('T1', 'R0', [])])
        most = lambda n, r=None, same=False: relation('RoomMaxActivitiesPerTeacher' if r else 'RoomsMaxActivitiesPerTeacher', (
            in_room(r) if r else '') + number('Max_Activities_Per_Teacher', n) + keep(same), w)
        case('most-%d' % w, [most(3), most(2, 'R1', True), most(4, 'R1'), most(2, 'R2')])
        case('most-all-%d' % w, [most(2)])
        own = lambda t, r, n, same=False: relation('TeacherMaxActivitiesInRoom', '<Teacher>%s</Teacher>' % t + in_room(r) + number(
            'Max_Activities_In_Room', n) + keep(same), w)
        case('own-%d' % w, [own('T0', 'R0', 2), own('T0', 'R0', 1, True), own('T1', 'R3', 3, True)])
        for per in ('Day', 'Week'):
            tags = lambda names, n, r=None: relation(('Room' if r else 'Rooms') + 'MaxActivityTagsPer%sFromSet' % per, (in_room(r) if r else '') + number(
                'Number_of_Activity_Tags', len(names)) + ''.join(tag(a) for a in names) + number('Maximum_Allowed_Activity_Tags', n), w)
            case('tags-%s-%d' % (per, w), [tags(['A0', 'A1', 'A2'], 2), tags(['A2', 'A0'], 1, 'R1')])
            case('tags-many-%s-%d' % (per, w), [tags(['A0', 'A3', 'A1'], 1), tags(['A3', 'A0'], 1, 'R1')])
    case('inactive', [different(1, [99, ids[0]]), different(1, [99, ids[0], ids[1]]), follow_on([99, ids[0]]), follow_on([99, ids[0], ids[1]])])

    least = lambda n, b=None, w=100: relation('BuildingMinActivitiesInEachAvailableTimeSlot' if b else 'BuildingsMinActivitiesInEachAvailableTimeSlot', (
        '<Building>%s</Building>' % b if b else '') + number('Min_Activities', n), w)
    roomy = [activity_room(i, ['R%d' % r for r in range(4)]) for i in ids]
    slots = [(d, h) for d in range(len(DAYS)) for h in range(len(HOURS))]
    shut = lambda some, open_, w=100: [room_off('R%d' % r, [at for at in slots if at not in open_], w) for r in some]
    three = [(0, 0), (1, 1), (2, 2)]
    case('least', roomy + shut([0, 1], three) + [least(1, 'H0')])
    case('least-weights', roomy + shut([0, 1], three) + [least(1, 'H0', 90), least(1, 'H0', 80), least(1, w=70)])
    case('least-hours', roomy + [least(1, 'H0'), least(2, 'H1')])
    case('least-hours-all', roomy + [least(1)])
    case('least-in-all', [activity_room(i, ['R1', 'R2']) for i in ids] + shut([0, 1], three + [(3, 3), (4, 4)]) + shut([2, 3], three + [(3, 3), (4, 4)])
         + [least(1, 'H0'), least(1, 'H1')])
    case('least-no-house', roomy + shut([0, 1], three) + [least(1, 'H0')], own='0-11-2')
    case('least-no-rooms', roomy[1:] + [activity_room(ids[0], ['R0', 'R1'], 99)] + shut([0, 1], three) + [least(1, 'H0')])
    case('least-no-wish', shut([0, 1], three) + [least(1, 'H0')])
    case('least-few-rooms', roomy + shut([0, 1], three[:2]) + [least(3, 'H0')])
    case('least-few-open', roomy + shut([0], three[:2]) + shut([1], three[1:]) + [least(2, 'H0')])
    case('least-weak-shut', roomy + shut([0, 1], three, 99) + [least(1, 'H0')])
    case('least-breaks', roomy + [least(1, 'H0')], [breaks([at for at in slots if at not in three])])
    case('least-order', roomy + shut([0, 1], three) + [least(1, 'H0'), activity_room(ids[1], ['R2']), activity_room(ids[2], 'R4')])


def virtual_cases(c):
    """Virtual rooms: their sets, constraints that they can't have, and the real rooms that an activity should have."""
    acts = [tagged(a, 'A%d' % (i % 3)) for i, a in enumerate(base_acts())]
    number = lambda field, n: '<%s>%d</%s>' % (field, n, field)
    in_room = lambda r: '<Room>%s</Room>' % r
    keep = '<Keep_Same_Room_In_A_Building>true</Keep_Same_Room_In_A_Building>'
    houses = '<Buildings_List><Building><Name>H0</Name><Comments></Comments></Building></Buildings_List>'
    good = {'R0': ['R2 R3', 'R3 R4'], 'R1': ['R4', 'R2', 'R3 R4 R2']}

    def case(name, sets, space=(), time=(), house=None):
        """`sets` gives the virtual rooms their sets, each as names with spaces."""
        rooms = ROOMS
        for room, own in sets.items():
            old = rooms[rooms.index('<Room><Name>%s<' % room):]
            old = old[:old.index('</Room>')]
            rooms = rooms.replace(old, old.replace('<Virtual>false</Virtual>', '<Virtual>true</Virtual>' + number('Number_of_Sets_of_Real_Rooms', len(own)) + ''.join(
                '<Set_of_Real_Rooms>%s%s</Set_of_Real_Rooms>' % (number('Number_of_Real_Rooms', len(one.split())), ''.join(
                    '<Real_Room>%s</Real_Room>' % r for r in one.split())) for one in own)))
        if house:
            rooms = rooms.replace('<Name>%s</Name><Building></Building>' % house, '<Name>%s</Name><Building>H0</Building>' % house)
        c['virtual-' + name] = school(acts, [basic_time()] + list(time), [basic_space()] + list(space), rooms=rooms).replace(
            '<Buildings_List></Buildings_List>', houses)

    some = [activity_room(1, 'R0'), activity_room(4, ['R1', 'R2']), activity_room(5, ['R0', 'R1'], 90)]
    case('good', good, some)
    case('unused', good)
    case('no-sets', {'R0': []}, some)
    case('one-set', {'R0': good['R0'], 'R1': ['R2 R3']}, some)
    case('empty-set', {'R1': ['R2', '', 'R3']}, some)
    case('double', {'R1': ['R2', 'R3 R2 R3 R2 R4 R2']}, some)
    case('unknown', {'R1': ['R2', 'R3 R9']}, some)
    case('in-virtual', {'R0': ['R2', 'R1 R3'], 'R1': ['R2', 'R0']}, some)

    day = '<Selected_Time_Slot_in_%s_Set><Day>Mon</Day><Hour>P%d</Hour></Selected_Time_Slot_in_%s_Set>'
    pick = lambda which, h: number('Number_of_Selected_Time_Slots_in_%s_Set' % which, 1) + day % (which, h, which)
    at = lambda which, h: '<%s_Time_Slot><Day>Mon</Day><Hour>P%d</Hour></%s_Time_Slot>' % (which, h, which)
    one = lambda h: '<Selected_Set_of_Time_Slots>%s%s</Selected_Set_of_Time_Slots>' % (number('Number_of_Selected_Time_Slots', 1), times('Selected_Time_Slot', [(0, h)]))
    tags = number('Number_of_Activity_Tags', 2) + tag('A0') + tag('A1') + number('Maximum_Allowed_Activity_Tags', 1)
    kinds = {
        'pair': ('PairOfMutuallyExclusiveTimeSlots', at('First', 1) + at('Second', 2)),
        'two': ('PairOfMutuallyExclusiveSetsOfTimeSlots', pick('First', 1) + pick('Second', 2)),
        'sets': ('MaxSetsOfTimeSlotsFromSelection', number('Maximum_Number_of_Occupied_Sets', 1) + number('Number_of_Selected_Sets_of_Time_Slots', 2) + one(0) + one(1)),
        'tags-day': ('MaxActivityTagsPerDayFromSet', tags),
        'tags-week': ('MaxActivityTagsPerWeekFromSet', tags),
        'most': ('MaxActivitiesPerTeacher', number('Max_Activities_Per_Teacher', 2) + keep),
    }
    for name, (kind, inner) in kinds.items():
        verb = {'sets': ('Occupies', 'Occupy')}.get(name, ('', ''))
        in_one = lambda r: relation('Room' + verb[0] + kind, in_room(r) + inner)
        case(name + '-virtual', good, some + [in_one('R0'), in_one('R0'), in_one('R1')])
        case(name + '-real', good, some + [in_one('R3'), in_one('R3'), in_one('R4')])
        case(name + '-other', good, some + [in_one('R5')])
        case(name + '-all', good, some + [relation('Rooms' + verb[1] + kind, inner)])
        case(name + '-unused', good, [in_one('R0'), in_one('R3')])
    teacher = '<Teacher>T0</Teacher>'
    for r in ('R0', 'R3', 'R5'):
        case('own-' + r, good, some + [relation('TeacherMaxActivitiesInRoom', teacher + in_room(r) + number('Max_Activities_In_Room', 2) + keep)])
        case('off-' + r, good, some + [relation('TeacherRoomNotAvailableTimes', teacher + in_room(r) + number(
            'Number_of_Not_Available_Times', 1) + times('Not_Available_Time', [(0, 0)]))])
        case('least-' + r, good, some + [relation('BuildingMinActivitiesInEachAvailableTimeSlot', '<Building>H0</Building>' + number('Min_Activities', 1))], house=r)

    def real(act, room, own, w=100):
        return activity_room(act, room, w).replace('</Room>', '</Room>' + number('Number_of_Real_Rooms', len(own.split())) + ''.join(
            '<Real_Room>%s</Real_Room>' % r for r in own.split()))
    case('real', good, [real(1, 'R0', 'R4 R2'), real(4, 'R1', 'R3 R2 R4')])
    case('real-in-time', good, [real(1, 'R0', 'R4 R2'), real(4, 'R1', 'R3 R2 R4')], [preferred_start(1, 1, 1, 100)])
    case('real-all-in-time', good, [real(1, 'R0', 'R4 R2'), real(4, 'R1', 'R3 R2 R4')], [preferred_start(1, 1, 1, 100), preferred_start(4, 1, 2, 100)])
    case('real-not-virtual', good, [real(1, 'R5', 'R4 R2')])
    case('real-not-virtual-weak', good, [real(1, 'R5', 'R4 R2', 50)])
    # That a virtual room is in the list, or that a constraint is there twice, the reader says already.
    case('real-few', good, [real(1, 'R1', 'R4 R2'), real(4, 'R0', 'R3')])
    case('real-weak', good, [real(1, 'R0', 'R4 R2', 95), real(4, 'R1', 'R4 R2', 95)])
    case('real-twice', good, [real(1, 'R0', 'R4 R2'), real(1, 'R0', 'R2 R3')])
    case('real-two-virtual', good, [real(1, 'R0', 'R4 R2'), real(1, 'R1', 'R2 R4 R3')])
    case('real-off', good, [real(1, 'R0', 'R4 R2'), room_off('R4', [(d, h) for d in range(5) for h in range(6)])])

    week = [(d, h) for d in range(5) for h in range(6)]
    case('off', good, some + [room_off('R2', week[:9]), room_off('R3', week[6:12]), room_off('R4', week[3:20], 80), room_off('R0', week[25:]), room_off('R1', week[25:], 79)])
    case('off-whole-set', good, some + [room_off('R2', week), room_off('R3', week)])
    case('small', {'R5': ['R2', 'R3']}, [activity_room(4, 'R5'), activity_room(5, ['R5', 'R4'])])
    case('home', good, [students_home('C0', 'R0'), teacher_home('T1', ['R1', 'R3'], 80)])


def order_cases(c):
    """Grouping in the initial order, and activities with no allowed time."""
    acts = base_acts() + [activity(8, 'T0', 'C2', 1, 2, 8), activity(9, 'T0', 'C2', 1, 2, 8), activity(99, 'T1', 'C1', active=False)]

    def case(name, items, time=(), space=()):
        options = '<Timetable_Generation_Options_List>%s</Timetable_Generation_Options_List>' % ''.join(
            '<GroupActivitiesInInitialOrder>%s<Active>%s</Active><Comments></Comments></GroupActivitiesInInitialOrder>'
            % (id_list(own), 'true' if active else 'false') for own, active in items)
        c['order-' + name] = school(acts, [basic_time()] + list(time), [basic_space()] + list(space), rooms=ROOMS).replace(
            '\n</fet>', '\n' + options + '\n</fet>')

    case('one', [([1, 4, 7], True)])
    case('two', [([5, 9], True), ([4, 2, 8], True)])
    case('inactive', [([5, 9], False), ([4, 2], True)])
    case('all-inactive', [([5, 9], False)])
    case('few', [([5, 99], True), ([4, 2], True), ([99, 9], True)])
    case('twice', [([5, 9], True), ([4, 9, 5], True)])
    case('twice-inactive', [([5, 9], False), ([4, 9, 5], True)])
    fixed = [preferred_start(1, 0, 0, 100), preferred_start(2, 0, 1, 100), preferred_start(8, 1, 1, 100), preferred_start(9, 1, 2, 100)]
    for w in (95, 60, 0.005, 33.333333):
        case('broken-%s' % w, [([1, 4], True), ([2, 9], True)], fixed + [min_days([1, 2, 3], 1, w), min_days([1, 2], 2, 50), min_days([8, 9], 1, w)])
    case('fixed', [([5, 9], True), ([8, 4, 2], True), ([1, 6], True)], fixed, [activity_room(8, 'R0'), activity_room(1, 'R1'), activity_room(5, ['R1', 'R2'])])
    case('fixed-together', [([5, 1], True), ([8, 4], True)], fixed + [together('SameStartingTime', [1, 6]), together('SameStartingTime', [8, 4], 85)],
         [activity_room(8, 'R0')])
    at = lambda i, slots: relation('ActivityPreferredTimeSlots', '<Activity_Id>%d</Activity_Id>' % i + '<Number_of_Preferred_Time_Slots>%d</Number_of_Preferred_Time_Slots>' % len(slots)
                                   + times('Preferred_Time_Slot', slots))
    on_day = lambda i, day, w=100, active=True: relation('ActivityPreferredDay', '<Activity_Id>%d</Activity_Id><Day>%s</Day>' % (i, DAYS[day]), w).replace('<Active>true', '<Active>true' if active else '<Active>false')
    case('day', [], [on_day(1, 2), on_day(2, 0, 33.3), on_day(5, 1, 100, False), on_day(99, 1), on_day(8, 1), on_day(9, 1, 50)])
    case('no-slot', [([5, 1], True)], [at(4, [(0, 0)]), preferred_start(4, 1, 1, 100), at(2, [(0, 0)]), at(2, [(2, 2), (3, 3)]), at(9, [(1, 1)])])
    c['no-slot'] = school(acts, [basic_time(), at(4, [(0, 0)]), preferred_start(4, 1, 1, 100)])


def mode_cases(c):
    """The modes for block planning and for terms, and constraints of one in the other."""
    acts = base_acts() + [activity(8, 'T1', 'C2'), activity(9, 'T3', 'C2'), activity(10, 'T2', 'C2', 2), activity(99, 'T1', 'C1', active=False)]
    one = lambda tag, n: '<%s>%s</%s>' % (tag, n, tag)

    def blocks(name, time, of=acts, space=None):
        c['blocks-' + name] = school(of, [basic_time()] + time, space, rooms=ROOMS).replace('>Official<', '>Block_Planning<')

    def terms(name, time, of=acts, count=5, length=1):
        c['terms-' + name] = school(of, [basic_time()] + time).replace('>Official<', '>Terms<').replace(
            '<Days_List>', one('Number_of_Terms', count) + one('Number_of_Days_Per_Term', length) + '<Days_List>')

    def total(ids, some, n, w=100):
        return relation('MaxTotalActivitiesFromSetInSelectedTimeSlots', id_list(ids) + slot_list(some) + one('Max_Total_Number_of_Activities', n), w)

    def far(ids, n, w=100):
        return relation('MaxGapsBetweenActivities', id_list(ids) + one('MaxGaps', n), w)

    def sections(first, second, off=(), w=100):
        return relation('TwoSetsOfActivitiesSameSections', ''.join('<%s_Activities_Ids_Set>%s</%s_Activities_Ids_Set>' % (n, id_list(i), n) for n, i in (
            ('First', first), ('Second', second))) + slot_list(off, 'Exception_Time_Slot'), w)

    def between(ids, n, w=100):
        return relation('MaxTermsBetweenActivities', id_list(ids) + one('MaxTerms', n), w)

    def most(ids, n, w=100):
        return relation('ActivitiesMaxInATerm', id_list(ids) + one('Max_Number_of_Activities_in_A_Term', n), w)

    def least(ids, n, empty=True, w=100):
        return relation('ActivitiesMinInATerm', id_list(ids) + one('Min_Number_of_Activities_in_A_Term', n) + one('Allow_Empty_Terms', str(empty).lower()), w)

    def occupy(ids, n, w=100):
        return relation('ActivitiesOccupyMaxTerms', id_list(ids) + one('Max_Number_of_Occupied_Terms', n), w)

    def hours(n, who=None, w=100):
        return relation('TeacherMaxHoursPerTerm' if who else 'TeachersMaxHoursPerTerm', (one('Teacher', who) if who else '') + one('Max_Hours_Per_Term', n), w)

    some = [(0, 0), (1, 0), (2, 3), (4, 5)]
    blocks('plain', [])
    blocks('hours', [], acts + [activity(20 + i, 'T%d' % (i % 4), 'C2') for i in range(4)])
    blocks('students-off', [students_off('C0', [(d, h) for d in range(5) for h in range(2)]), students_off('C1', [(d, h) for d in range(4) for h in range(6)])])
    blocks('min-days', [min_days([1, 2, 3], 1), min_days([8, 9], 2, 100)])
    blocks('other-mode', [between([1, 2], 1), most([1, 2], 1), real_days_inactive()])
    blocks('total', [total([1, 2, 5, 99], some, 1), total([4, 5], some[:1], 0), total([2, 99], some, 2)])
    blocks('total-weights', [total([1, 2, 5], some, 1, 95), total([4, 5], some[:1], 0, 50)])
    blocks('gaps', [far([1, 2, 4], 2), far([4, 1, 5], 0, 90), far([5, 99], 1), far([5, 6], 3, 40)])
    blocks('gaps-twice', [far([1, 2, 1], 2), far([4, 4], 1)])
    blocks('gaps-order', [far([10, 7], 1, 85), far([7, 1], 1, 79.9), far([9, 10], 2, 80)])
    blocks('sections', [sections([1, 8], [2, 9], some)])
    blocks('sections-inactive', [sections([1, 8, 99], [2, 9, 4]), sections([1, 99], [2, 9])])
    blocks('sections-count', [sections([1, 8], [2])])
    blocks('sections-same', [sections([1, 8], [2, 8]), sections([1, 1], [2, 3])])
    blocks('sections-students', [sections([1, 8], [9, 2]), sections([5, 8], [1, 9])])
    blocks('sections-durations', [sections([4, 7], [4, 7]), sections([1, 8], [2, 10]), sections([1, 10], [2, 9])])
    blocks('sections-weights', [sections([1, 8], [2, 9], w=95)])
    blocks('rooms', [], space=[basic_space(), activity_room(4, ['R0', 'R1']), activity_room(5, 'R0'), activity_room(1, 'R0'), activity_room(2, 'R0')])
    terms('plain', [min_days([1, 2, 3], 1)])
    terms('one', [], count=1, length=5)
    terms('days', [], count=2, length=2)
    terms('other-mode', [far([1, 2], 1), total([1, 2], some, 1)])
    terms('between', [between([1, 2, 4], 2), between([4, 1, 5], 0, 90), between([5, 99], 1), between([5, 6], 3, 40)])
    terms('between-twice', [between([1, 2, 1], 2), between([4, 4], 1)])
    terms('between-order', [between([10, 7], 1, 85), between([7, 1], 1, 79.9), between([9, 10], 2, 80)])
    terms('most', [most([1, 2, 5, 99], 1), most([4, 5], 1), most([2, 99], 1)])
    terms('most-weights', [most([1, 2, 5], 1, 95)])
    terms('most-few', [most([1, 2, 5, 6, 7, 8], 1), most([1, 2, 4], 2)])
    terms('most-none', [most([1, 2, 4], 0)])
    terms('least', [least([1, 2, 5, 99], 2), least([4, 5, 1, 2, 3], 1, False), least([2, 99], 1)])
    terms('least-few', [least([1, 2, 5, 99], 4), least([4, 5, 1], 1, False), least([2, 99], 2)])
    terms('least-weights', [least([1, 2, 5], 1, True, 90), least([1, 2, 5], 1, False, 90)])
    terms('occupy', [occupy([1, 2, 5, 99], 2), occupy([4, 5], 1), occupy([2, 99], 1)])
    terms('occupy-weights', [occupy([1, 2, 5], 2, 95)])
    terms('hours', [hours(2), hours(1, 'T0'), hours(3, 'T1')])
    terms('hours-few', [hours(1), hours(2, 'T2')], count=1, length=5)
    terms('hours-none', [hours(1), hours(0, 'T1')])
    terms('hours-one', [hours(1, 'T3'), hours(5, 'T3')], count=1, length=5)
    terms('hours-weights', [hours(2, w=95), hours(3, 'T0', 50), hours(3, 'T1')])


def half_cases(c):
    """The mode for mornings and afternoons: ten half days, which are five real days."""
    acts = base_acts() + [activity(8, 'T1', 'C2'), activity(9, 'T3', 'C2'), activity(10, 'T2', 'C2', 2), activity(99, 'T1', 'C1', active=False)]
    week = ''.join('<Day><Name>%s%d</Name></Day>' % (d, h) for d in DAYS for h in (1, 2))

    def halves(name, time, of=acts, behavior=None, odd=False):
        behavior = behavior or {}
        text = school(of, [basic_time()] + time, rooms=ROOMS)
        old = ''.join('<Day><Name>%s</Name></Day>' % d for d in DAYS)
        for t in range(4):
            text = text.replace('<Teacher><Name>T%d</Name></Teacher>' % t, '<Teacher><Name>T%d</Name><Mornings_Afternoons_Behavior>%s'
                                '</Mornings_Afternoons_Behavior></Teacher>' % (t, behavior.get(t, 'Unrestricted')))
        if not odd:
            text = text.replace('<Number_of_Days>5</Number_of_Days>' + old, '<Number_of_Days>10</Number_of_Days>' + week)
            for i, d in enumerate(DAYS):
                text = text.replace('<Day>%s</Day>' % d, '<Day>%s%d</Day>' % (DAYS[i // 2], i % 2 + 1))
        c['halves-' + name] = text.replace('>Official<', '>Mornings_Afternoons<')

    def apart(ids, n, w=95, consecutive=True):
        return relation('MinHalfDaysBetweenActivities', '<Consecutive_If_Same_Day>%s</Consecutive_If_Same_Day>' % str(consecutive).lower() + id_list(ids)
                        + '<MinDays>%d</MinDays>' % n, w)

    def near(ids, n, w=95):
        return relation('MaxHalfDaysBetweenActivities', id_list(ids) + '<MaxDays>%d</MaxDays>' % n, w)

    teacher_days = lambda n, t: weekly('Teacher*MinDaysPerWeek', '<Minimum_Days_Per_Week>%d</Minimum_Days_Per_Week>' % n, t)
    many = lambda n, t='T0', s='C2': [activity(20 + i, t, s) for i in range(n)]
    first = lambda days: [(d, h) for d in range(days) for h in range(6)]
    halves('odd', [], odd=True)
    halves('plain', [min_days([1, 2, 3], 1), min_days([8, 9], 2, 100)])
    halves('behaviors', [], behavior={0: 'Exclusive', 1: 'One day exception', 2: 'Two days exception', 3: 'Five days exception'})
    halves('behavior-hours', [], acts + many(28), {0: 'Exclusive', 1: 'Exclusive'})
    halves('behavior-one', [], acts + many(34), {0: 'One day exception'})
    halves('behavior-two', [], acts + many(40), {0: 'Two days exception'})
    halves('behavior-three', [], acts + many(46), {0: 'Three days exception'})
    halves('behavior-four', [], acts + many(52), {0: 'Four days exception'})
    halves('behavior-five', [], acts + many(58), {0: 'Five days exception'})
    halves('behavior-off', [teacher_off('T0', first(4))], acts + many(10), {0: 'Exclusive', 1: 'Two days exception'})
    halves('min-days', [min_days([1, 2, 3, 8, 9, 10], 1, 100)])
    halves('min-days-two', [min_days([1, 2, 3, 8, 9, 10] + list(range(20, 26)), 1, 50)], acts + many(6))
    halves('min-days-off', [teacher_off('T0', first(5)), min_days([1, 2, 3], 1, 100), students_off('C0', first(4))])
    halves('min-days-off-two', [teacher_off('T0', first(5)), min_days([1, 2, 3] + list(range(20, 24)), 1, 50)], acts + many(4))
    halves('half', [apart([1, 2, 3], 1), apart([8, 9, 10], 2, 100), apart([1, 2, 99], 1, 90, False), apart([4, 5], 9, 100)])
    halves('half-many', [apart([1, 2, 3, 8, 9, 10] + list(range(20, 26)), 1, 100)], acts + many(6))
    halves('half-two', [apart([1, 2, 3, 8, 9, 10] + list(range(20, 35)), 1, 60)], acts + many(15))
    halves('half-off', [teacher_off('T0', first(5)), apart([1, 2, 3], 1, 100), max_days(2, 'T0')])
    halves('half-off-students', [students_off('C0', first(5)), apart([1, 2, 3], 1, 100), max_days(5, 'T0')])
    halves('half-off-two', [teacher_off('T0', first(5)), max_days(3, 'T0'), apart([1, 2, 3] + list(range(20, 25)), 1, 60)], acts + many(5))
    halves('half-duplicate', [apart([1, 2, 1], 1), apart([4, 4], 1)])
    halves('near', [near([1, 2, 3], 1), near([8, 9, 99], 0, 100), near([4, 5], 3, 50)])
    halves('near-duplicate', [near([1, 2, 1], 1)])
    halves('near-clash', [near([1, 2, 3], 1, 100), min_days([1, 2, 3], 2, 100), apart([1, 2, 3], 3, 100)])
    halves('order', [min_days([1, 2, 3], 1), apart([1, 2, 4], 1, 90), min_days([5, 6], 1, 80), near([6, 7], 2), apart([8, 9], 1, 40)])
    halves('teacher-min', [teacher_min(2), teacher_min(3, 'T1', empty=False)], behavior={1: 'Exclusive'})
    halves('teacher-min-no-empty', [teacher_min(2, empty=False)])
    halves('students-min', [students_min(2), students_min(3, 'C1')])
    halves('students-min-no-empty', [students_min(2, empty=False)])
    halves('students-min-no-empty-off', [students_off('C1', [(1, h) for h in range(5)]), students_min(2, 'C1', empty=False)])
    halves('students-min-totals', [students_min(5, 'C2'), students_min(4, 'C1b2')])
    halves('min-above-max', [teacher_min(3, 'T1'), max_hours(2, 'T1', 90), students_min(2, 'C1'), max_hours(1, 'C1b', 80, True)])
    halves('max-hours', [max_hours(1, 'T0'), max_hours(2, students_=True)], acts + many(8))
    halves('max-days', [max_days(2, 'T0'), max_days(3)], acts + many(4))
    halves('max-days-hours', [max_days(1, 'T0')], acts + many(6))
    halves('min-day-count', [teacher_days(3, 'T0'), teacher_days(6, 'T2'), max_days(4, 'T0')])
    halves('gaps', [teachers_gaps(3), teacher_gaps('T0', 2), students_gaps(2), students_early(1)])
    halves('day-gaps', [day_gaps(2)])
    kinds_of_halves(halves, acts, many, first, dict(HALVES, **REAL_DAYS))
    kinds_of_halves(halves, acts, many, first, LEAST)
    least_cases(halves, acts, many, first)
    run = 'Students*MaxHoursContinuouslyRealDays'
    halves('run-real', [weekly(run, FIELD('Maximum_Hours_Continuously')(n), who, w) for n, who, w in ((7, None, 90), (6, 'C1', 100), (5, 'C2', 60))])
    halves('run-real-low', [weekly(run, FIELD('Maximum_Hours_Continuously')(1), 'C2', 100), weekly(run, FIELD('Maximum_Hours_Continuously')(1), None, 50)])
    of_gaps = lambda kind, n, who: weekly('Teacher*' + kind, FIELD('Max_Gaps')(n), who)
    halves('gaps-both', [of_gaps('MaxGapsPerWeekForRealDays', 3, 'T0'), of_gaps('MaxGapsPerRealDay', 4, 'T0'), of_gaps('MaxGapsPerRealDay', 0, 'T1'),
                         of_gaps('MaxGapsPerWeekForRealDays', 30, 'T1'), of_gaps('MaxGapsPerWeekForRealDays', 0, 'T2')])


def in_halves(text):
    """The same school with ten half days."""
    old = ''.join('<Day><Name>%s</Name></Day>' % d for d in DAYS)
    text = text.replace('<Number_of_Days>5</Number_of_Days>' + old, '<Number_of_Days>10</Number_of_Days>' + ''.join(
        '<Day><Name>%s%d</Name></Day>' % (d, h) for d in DAYS for h in (1, 2)))
    for i, d in enumerate(DAYS):
        text = text.replace('<Day>%s</Day>' % d, '<Day>%s%d</Day>' % (DAYS[i // 2], i % 2 + 1))
    text = re.sub(r'(<Teacher><Name>T\d</Name>)', r'\1<Mornings_Afternoons_Behavior>Unrestricted</Mornings_Afternoons_Behavior>', text)
    return text.replace('>Official<', '>Mornings_Afternoons<')


def real_tag_cases(c):
    """The cases about activity tags once more, with the limits for real days and for the gaps between a morning and its afternoon."""
    ends = (('ActivityTagMaxHoursDaily', ('RealDays',)), ('OrderedPairOfActivityTags', ('PerRealDay', 'BetweenMorningAndAfternoon')),
            ('GapsBetweenActivityTag', ('PerRealDay', 'BetweenMorningAndAfternoon')))
    for name, text in list(c.items()):
        halves = in_halves(text)
        for end, news in ends:
            for new in news:
                changed = halves.replace(end + '>', end + new + '>')
                if changed != halves:
                    c['real-%s-%s' % (name, new[:4].lower())] = changed
        changed = halves.replace('PerDayFromSet>', 'PerRealDayFromSet>')
        if changed != halves:
            c['real-%s-sets' % name] = changed
    full = c['tag-daily-slots']
    c['real-tag-daily-few'] = re.sub(r'(<Activity>.*?</Activity>)(?=</Activities_List>)', lambda m: m.group(1) + ''.join(
        tagged(activity(200 + i, 'T2', 'C2'), 'A0') for i in range(9)), in_halves(full).replace('MaxHoursDaily>', 'MaxHoursDailyRealDays>'), flags=re.S)


def real_change_cases(c):
    """The same for the single gaps of mornings, of afternoons and between them, and for the changes of building or room in a real day."""
    wide = '<Interval_Start_Day>Morning</Interval_Start_Day><Interval_End_Day>Afternoon</Interval_End_Day>'
    for name in ('slot-people-4', 'slot-people-weights-4'):
        halves = in_halves(c[name])
        halves = re.sub(r'<ConstraintTeachers?MaxSingleEarlyGaps>.*?</ConstraintTeachers?MaxSingleEarlyGaps>', '', halves, flags=re.S)
        news = [halves.replace('MaxSingleEarlyGaps>', new + '>') for new in (
            'MaxSingleEarlyMorningGaps', 'MaxSingleEarlyAfternoonGaps', 'MaxSingleGapsBetweenMorningAndAfternoon')]
        for new, text in zip(('morning', 'afternoon', 'noon'), news):
            c['last-%s-%s' % (name, new)] = text
    for what in ('building', 'room'):
        for w in (100, 95):
            c['last-%s-day-%d' % (what, w)] = in_halves(c['place-%s-1-%d' % (what, w)]).replace('ChangesPerDay>', 'ChangesPerRealDay>')
            c['last-%s-within-%d' % (what, w)] = in_halves(c['place-%s-2-%d' % (what, w)]).replace('ChangesPerDayInInterval>', 'ChangesPerRealDayInInterval>').replace(
                '<Interval_Start_Hour>', wide + '<Interval_Start_Hour>')


def kinds_of_halves(halves, acts, many, first, kinds):
    """The limits on mornings, afternoons and real days. Each has a function that writes its fields for a limit, a low limit and one that is often
    possible, and whether it is only for teachers."""
    for name, (kind, fields, low, high, only) in kinds.items():
        T, S = 'Teacher*' + kind, 'Teacher*' + kind if only else 'Students*' + kind
        one, two, three = ('T1', 'T2', 'T3') if only else ('C1', 'C1b', 'C2')
        halves(name, [weekly(T, fields(high)), weekly(T, fields(high + 1), 'T0'), weekly(S, fields(high), one), weekly(S, fields(high + 1))])
        halves(name + '-same', [weekly(T, fields(high), 'T0'), weekly(T, fields(high), 'T0'), weekly(S, fields(high + 1), one), weekly(S, fields(high), two)])
        halves(name + '-weight', [weekly(T, fields(high), w=90), weekly(T, fields(high), 'T1', 95), weekly(S, fields(high), three, 80), weekly(S, fields(high), w=0)])
        halves(name + '-low', [weekly(T, fields(low), 'T0'), weekly(S, fields(low), three)], acts + many(4))
        halves(name + '-lower', [weekly(T, fields(low)), weekly(S, fields(low))], acts + many(12))
        halves(name + '-most', [weekly(T, fields(99), 'T0'), weekly(S, fields(-1), three)])
        halves(name + '-off', [teacher_off('T0', first(5)), students_off('C2', first(4)), weekly(T, fields(low + 1), 'T0'), weekly(S, fields(low + 1), three)], acts + many(6))
        halves(name + '-full', [weekly(T, fields(high), 'T0'), weekly(S, fields(high))], acts + many(30), {0: 'One day exception'})


HALVES = {
    'mornings': ('MaxMorningsPerWeek', lambda n: '<Max_Mornings_Per_Week>%d</Max_Mornings_Per_Week>' % n, 0, 3, False),
    'afternoons': ('MaxAfternoonsPerWeek', lambda n: '<Max_Afternoons_Per_Week>%d</Max_Afternoons_Per_Week>' % n, 0, 3, False),
    'real-days': ('MaxRealDaysPerWeek', lambda n: '<Max_Days_Per_Week>%d</Max_Days_Per_Week>' % n, 1, 3, False),
    'three': ('MaxThreeConsecutiveDays', lambda n: '<Allow_Afternoon_Morning_Afternoon_Morning_Exception>%s'
              '</Allow_Afternoon_Morning_Afternoon_Morning_Exception>' % ('true' if n % 2 else 'false'), 0, 3, False),
    'two-mornings': ('MaxTwoConsecutiveMornings', lambda n: '', 0, 3, True),
    'two-afternoons': ('MaxTwoConsecutiveAfternoons', lambda n: '', 0, 3, True),
    'morning-in': ('MorningIntervalMaxDaysPerWeek', lambda n: between(1, 4, 'Max_Days_Per_Week', n), 0, 3, False),
    'afternoon-in': ('AfternoonIntervalMaxDaysPerWeek', lambda n: between(0, 6, 'Max_Days_Per_Week', n), 0, 3, False),
}
EXCEPTION = lambda n: '<Allow_One_Day_Exception_of_Plus_One>%s</Allow_One_Day_Exception_of_Plus_One>' % ('true' if n % 2 else 'false')
FIELD = lambda tag: lambda n: '<%s>%d</%s>' % (tag, n, tag)
REAL_DAYS = {
    'afternoon-hours': ('MaxHoursPerAllAfternoons', FIELD('Maximum_Hours_Per_All_Afternoons'), 0, 10, False),
    'no-gaps-late': ('MaxZeroGapsPerAfternoon', lambda n: '', 0, 3, True),
    'rest-noon': ('MinRestingHoursBetweenMorningAndAfternoon', FIELD('Minimum_Resting_Hours'), 12, 2, False),
    'span-real': ('MaxSpanPerRealDay', lambda n: FIELD('Max_Span')(n) + EXCEPTION(n), 2, 7, False),
    'hours-real': ('MaxHoursDailyRealDays', FIELD('Maximum_Hours_Daily'), 1, 5, False),
    'gaps-halves': ('MaxGapsPerMorningAndAfternoon', FIELD('Max_Gaps'), 0, 2, True),
    'gaps-real': ('MaxGapsPerRealDay', lambda n: FIELD('Max_Gaps')(n) + EXCEPTION(n), 0, 2, False),
    'gaps-week-real': ('MaxGapsPerWeekForRealDays', FIELD('Max_Gaps'), 0, 4, False),
}


def allow_empty(what, n):
    return '<Allow_Empty_%s>%s</Allow_Empty_%s>' % (what, 'true' if n % 2 else 'false', what)


LEAST = {
    'early-mornings': ('MorningsEarlyMaxBeginningsAtSecondHour', FIELD('Max_Beginnings_At_Second_Hour'), 0, 2, False),
    'early-afternoons': ('AfternoonsEarlyMaxBeginningsAtSecondHour', FIELD('Max_Beginnings_At_Second_Hour'), 0, 2, False),
    'min-morning': ('MinHoursPerMorning', lambda n: FIELD('Minimum_Hours_Per_Morning')(n) + allow_empty('Mornings', n), 6, 3, False),
    'min-afternoon': ('MinHoursPerAfternoon', lambda n: FIELD('Minimum_Hours_Per_Afternoon')(n) + allow_empty('Afternoons', n), 6, 3, False),
    'min-mornings': ('MinMorningsPerWeek', lambda n: FIELD('Minimum_Mornings_Per_Week')(n) + FIELD('Min_Mornings_Per_Week')(n), 5, 1, False),
    'min-afternoons': ('MinAfternoonsPerWeek', lambda n: FIELD('Minimum_Afternoons_Per_Week')(n) + FIELD('Min_Afternoons_Per_Week')(n), 5, 1, False),
    'min-real-hours': ('MinHoursDailyRealDays', lambda n: FIELD('Minimum_Hours_Daily')(n) + allow_empty('Days', n), 7, 3, True),
    'min-real-days': ('MinRealDaysPerWeek', FIELD('Minimum_Days_Per_Week'), 5, 2, True),
}


def least_cases(halves, acts, many, first):
    """Those that need min hours daily too, or that go against each other."""
    def least(name, n, who, teachers=True):
        kind, fields = LEAST[name][:2]
        return weekly(('Teacher*' if teachers else 'Students*') + kind, fields(n), who)

    daily, hours = [teacher_min(2), students_min(1)], [('min-morning', 'morning'), ('min-afternoon', 'afternoon')]
    for name, short in hours:
        halves(short + '-daily', daily + [least(name, 3, 'T0'), least(name, 3, 'C2', False), least(name, 5, 'T1'), least(name, 2, 'C1', False)])
        halves(short + '-below-daily', [teacher_min(4), students_min(3), least(name, 3, 'T0'), least(name, 3, 'C2', False)], acts + many(6))
        halves(short + '-below-two', daily + [least(name, 1, 'T0'), least(name, 1, 'C2', False)])
        halves(short + '-few', daily + [least(name, 5, 'T0'), least(name, 5, 'C0', False), least(name, 5, None), least(name, 5, None, False)])
        halves(short + '-above-max', daily + [max_hours(2, 'T0'), max_hours(2, 'C1', 80, True), least(name, 3, 'T0'), least(name, 3, 'C1', False)], acts + many(6))
        halves(short + '-off', daily + [teacher_off('T0', first(5)), students_off('C2', first(4)), least(name, 5, 'T0'), least(name, 5, 'C2', False),
                                       least(name + 's', 2, 'T0'), least(name + 's', 2, 'C2', False)], acts + many(12))
        halves(short + '-no-empty', daily + [least(name, 2, 'C2', False)], acts + many(12))
        halves(short + '-days-above-max', [weekly(kind, fields(1), who) for who, one in (('T0', 'Teacher*'), ('C2', 'Students*')) for kind, fields in [
            (one + HALVES[name[4:] + 's'][0], HALVES[name[4:] + 's'][1])]] + [least(name + 's', 3, 'T0'), least(name + 's', 3, 'C2', False)], acts + many(12))
    halves('early-both', [students_early(1), least('early-mornings', 1, 'C1', False), least('early-afternoons', 0, 'C1', False), least('early-mornings', 1, 'C2', False),
                          least('early-afternoons', 1, None, False), least('early-mornings', 1, 'T0'), least('early-afternoons', 2, None)])
    halves('real-least', [teacher_min(3), least('min-real-hours', 3, 'T0'), least('min-real-hours', 5, 'T1'), least('min-real-days', 2, 'T0'), least('min-real-days', 3, 'T1'),
                          weekly('Teacher*MinDaysPerWeek', FIELD('Minimum_Days_Per_Week')(3), 'T0')], acts + many(6))
    halves('real-least-above-max', [weekly('Teacher*' + REAL_DAYS['hours-real'][0], REAL_DAYS['hours-real'][1](2), 'T0'), least('min-real-hours', 3, 'T0'),
                                    max_hours(1, 'T0'), max_days(2, 'T0'), least('min-real-days', 3, 'T0')], acts + many(6))
    halves('real-days-above-max', [weekly('Teacher*' + HALVES['real-days'][0], HALVES['real-days'][1](1), 'T0'), least('min-real-days', 3, 'T0')], acts + many(6))
    halves('real-days-off', [teacher_off('T0', first(5)), least('min-real-days', 4, 'T0'), least('min-real-hours', 3, 'T0')], acts + many(14))


def cases():
    acts = base_acts()
    c = {}
    c['plain'] = school(acts, [basic_time(), min_days([1, 2, 3], 1)])
    c['no-basic-time'] = school(acts, [min_days([1, 2, 3], 1)])
    c['basic-time-90'] = school(acts, [basic_time(90)])
    c['no-basic-space'] = school(acts, [basic_time()], space=[])
    c['teacher-hours'] = school(acts + [activity(10 + i, 'T1', 'C2') for i in range(29)], [basic_time()])
    c['teacher-off'] = school(acts, [basic_time(), teacher_off('T3', [(d, h) for d in range(5) for h in range(6) if (d, h) != (0, 0)])])
    c['teacher-off-90'] = school(acts, [basic_time(), teacher_off('T1', [(0, 0)], 90), teacher_off('T2', [(0, 0)], 80)])
    c['students-off-90'] = school(acts, [basic_time(), students_off('C1', [(1, 1)], 90)])
    c['students-off'] = school(acts, [basic_time(), students_off('C1', [(d, h) for d in range(5) for h in range(6) if d > 0])])
    c['break-90'] = school(acts, [basic_time(), breaks([(2, 3)], 50)])
    c['break'] = school(acts, [basic_time(), breaks([(d, 5) for d in range(5)]), min_days([1, 2, 3], 2, 100)])
    c['students-hours'] = school(acts + [activity(10 + i, 'T%d' % (i % 4), 'C1b2') for i in range(30)], [basic_time()])
    c['min-days-duplicate'] = school(acts, [basic_time(), min_days([1, 2, 1], 1), min_days([4, 4], 1)])
    c['min-days-impossible'] = school(acts + [activity(10 + i, 'T1', 'C2') for i in range(3)], [basic_time(), min_days([1, 2, 3, 10, 11, 12], 1, 100)])
    c['min-days-teacher-days'] = school(acts, [basic_time(), teacher_off('T0', [(d, h) for d in range(3) for h in range(6)]), min_days([1, 2, 3], 1, 100)])
    c['min-days-subgroup-days'] = school(acts, [basic_time(), students_off('C0', [(d, h) for d in range(4) for h in range(6)]), min_days([1, 2, 3], 1, 100)])
    c['min-days-two-a-day'] = school(acts, [basic_time(), teacher_off('T0', [(d, h) for d in range(4) for h in range(6)]), min_days([1, 2, 3], 1, 50)])
    c['gaps-weights'] = school(acts, [basic_time(), teachers_gaps(3), teacher_gaps('T0', 2, 90), teachers_gaps(1, 80)])
    c['gaps'] = school(acts, [basic_time(), teachers_gaps(3), teacher_gaps('T0', 2), teacher_gaps('T1', 5)])
    inactive = acts[:2] + [activity(3, 'T0', 'C0', 1, 3, 1, active=False)] + acts[3:]
    c['inactive-min-days'] = school(inactive, [basic_time(), min_days([1, 3], 1), min_days([2, 3], 1), min_days([1, 2, 3], 1)])
    same = [activity(1, 'T0', ['C0', 'C2']), activity(2, 'T1', ['C0', 'C2']), activity(3, 'T2', 'C1'), activity(4, 'T3', 'C1')]
    c['equivalent'] = school(same, [basic_time()])
    automatic = [('C0', []), ('C1', [('C0 Automatic Group', ['C0 Automatic Group Automatic Subgroup'])]), ('C2', [('C2a', [])])]
    c['automatic-names'] = school([activity(1, 'T0', ['C0', 'C1']), activity(2, 'T1', 'C2')], [basic_time()], years=automatic)
    c['incompatible-mode'] = school(acts, [basic_time(), real_days_inactive()])
    c['no-allowed-time'] = school(acts, [basic_time(), teacher_off('T1', [(d, h) for d in range(5) for h in range(1, 6)])])
    week = [(d, h) for d in range(5) for h in range(5)]
    c['preferred-useless'] = school(acts, [basic_time(), preferred_slots(week, teacher='T3', subject='S1'), preferred_slots(week, students_='C1b')])
    c['preferred-inactive'] = school(inactive, [basic_time(), preferred_start(3, 1, 1), preferred_slots(week, teacher='T0', duration='1', w=80),
                                               preferred_slots(week, students_='C0', w=60), preferred_start(1, 1, 1)])
    c['preferred-many'] = school(acts, [basic_time(), preferred_slots(week, students_='C1', w=100), preferred_slots(week[:20], students_='C1b2', w=50),
                                        preferred_start(4, 0, 0, 99), preferred_start(4, 0, 0, 95)])
    c['students-weights'] = school(acts, [basic_time(), students_gaps(2, 'C1', 90), students_gaps(1, 'C1b2'), students_early(1, 'C0', 99.5),
                                          students_early(3, 'C1b')])
    c['students-limits'] = school(acts, [basic_time(), students_gaps(5), students_gaps(2, 'C1b'), students_early(4), students_early(1, 'C0')])
    c['min-hours-weights'] = school(acts, [basic_time(), teacher_min(2, 'T1', 90), teacher_min(2, w=95), students_min(2, w=50), students_min(2, 'C1b', 99)])
    c['min-hours-empty'] = school(acts, [basic_time(), teacher_min(2, 'T0', empty=False), teacher_min(3, empty=False)])
    c['min-hours-totals'] = school(acts, [basic_time(), teacher_min(5, 'T2'), students_min(1), students_min(3, 'C1b2')])
    c['min-hours-no-empty'] = school(acts, [basic_time(), students_off('C1', [(1, h) for h in range(5)]), students_min(2, 'C1', empty=False),
                                           students_min(1, 'C0', empty=False)])
    c['min-hours'] = school(acts, [basic_time(), teacher_min(2), teacher_min(1, 'T0'), students_min(2), students_min(3, 'C1')])
    c['max-hours-too-many'] = school(acts, [basic_time(), max_hours(6), max_hours(5, 'T1', 95), max_hours(4, 'T1', 90),
                                            max_hours(6, students_=True), max_hours(5, 'C1', 95, True), max_hours(4, 'C1b', 90, True)])
    c['max-hours-slots'] = school(acts + [activity(10 + i, 'T2', 'C2') for i in range(8)], [basic_time(), max_hours(1, 'T2'),
                                  max_hours(1, 'C2', students_=True)])
    c['max-hours-duration'] = school(acts + [activity(20, 'T3', 'C1b1', duration=3)], [basic_time(), max_hours(2, 'T3'), max_hours(2, 'C1', students_=True),
                                     max_hours(1, 'T3', 90)])
    c['max-hours'] = school(acts, [basic_time(), max_hours(5), max_hours(4, 'T0', 99), max_hours(5, 'C0', 90, True)])
    c['max-days-weights'] = school(acts, [basic_time(), max_days(2, 'T1', 95), max_days(3, w=90)])
    c['max-days-hours'] = school(acts + [activity(30 + i, 'T2', 'C2') for i in range(12)], [basic_time(), max_days(2, 'T2')])
    free = [(0, 0), (1, 0)] + [(2, h) for h in range(6)]
    c['max-days-slots'] = school(acts + [activity(30 + i, 'T2', 'C2') for i in range(6)],
                                 [basic_time(), max_days(2, 'T2'), teacher_off('T2', [(d, h) for d in range(5) for h in range(6) if (d, h) not in free])])
    c['max-days-max-hours'] = school(acts, [basic_time(), max_days(2, 'T0'), max_hours(1, 'T0')])
    c['max-days-min-days'] = school(acts, [basic_time(), max_days(2, 'T0'), min_days([1, 2, 3], 1, w=100)])
    c['max-days-two-on-a-day'] = school(acts, [basic_time(), max_days(1, 'T0'), min_days([1, 2, 3], 1)])
    c['max-days'] = school(acts, [basic_time(), max_days(4), max_days(2, 'T1'), max_days(3, 'T3')])
    # Activities 60 to 67 have teachers and students of their own, so only what a case adds makes them conflict. 99 is inactive.
    own = acts + [activity(60 + i, 'T%d' % (4 + i), 'D%d' % i, duration=1 + i % 2) for i in range(8)] + [activity(99, 'T0', 'C0', active=False)]
    own_years = [('C0', []), ('C1', [('C1a', []), ('C1b', ['C1b1', 'C1b2'])]), ('C2', [])] + [('D%d' % i, []) for i in range(8)]

    def own_school(time, of=own):
        return school(of, [basic_time()] + time, teachers=12, years=own_years)

    c['same-time-clash'] = own_school([together('SameStartingTime', [1, 2])])
    c['same-time-clash-weak'] = own_school([together('SameStartingTime', [1, 60, 2, 3], 95)])
    c['same-time-indirect'] = own_school([together('SameStartingTime', [1, 60]), together('SameStartingTime', [60, 61]),
                                          together('SameStartingTime', [2, 61]), together('SameStartingTime', [62, 63])])
    c['same-time-must-not-overlap'] = own_school([together('SameStartingTime', [60, 61]), together('NotOverlapping', [61, 60, 62])])
    c['same-time-may-overlap'] = own_school([together('SameStartingTime', [60, 61]), together('NotOverlapping', [61, 60, 62], 99.5)])
    c['same-time-order'] = own_school([together('SameStartingTime', [66, 1]), together('SameStartingTime', [62, 64], 80),
                                       together('SameStartingTime', [64, 66], 85), together('SameStartingTime', [63, 1], 79.9),
                                       together('NotOverlapping', [65, 67], 80), together('NotOverlapping', [67, 61, 63], 79.99),
                                       together('NotOverlapping', [66, 60], 81)])
    c['together-inactive'] = own_school([together(k, [1, 99]) for k in ('SameStartingTime', 'SameStartingHour', 'SameStartingDay', 'NotOverlapping')])
    c['together'] = own_school([together(k, [60, 62, 64]) for k in ('SameStartingHour', 'SameStartingDay', 'NotOverlapping')])

    c['day-gaps-weights'] = school(acts, [basic_time(), day_gaps(3), day_gaps(2, 'T0', 90), day_gaps(1, w=80), teacher_gaps('T0', 2, 90)])
    c['day-gaps'] = school(acts, [basic_time(), day_gaps(3), day_gaps(2, 'T0'), day_gaps(5, 'T1'), teachers_gaps(1)])
    c['run-too-many'] = school(acts, [basic_time(), max_run(6), max_run(5, 'T1', 95), max_run(4, 'T1', 90),
                                      max_run(6, students_=True), max_run(5, 'C1', 95, True), max_run(4, 'C1b', 90, True)])
    c['run-duration'] = school(acts + [activity(20, 'T3', 'C1b1', duration=3)], [basic_time(), max_run(2, 'T3'), max_hours(2, 'T3'), max_run(1, 'T3', 100),
                               max_run(2, 'C1', students_=True), max_hours(2, 'C1', students_=True), max_run(1, 'C1b1', 90, True)])
    c['run-duration-weak'] = school(acts, [basic_time(), max_run(1, w=95), max_run(1, 'C1', 50, True)])
    c['run'] = school(acts, [basic_time(), max_run(5), max_run(4, 'T0', 99), max_run(5, 'C0', 90, True), max_run(3, students_=True)])
    c['follow-inactive'] = own_school([follow(1, 99), follow(99, 60), follow(60, 61)])
    c['follow-itself'] = own_school([follow(60, 60), follow(61, 62)])
    c['follow-order'] = own_school([follow(66, 1), follow(62, 64, 80), follow(64, 66, 85), follow(63, 1, 79.9), follow(65, 67),
                                    together('SameStartingTime', [67, 61]), follow(63, 65, 90)])

    c['parts'] = school(acts, [basic_time(), part_times(1, week, True), part_times(2, week[:9], False, w=90), part_times(3, week, True, teacher='T0', w=80),
                               part_times(1, week[5:], False, students_='C1', duration='2', w=95)])
    c['parts-useless'] = school(acts, [basic_time(), part_times(4, week, True), part_times(2, week, False, teacher='T1', subject='S0', w=90),
                                       part_times(0, week, False)])
    c['parts-inactive'] = school(inactive, [basic_time(), part_times(3, week, True, w=80), part_times(2, week, False), part_times(1, week, True)])
    c['last'] = school(acts, [basic_time(), last(4), last(1, 90), all_last('T0', w=95), all_last('T2', 'C1', w=70), last(5, 60)])
    c['last-useless'] = school(acts, [basic_time(), all_last('T1', 'C0'), all_last(subject='S1', w=50), all_last(students_='C1b')])
    c['last-inactive'] = school(inactive, [basic_time(), last(3), last(2), all_last('T0', w=80)])
    c['min-gaps'] = school(acts, [basic_time(), min_gaps([1, 2, 4], 2), min_gaps([4, 1], 3, 90), min_gaps([5, 6], 1, 50)])
    c['min-gaps-duplicate'] = school(acts, [basic_time(), min_gaps([1, 2, 1], 2), min_gaps([4, 4], 1)])
    c['min-gaps-inactive'] = school(inactive, [basic_time(), min_gaps([3, 1], 2), min_gaps([3, 1, 2], 1, 75)])

    relation_cases(c, own_school, own, lambda time: school(inactive, [basic_time()] + time))

    weekly_cases(c, acts)
    tag_cases(c)
    slot_cases(c)
    place_cases(c)
    virtual_cases(c)
    order_cases(c)
    mode_cases(c)
    half_cases(c)
    real_tag_cases(c)
    real_change_cases(c)

    def roomy(space, time=(), of=acts):
        return school(of, [basic_time()] + list(time), space=[basic_space()] + space, rooms=ROOMS)

    c['min-above-max'] = school(acts, [basic_time(), teacher_min(2, 'T1'), max_hours(1, 'T1', 90), teacher_min(2, 'T0'), max_hours(1, w=95),
                                       students_min(2, 'C1'), max_hours(1, 'C1b', 80, True)])
    c['rooms'] = roomy([students_home('C0', 'R0'), teacher_home('T0', ['R1', 'R0'], 95), activity_room(4, ['R2', 'R0', 'R3']), activity_room(4, 'R0', 90),
                        activity_room(4, ['R3', 'R2']), room_off('R0', [(0, 0), (1, 1)]), room_off('R0', [(0, 0), (2, 1)], 80)])
    c['rooms-home-twice'] = roomy([students_home('C0', 'R0'), students_home('C0', ['R1']), teacher_home('T1', 'R1'), teacher_home('T1', 'R1', 50)])
    c['rooms-no-home'] = roomy([students_home('C0', 'R0'), teacher_home('T0', ['R1', 'R2'], 70)])
    c['rooms-no-preferred'] = roomy([activity_room(4, ['R0', 'R1']), activity_room(4, ['R2']), activity_room(5, 'R2')])
    c['rooms-too-small'] = roomy([activity_room(4, ['R3', 'R4']), activity_room(6, 'R4', 60), activity_room(7, 'R5'), students_home('C0', ['R4', 'R5'])])
    c['rooms-home-full'] = roomy([students_home('C0', 'R0'), room_off('R0', [(d, h) for d in range(5) for h in range(6) if (d, h) not in [(0, 0), (3, 3)]])])
    c['rooms-inactive'] = roomy([activity_room(3, 'R0'), activity_room(3, ['R0', 'R1'], 50), activity_room(4, 'R0')], of=inactive)
    c['rooms-order'] = roomy([activity_room(5, 'R2'), activity_room(4, ['R0', 'R1', 'R2'], 85), activity_room(4, ['R1', 'R2'], 85), activity_room(7, 'R2', 79.9),
                              activity_room(1, ['R0', 'R1'], 99), room_off('R2', [(0, 0), (0, 1), (1, 1)], 80), room_off('R1', [(4, 4)], 79)])
    c['rooms-fixed'] = roomy([activity_room(4, 'R0'), activity_room(5, ['R1', 'R2'])],
                             [preferred_start(4, 0, 0, 100), preferred_start(5, 1, 1, 100), preferred_start(1, 1, 1, 100)])
    return c


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for name, text in cases().items():
        with open(os.path.join(out, name + '.fet'), 'w') as f:
            f.write(text)


main()

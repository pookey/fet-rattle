#!/usr/bin/env python3
"""Adds constraints of students' max days per week to made-up schools:  students_days.py IN.fet OUT.fet

All students get the number of days; C1 gets 4 and C2 gets 3. The schools' years are nearly full, so first whole groups of
C1's and C2's activities are made inactive, the last first, until C1 has at most 4 days less 2 hours and C2 at most 3 days less 2
hours. Every name is made up.
"""
import re
import sys


def one(n, who=None):
    kind, who_xml = ('StudentsSetMaxDaysPerWeek', '<Students>%s</Students>' % who) if who else ('StudentsMaxDaysPerWeek', '')
    return ('<Constraint%s><Weight_Percentage>100</Weight_Percentage>%s<Max_Days_Per_Week>%d</Max_Days_Per_Week>'
            '<Active>true</Active><Comments></Comments></Constraint%s>' % (kind, who_xml, n, kind))


def hours_of(text, students):
    total = 0
    for act in re.findall(r'<Activity>.*?</Activity>', text, re.S):
        if '<Students>%s</Students>' % students in act and '<Active>true</Active>' in act:
            total += int(re.search(r'<Duration>(\d+)</Duration>', act).group(1))
    return total


def thin_out(text, students, most):
    """Makes the last groups of this year's activities inactive until its hours are at most `most`."""
    acts = re.findall(r'<Activity>.*?</Activity>', text, re.S)
    groups = []
    for act in acts:
        if '<Students>%s</Students>' % students in act and '<Active>true</Active>' in act:
            group = re.search(r'<Activity_Group_Id>(\d+)</Activity_Group_Id>', act).group(1)
            if group == '0':
                group = 'single ' + re.search(r'<Id>(\d+)</Id>', act).group(1)
            if group not in groups:
                groups.append(group)
    off = set()
    while hours_of(text, students) > most and groups:
        off.add(groups.pop())
        for act in acts:
            group = re.search(r'<Activity_Group_Id>(\d+)</Activity_Group_Id>', act).group(1)
            if group == '0':
                group = 'single ' + re.search(r'<Id>(\d+)</Id>', act).group(1)
            if group in off and '<Active>true</Active>' in act:
                assert text.count(act) == 1
                text = text.replace(act, act.replace('<Active>true</Active>', '<Active>false</Active>'))
        acts = re.findall(r'<Activity>.*?</Activity>', text, re.S)
    return text


def main():
    text = open(sys.argv[1], encoding='utf-8').read()
    days = int(re.search(r'<Number_of_Days>(\d+)</Number_of_Days>', text).group(1))
    per_day = int(re.search(r'<Number_of_Hours>(\d+)</Number_of_Hours>', text).group(1))
    added = [one(days)]
    for students, limit in (('C1', 4), ('C2', 3)):
        text = thin_out(text, students, limit * per_day - 2)
        added.append(one(limit, students))
    assert text.count('</Time_Constraints_List>') == 1
    open(sys.argv[2], 'w', encoding='utf-8').write(text.replace('</Time_Constraints_List>', ''.join(added) + '</Time_Constraints_List>'))


main()

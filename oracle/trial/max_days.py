#!/usr/bin/env python3
"""Adds constraints of teachers' max days per week to made-up schools:  max_days.py IN.fet OUT.fet

All teachers get the number of days. T1 gets as few days as its hours allow and one more, T2 as few as they allow, so the
choice of days and the initial order change. Every name is made up.
"""
import re
import sys


def one(n, who=None):
    kind, who_xml = ('TeacherMaxDaysPerWeek', '<Teacher>%s</Teacher>' % who) if who else ('TeachersMaxDaysPerWeek', '')
    return ('<Constraint%s><Weight_Percentage>100</Weight_Percentage>%s<Max_Days_Per_Week>%d</Max_Days_Per_Week>'
            '<Active>true</Active><Comments></Comments></Constraint%s>' % (kind, who_xml, n, kind))


def hours_of(text, teacher):
    total = 0
    for act in re.findall(r'<Activity>.*?</Activity>', text, re.S):
        if '<Teacher>%s</Teacher>' % teacher in act and '<Active>true</Active>' in act:
            total += int(re.search(r'<Duration>(\d+)</Duration>', act).group(1))
    return total


def main():
    text = open(sys.argv[1], encoding='utf-8').read()
    days = int(re.search(r'<Number_of_Days>(\d+)</Number_of_Days>', text).group(1))
    per_day = int(re.search(r'<Number_of_Hours>(\d+)</Number_of_Hours>', text).group(1))
    added = [one(days)]
    for teacher, extra in (('T1', 1), ('T2', 0)):
        need = -(-hours_of(text, teacher) // per_day)
        added.append(one(min(days, need + extra), teacher))
    assert text.count('</Time_Constraints_List>') == 1
    open(sys.argv[2], 'w', encoding='utf-8').write(text.replace('</Time_Constraints_List>', ''.join(added) + '</Time_Constraints_List>'))


main()

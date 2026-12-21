#!/usr/bin/env python3
"""Adds constraints of max hours daily to made-up schools:  max_hours.py IN.fet OUT.fet [teachers]
With `teachers`, only those of the teachers.

The schools have teachers T0 to T3 and years C0 and C1, and are nearly full, so the limits at 100% are the length of a day.
The constraints compress to two limits for T1 and for C1, where 6 at 95% absorbs 6 at 90%. Every name is made up.
"""
import sys


def one(kind, w, n, who_tag=None, who=None):
    who_xml = '<%s>%s</%s>' % (who_tag, who, who_tag) if who_tag else ''
    return ('<Constraint%s><Weight_Percentage>%s</Weight_Percentage>%s<Maximum_Hours_Daily>%d</Maximum_Hours_Daily>'
            '<Active>true</Active><Comments></Comments></Constraint%s>' % (kind, w, who_xml, n, kind))


def added(teachers_only):
    if teachers_only:
        return one('TeachersMaxHoursDaily', '100', 7) + one('TeacherMaxHoursDaily', '95', 5, 'Teacher_Name', 'T1')
    return ''.join([
        one('TeachersMaxHoursDaily', '100', 7),
        one('TeacherMaxHoursDaily', '95', 5, 'Teacher_Name', 'T1'),
        one('StudentsMaxHoursDaily', '100', 7),
        one('StudentsSetMaxHoursDaily', '95', 6, 'Students', 'C1'),
        one('StudentsSetMaxHoursDaily', '90', 6, 'Students', 'C1'),
        one('StudentsSetMaxHoursDaily', '100', 7, 'Students', 'C0'),
    ])


def main():
    text = open(sys.argv[1], encoding='utf-8').read()
    assert text.count('</Time_Constraints_List>') == 1
    open(sys.argv[2], 'w', encoding='utf-8').write(text.replace('</Time_Constraints_List>', added(sys.argv[3:] == ['teachers']) + '</Time_Constraints_List>'))


main()

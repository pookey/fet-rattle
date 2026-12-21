#!/usr/bin/env python3
"""Adds constraints of min hours daily to made-up schools:  min_hours.py IN.fet OUT.fet

The schools have teachers T0 to T3 and years C0 and C1. Students have empty days allowed but for one year, as the upstream
examples mostly do. Every name is made up.
"""
import sys


def added():
    return ''.join([
        '<ConstraintTeachersMinHoursDaily><Weight_Percentage>100</Weight_Percentage><Minimum_Hours_Daily>2</Minimum_Hours_Daily>'
        '<Allow_Empty_Days>true</Allow_Empty_Days><Active>true</Active><Comments></Comments></ConstraintTeachersMinHoursDaily>',
        '<ConstraintTeacherMinHoursDaily><Weight_Percentage>100</Weight_Percentage><Teacher_Name>T1</Teacher_Name><Minimum_Hours_Daily>3</Minimum_Hours_Daily>'
        '<Allow_Empty_Days>true</Allow_Empty_Days><Active>true</Active><Comments></Comments></ConstraintTeacherMinHoursDaily>',
        '<ConstraintTeacherMinHoursDaily><Weight_Percentage>100</Weight_Percentage><Teacher_Name>T2</Teacher_Name><Minimum_Hours_Daily>1</Minimum_Hours_Daily>'
        '<Allow_Empty_Days>true</Allow_Empty_Days><Active>true</Active><Comments></Comments></ConstraintTeacherMinHoursDaily>',
        '<ConstraintStudentsMinHoursDaily><Weight_Percentage>100</Weight_Percentage><Minimum_Hours_Daily>2</Minimum_Hours_Daily>'
        '<Allow_Empty_Days>true</Allow_Empty_Days><Active>true</Active><Comments></Comments></ConstraintStudentsMinHoursDaily>',
        '<ConstraintStudentsSetMinHoursDaily><Weight_Percentage>100</Weight_Percentage><Minimum_Hours_Daily>1</Minimum_Hours_Daily><Students>C0</Students>'
        '<Allow_Empty_Days>false</Allow_Empty_Days><Active>true</Active><Comments></Comments></ConstraintStudentsSetMinHoursDaily>',
    ])


def main():
    text = open(sys.argv[1], encoding='utf-8').read()
    assert text.count('</Time_Constraints_List>') == 1
    open(sys.argv[2], 'w', encoding='utf-8').write(text.replace('</Time_Constraints_List>', added() + '</Time_Constraints_List>'))


main()

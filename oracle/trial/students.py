#!/usr/bin/env python3
"""Adds students' constraints of gaps per week and early beginnings to made-up schools:  students.py IN.fet OUT.fet [weak]

The schools have years C0 and C1. With `weak`, one has a weight below 100%, which the original refuses. Every name is made up.
"""
import sys


def added(weak):
    out = []
    out.append('<ConstraintStudentsMaxGapsPerWeek><Weight_Percentage>100</Weight_Percentage><Max_Gaps>4</Max_Gaps>'
               '<Active>true</Active><Comments></Comments></ConstraintStudentsMaxGapsPerWeek>')
    out.append('<ConstraintStudentsSetMaxGapsPerWeek><Weight_Percentage>%s</Weight_Percentage><Max_Gaps>1</Max_Gaps><Students>C1</Students>'
               '<Active>true</Active><Comments></Comments></ConstraintStudentsSetMaxGapsPerWeek>' % ('97.5' if weak else '100'))
    out.append('<ConstraintStudentsSetMaxGapsPerWeek><Weight_Percentage>100</Weight_Percentage><Max_Gaps>2</Max_Gaps><Students>C1</Students>'
               '<Active>true</Active><Comments></Comments></ConstraintStudentsSetMaxGapsPerWeek>')
    out.append('<ConstraintStudentsSetEarlyMaxBeginningsAtSecondHour><Weight_Percentage>100</Weight_Percentage>'
               '<Max_Beginnings_At_Second_Hour>2</Max_Beginnings_At_Second_Hour><Students>C0</Students>'
               '<Active>true</Active><Comments></Comments></ConstraintStudentsSetEarlyMaxBeginningsAtSecondHour>')
    out.append('<ConstraintStudentsEarlyMaxBeginningsAtSecondHour><Weight_Percentage>100</Weight_Percentage>'
               '<Max_Beginnings_At_Second_Hour>3</Max_Beginnings_At_Second_Hour>'
               '<Active>false</Active><Comments></Comments></ConstraintStudentsEarlyMaxBeginningsAtSecondHour>')
    return ''.join(out)


def main():
    text = open(sys.argv[1], encoding='utf-8').read()
    assert text.count('</Time_Constraints_List>') == 1
    weak = len(sys.argv) > 3 and sys.argv[3] == 'weak'
    open(sys.argv[2], 'w', encoding='utf-8').write(text.replace('</Time_Constraints_List>', added(weak) + '</Time_Constraints_List>'))


main()

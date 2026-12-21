#!/usr/bin/env python3
"""Adds constraints of preferred times to made-up schools:  preferred.py IN.fet OUT.fet

The schools have days Mon to Fri, hours P1 to P6 at least, teacher T1, subject S2 and year C1, and activities 1 to 3. No constraint
leaves an activity a single time, since the generator trial has no fixed activities. Every name is made up.
"""
import sys

DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
HOURS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']


def times(outer, day, hour, slots):
    return ''.join('<%s><%s>%s</%s><%s>%s</%s></%s>' % (outer, day, DAYS[d], day, hour, HOURS[h], hour, outer) for d, h in slots)


def added():
    out = []
    out.append('<ConstraintActivityPreferredStartingTime><Weight_Percentage>90</Weight_Percentage><Activity_Id>1</Activity_Id>'
               '<Preferred_Day>Tue</Preferred_Day><Preferred_Hour>P2</Preferred_Hour><Permanently_Locked>false</Permanently_Locked>'
               '<Active>true</Active><Comments></Comments></ConstraintActivityPreferredStartingTime>')
    s = [(0, 0), (0, 1), (0, 2), (1, 1), (3, 4)]
    out.append('<ConstraintActivityPreferredStartingTimes><Weight_Percentage>100</Weight_Percentage><Activity_Id>2</Activity_Id>'
               '<Number_of_Preferred_Starting_Times>%d</Number_of_Preferred_Starting_Times>%s<Active>true</Active><Comments></Comments>'
               '</ConstraintActivityPreferredStartingTimes>' % (len(s), times('Preferred_Starting_Time', 'Preferred_Starting_Day', 'Preferred_Starting_Hour', s)))
    s = [(2, h) for h in range(6)] + [(3, h) for h in range(4)]
    out.append('<ConstraintActivityPreferredTimeSlots><Weight_Percentage>100</Weight_Percentage><Activity_Id>3</Activity_Id>'
               '<Number_of_Preferred_Time_Slots>%d</Number_of_Preferred_Time_Slots>%s<Active>true</Active><Comments></Comments>'
               '</ConstraintActivityPreferredTimeSlots>' % (len(s), times('Preferred_Time_Slot', 'Preferred_Day', 'Preferred_Hour', s)))
    s = [(d, h) for d in range(5) for h in range(4)]
    out.append('<ConstraintActivitiesPreferredStartingTimes><Weight_Percentage>95</Weight_Percentage><Teacher>T1</Teacher><Students></Students>'
               '<Subject></Subject><Activity_Tag></Activity_Tag><Duration></Duration><Number_of_Preferred_Starting_Times>%d</Number_of_Preferred_Starting_Times>'
               '%s<Active>true</Active><Comments></Comments></ConstraintActivitiesPreferredStartingTimes>' % (len(s), times('Preferred_Starting_Time', 'Day', 'Hour', s)))
    s = [(d, h) for d in range(5) for h in range(5)]
    out.append('<ConstraintActivitiesPreferredTimeSlots><Weight_Percentage>100</Weight_Percentage><Teacher_Name></Teacher_Name><Students_Name>C1</Students_Name>'
               '<Subject_Name></Subject_Name><Activity_Tag_Name></Activity_Tag_Name><Duration></Duration><Number_of_Preferred_Time_Slots>%d</Number_of_Preferred_Time_Slots>'
               '%s<Active>true</Active><Comments></Comments></ConstraintActivitiesPreferredTimeSlots>' % (len(s), times('Preferred_Time_Slot', 'Preferred_Day', 'Preferred_Hour', s)))
    s = [(d, h) for d in range(1, 5) for h in range(1, 6)]
    out.append('<ConstraintActivitiesPreferredTimeSlots><Weight_Percentage>70</Weight_Percentage><Teacher_Name></Teacher_Name><Students_Name></Students_Name>'
               '<Subject_Name>S2</Subject_Name><Activity_Tag_Name></Activity_Tag_Name><Duration>1</Duration><Number_of_Preferred_Time_Slots>%d</Number_of_Preferred_Time_Slots>'
               '%s<Active>true</Active><Comments></Comments></ConstraintActivitiesPreferredTimeSlots>' % (len(s), times('Preferred_Time_Slot', 'Preferred_Day', 'Preferred_Hour', s)))
    return ''.join(out)


def main():
    text = open(sys.argv[1], encoding='utf-8').read()
    assert text.count('</Time_Constraints_List>') == 1
    open(sys.argv[2], 'w', encoding='utf-8').write(text.replace('</Time_Constraints_List>', added() + '</Time_Constraints_List>'))


main()

#!/usr/bin/env python3
"""Locks activities of a made-up school at the times that the original found for it:  fixed.py IN.fet OUT.fet RESULT SHARE [ties]

RESULT is the original's result for IN.fet (`dump.sh`), so the locked activities agree with each other. SHARE of all activities get a
preferred starting time of 100%, which leaves them one time. Constraints of minimum days that the locked times break, with weights below
100%, make the original compare how likely each is to be ignored; some differ only in the order of their weights. With `ties`, some
activities must also start together with a locked one, at 100% and less. Every name is made up.
"""
import random
import re
import sys

# In doubles, the product of 1 - w / 100 for these three depends on their order.
WEIGHTS = ['0.3', '7.1', '1.7']


def names(text, tag):
    part = text[text.index('<%s_List>' % tag):text.index('</%s_List>' % tag)]
    return re.findall(r'<Name>(.*?)</Name>', part)


def main():
    text = open(sys.argv[1], encoding='utf-8').read()
    slots = [int(x) for x in open(sys.argv[3]).read().split('\n')[3].split()]
    share, ties = float(sys.argv[4]), sys.argv[5:] == ['ties']
    days, hours = names(text, 'Days'), names(text, 'Hours')
    ids = [int(re.search(r'<Id>(\d+)</Id>', a).group(1))
           for a in re.findall(r'<Activity>.*?</Activity>', text, re.S) if '<Active>true</Active>' in a]
    assert len(ids) == len(slots)
    rnd = random.Random('fixed %d %s' % (len(ids), share))
    locked = rnd.sample(range(len(ids)), max(2, int(share * len(ids))))
    out = []
    for i in locked:
        out.append('<ConstraintActivityPreferredStartingTime><Weight_Percentage>100</Weight_Percentage><Activity_Id>%d</Activity_Id>'
                   '<Preferred_Day>%s</Preferred_Day><Preferred_Hour>%s</Preferred_Hour><Permanently_Locked>true</Permanently_Locked>'
                   '<Active>true</Active><Comments></Comments></ConstraintActivityPreferredStartingTime>'
                   % (ids[i], days[slots[i] % len(days)], hours[slots[i] // len(days)]))

    def apart(a, b, weight):
        out.append('<ConstraintMinDaysBetweenActivities><Weight_Percentage>%s</Weight_Percentage><Consecutive_If_Same_Day>false</Consecutive_If_Same_Day>'
                   '<Number_of_Activities>2</Number_of_Activities><Activity_Id>%d</Activity_Id><Activity_Id>%d</Activity_Id><MinDays>4</MinDays>'
                   '<Active>true</Active><Comments></Comments></ConstraintMinDaysBetweenActivities>' % (weight, ids[a], ids[b]))

    if len(locked) > 5:
        for k in range(0, len(locked) - 4, max(5, len(locked) // 8)):
            a, b, c, d = locked[k:k + 4]
            for other, w in zip((b, c, d), rnd.sample(WEIGHTS, 3)):
                apart(a, other, w)
    if ties:
        free = [i for i in range(len(ids)) if i not in locked]
        for weight in (100, 85, 60, 90):
            a = rnd.choice(locked)
            same = [i for i in free if slots[i] == slots[a]]
            if same:
                out.append('<ConstraintActivitiesSameStartingTime><Weight_Percentage>%d</Weight_Percentage><Number_of_Activities>2</Number_of_Activities>'
                           '<Activity_Id>%d</Activity_Id><Activity_Id>%d</Activity_Id><Active>true</Active><Comments></Comments>'
                           '</ConstraintActivitiesSameStartingTime>' % (weight, ids[a], ids[same[0]]))
    end = '</Time_Constraints_List>'
    assert text.count(end) == 1
    open(sys.argv[2], 'w', encoding='utf-8').write(text.replace(end, ''.join(out) + end))


main()

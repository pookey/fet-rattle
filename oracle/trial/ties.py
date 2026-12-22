#!/usr/bin/env python3
"""Adds activities same starting time, hour and day, and activities not overlapping, to made-up schools:  ties.py IN.fet OUT.fet [KIND]

KIND is `time`, `hour`, `day` or `apart` for only one of the four types, and without it all are added. Activities that must start
together are of different years and teachers, and have the same duration, so that the original accepts the data. Weights are 100% and
less, above and below the 80% that counts for the initial order; some activities are in two constraints of one type, with
different weights, and some in a chain. Every name is made up.
"""
import random
import re
import sys

TYPES = {'time': 'ActivitiesSameStartingTime', 'hour': 'ActivitiesSameStartingHour', 'day': 'ActivitiesSameStartingDay',
         'apart': 'ActivitiesNotOverlapping'}


def field(act, tag):
    return re.search(r'<%s>(.*?)</%s>' % (tag, tag), act).group(1)


def one(kind, weight, ids):
    return ('<Constraint%s><Weight_Percentage>%s</Weight_Percentage><Number_of_Activities>%d</Number_of_Activities>%s'
            '<Active>true</Active><Comments></Comments></Constraint%s>'
            % (TYPES[kind], weight, len(ids), ''.join('<Activity_Id>%d</Activity_Id>' % i for i in ids), TYPES[kind]))


def main():
    text = open(sys.argv[1], encoding='utf-8').read()
    kinds = sys.argv[3:] or list(TYPES)
    acts = [(int(field(a, 'Id')), field(a, 'Teacher'), field(a, 'Students'), field(a, 'Duration'), field(a, 'Activity_Group_Id'))
            for a in re.findall(r'<Activity>.*?</Activity>', text, re.S) if '<Active>true</Active>' in a]
    rnd = random.Random('ties %d %s' % (len(acts), kinds))
    used = set()

    def apart_from_each_other(count):
        """Activities that share nothing, none of them given before, nor another of their group."""
        for _ in range(1000):
            chosen = []
            for a in rnd.sample(acts, len(acts)):
                key = a[4] if a[4] != '0' else 'single %d' % a[0]
                if key not in used and all(a[1] != b[1] and a[2] != b[2] and a[3] == b[3] for b in chosen):
                    chosen.append(a)
                    if len(chosen) == count:
                        for b in chosen:
                            used.add(b[4] if b[4] != '0' else 'single %d' % b[0])
                        return [b[0] for b in chosen]
        sys.exit('no such activities')

    out = []
    for kind in kinds:
        out.append(one(kind, 100, apart_from_each_other(2)))
        out.append(one(kind, 95, apart_from_each_other(2)))
        out.append(one(kind, 50, apart_from_each_other(3)))
        # Two constraints that share two activities, the second heavier; and a chain.
        a, b, c = apart_from_each_other(3)
        out.append(one(kind, 60, [a, b]))
        out.append(one(kind, 90, [b, a, c]))
        if len(acts) > 150:
            a, b, c = apart_from_each_other(3)
            out.append(one(kind, 100, [c, a]))
            out.append(one(kind, 100, [b, c]))
            for _ in range(len(acts) // 150):
                out.append(one(kind, 100, apart_from_each_other(2)))
    assert text.count('</Time_Constraints_List>') == 1
    open(sys.argv[2], 'w', encoding='utf-8').write(text.replace('</Time_Constraints_List>', ''.join(out) + '</Time_Constraints_List>'))


main()

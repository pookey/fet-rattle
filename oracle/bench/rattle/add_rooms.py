#!/usr/bin/env python3
"""Gives made-up schools rooms, so that choosing one takes time as in real files:  add_rooms.py IN.fet OUT.fet [SPARE]

The subjects are put in four pools, each with SPARE times as many rooms as its lessons fill (default 1.15), and each activity may use any
room of its pool. One room in five isn't available for a few hours."""
import math, random, re, sys

text = open(sys.argv[1], encoding="utf-8").read()
spare = float(sys.argv[3]) if len(sys.argv) > 3 else 1.15
rnd = random.Random("rooms")
days = re.findall(r"<Day><Name>(\w+)</Name>", text)
hours = re.findall(r"<Hour><Name>(\w+)</Name>", text)
lessons = {}
for subject, duration in re.findall(r"<Subject>(S\d+)</Subject><Students>C\d+</Students><Duration>(\d+)</Duration>", text):
    lessons[subject] = lessons.get(subject, 0) + int(duration)
rooms, constraints = [], []


def tag(name, inner):
    return "<%s><Weight_Percentage>100</Weight_Percentage>%s<Active>true</Active><Comments></Comments></%s>" % (name, inner, name)


for pool in range(4):
    subjects = sorted(lessons, key=lambda s: int(s[1:]))[pool::4]
    count = math.ceil(sum(lessons[s] for s in subjects) / (len(days) * len(hours)) * spare) + 1
    names = ["R%d-%d" % (pool, i) for i in range(count)]
    rooms += names
    for s in subjects:
        constraints.append(tag("ConstraintSubjectPreferredRooms", "<Subject>%s</Subject><Number_of_Preferred_Rooms>%d</Number_of_Preferred_Rooms>%s"
                               % (s, count, "".join("<Preferred_Room>%s</Preferred_Room>" % n for n in names))))
for name in rooms:
    if rnd.random() < 0.2:
        times = rnd.sample([(d, h) for d in days for h in hours], 3)
        constraints.append(tag("ConstraintRoomNotAvailableTimes", "<Room>%s</Room><Number_of_Not_Available_Times>3</Number_of_Not_Available_Times>%s" % (
            name, "".join("<Not_Available_Time><Day>%s</Day><Hour>%s</Hour></Not_Available_Time>" % t for t in times))))
text = text.replace("<Rooms_List></Rooms_List>", "<Rooms_List>%s</Rooms_List>" % "".join(
    "<Room><Name>%s</Name><Building></Building><Capacity>30</Capacity><Virtual>false</Virtual><Comments></Comments></Room>" % n for n in rooms))
assert text.count("</Space_Constraints_List>") == 1
open(sys.argv[2], "w", encoding="utf-8").write(text.replace("</Space_Constraints_List>", "\n".join(constraints) + "</Space_Constraints_List>"))

#!/usr/bin/env python3
"""Makes some rooms of a made-up school virtual:  virtual.py IN.fet OUT.fet SEED

IN is what `rooms.py` or `places.py` wrote (of `places.py` only the kinds `houses`, `rooms`, `different` and `same`, since the others can't be
together with virtual rooms). Each virtual room gets from 2 to 4 sets of real rooms, which often have rooms in common, and there are a few more real
rooms, some of which are not always available. Some activities also get constraints that say which real rooms they have. Some of these schools have
no timetable."""
import random
import re
import sys

text = open(sys.argv[1], encoding='utf-8').read()
rnd = random.Random(sys.argv[3])
days, hours = (re.findall(r'<%s>\s*<Name>(.*?)</Name>' % tag, text) for tag in ('Day', 'Hour'))
found = re.search(r'<Rooms_List>(.*?)</Rooms_List>', text, re.S).group(1)
rooms = [dict((tag, (re.search(r'<%s>(.*?)</%s>' % (tag, tag), one) or [None, ''])[1]) for tag in ('Name', 'Building', 'Capacity'))
         for one in re.findall(r'<Room>.*?</Room>', found, re.S)]
names = [r['Name'] for r in rooms]
virtual = set(rnd.sample(names, max(1, int(len(names) * rnd.choice([0.1, 0.25, 0.5])))))
for i in range(rnd.choice([1, 2, 3]) * len(virtual) + 1):
    rooms.append({'Name': 'X%d' % i, 'Building': rnd.choice(rooms)['Building'], 'Capacity': '1000'})
rnd.shuffle(rooms)
real = [r['Name'] for r in rooms if r['Name'] not in virtual]
sets = {}
for name in virtual:
    count = min(rnd.choice([2, 2, 2, 3, 4]), len(real))
    way = rnd.choice(['same', 'mixed', 'mixed', 'few'])
    pool = rnd.sample(real, min(len(real), count + rnd.randint(0, 4)))
    if way == 'same':  # any `count` of these rooms
        sets[name] = [rnd.sample(pool, len(pool)) for _ in range(count)]
    else:
        pool = real if way == 'mixed' else pool
        # One of its own for each set, so that there is a choice at all.
        sets[name] = [list(dict.fromkeys([own] + rnd.sample(pool, min(len(pool), rnd.randint(0, 4))))) for own in rnd.sample(pool, count)]
        for one in sets[name]:
            rnd.shuffle(one)


def match(some):
    """A different room for each of the sets, in a random order, or none."""
    def go(i, used):
        if i == len(some):
            return []
        for r in rnd.sample(some[i], len(some[i])):
            if r not in used:
                rest = go(i + 1, used | {r})
                if rest is not None:
                    return [r] + rest
        return None
    out = go(0, set())
    rnd.shuffle(out)
    return out


def listed(room):
    own = match(sets[room])
    return '<Number_of_Real_Rooms>%d</Number_of_Real_Rooms>' % len(own) + ''.join('<Real_Room>%s</Real_Room>' % r for r in own)


share = rnd.choice([0, 0.1, 0.3])
done = set()


def one_room(m):
    act, room = (re.search(r'<%s>(.*?)</%s>' % (t, t), m.group(0)).group(1) for t in ('Activity_Id', 'Room'))
    if room not in virtual or '<Weight_Percentage>100<' not in m.group(0) or act in done or rnd.random() > 2 * share:
        return m.group(0)
    done.add(act)
    return m.group(0).replace('</Room>', '</Room>' + listed(room))


def more_rooms(m):
    act = re.search(r'<Activity_Id>(.*?)</Activity_Id>', m.group(0)).group(1)
    own = [r for r in re.findall(r'<Preferred_Room>(.*?)</Preferred_Room>', m.group(0)) if r in virtual]
    if not own or '<Weight_Percentage>100<' not in m.group(0) or act in done or rnd.random() > share:
        return m.group(0)
    done.add(act)
    room = rnd.choice(own)
    return ('<ConstraintActivityPreferredRoom><Weight_Percentage>100</Weight_Percentage><Activity_Id>%s</Activity_Id><Room>%s</Room>%s'
            '<Permanently_Locked>false</Permanently_Locked><Active>true</Active><Comments></Comments></ConstraintActivityPreferredRoom>'
            % (act, room, listed(room)))


def once(m):
    """The home rooms without the second time of a room: with a virtual room twice in the list, the original stops on an assertion."""
    own = list(dict.fromkeys(re.findall(r'<Preferred_Room>.*?</Preferred_Room>', m.group(0))))
    return '<Number_of_Preferred_Rooms>%d</Number_of_Preferred_Rooms>' % len(own) + ''.join(own)


text = re.sub(r'<Number_of_Preferred_Rooms>\d+</Number_of_Preferred_Rooms>(<Preferred_Room>[^<]*</Preferred_Room>)+', once, text)
text = re.sub(r'<ConstraintActivityPreferredRoom>.*?</ConstraintActivityPreferredRoom>', one_room, text, flags=re.S)
text = re.sub(r'<ConstraintActivityPreferredRooms>.*?</ConstraintActivityPreferredRooms>', more_rooms, text, flags=re.S)


def write(r):
    kind = '<Virtual>false</Virtual>'
    if r['Name'] in virtual:
        kind = '<Virtual>true</Virtual><Number_of_Sets_of_Real_Rooms>%d</Number_of_Sets_of_Real_Rooms>' % len(sets[r['Name']]) + ''.join(
            '<Set_of_Real_Rooms><Number_of_Real_Rooms>%d</Number_of_Real_Rooms>%s</Set_of_Real_Rooms>'
            % (len(one), ''.join('<Real_Room>%s</Real_Room>' % x for x in one)) for one in sets[r['Name']])
    return '<Room><Name>%(Name)s</Name><Building>%(Building)s</Building><Capacity>%(Capacity)s</Capacity>' % r + kind + '<Comments></Comments></Room>'


text = text.replace('<Rooms_List>' + found + '</Rooms_List>', '<Rooms_List>' + ''.join(map(write, rooms)) + '</Rooms_List>')
times = [(d, h) for d in days for h in hours]
off = ''
for name in real + sorted(virtual):
    if (name[0] == 'X' or name in virtual) and '<Room>%s</Room><Number_of_Not' % name not in text and rnd.random() < 0.3:
        some = rnd.sample(times, rnd.randint(1, max(1, len(times) // 4)))
        off += ('<ConstraintRoomNotAvailableTimes><Weight_Percentage>%s</Weight_Percentage><Room>%s</Room>'
                '<Number_of_Not_Available_Times>%d</Number_of_Not_Available_Times>%s<Active>true</Active><Comments></Comments>'
                '</ConstraintRoomNotAvailableTimes>') % (rnd.choice(['100', '100', '90', '50', '10']), name, len(some), ''.join(
                    '<Not_Available_Time><Day>%s</Day><Hour>%s</Hour></Not_Available_Time>' % at for at in some))
text = text.replace('</Space_Constraints_List>', off + '</Space_Constraints_List>')
open(sys.argv[2], 'w', encoding='utf-8').write(text)

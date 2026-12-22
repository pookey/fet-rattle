#!/usr/bin/env python3
"""Lets the trial's fet-cl take files with real rooms:  rooms.py COPY/src

FET_TRIAL_ROOMS names a file for what `generate` is given about rooms: how many rooms, for each activity 1 if its rooms are shuffled (preferred
rooms) or 0 (home rooms) and its list of rooms (empty: it needs none), and for each room its weight for each slot, 0 where it is available. Then the
result has one more line, with each activity's room, or -1. It refuses virtual rooms, weights below 100% for an activity's rooms, and every other space
constraint. Run it after oracle/trial/patch.py. Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0."""
import pathlib, sys

src = pathlib.Path(sys.argv[1])


def change(name, pairs):
    path = src / name
    text = path.read_text(encoding="utf-8")
    for old, new in pairs:
        assert text.count(old) == 1, (name, old, text.count(old))
        text = text.replace(old, new)
    path.write_text(text, encoding="utf-8")


ROOMS = """
static void trialRooms(){
	const char* path=std::getenv("FET_TRIAL_ROOMS");
	if(path==nullptr)
		return;
	Rules& r=gt.rules;
	FILE* f=std::fopen(path, "w");
	if(f==nullptr)
		trialRefuse("can't write the rooms");
	std::fprintf(f, "%d\\n", r.nInternalRooms);
	for(int i=0; i<r.nInternalRooms; i++)
		if(r.internalRoomsList[i]->isVirtual)
			trialRefuse("a virtual room");
	for(int i=0; i<r.nInternalActivities; i++){
		QList<int> rooms;
		if(!unspecifiedPreferredRoom[i]){
			QSet<int> set;
			bool first=true;
			for(const PreferredRoomsItem& it : std::as_const(activitiesPreferredRoomsList[i])){
				if(it.percentage<100.0)
					trialRefuse("preferred rooms below 100%");
				if(first)
					set=it.preferredRooms;
				else
					set.intersect(it.preferredRooms);
				first=false;
			}
			rooms=QList<int>(set.constBegin(), set.constEnd());
			std::stable_sort(rooms.begin(), rooms.end());
		}
		else if(!unspecifiedHomeRoom[i]){
			if(activitiesHomeRoomsPercentage[i]<100.0)
				trialRefuse("home rooms below 100%");
			rooms=activitiesHomeRoomsHomeRooms[i];
		}
		if(rooms.isEmpty() && (!unspecifiedPreferredRoom[i] || !unspecifiedHomeRoom[i]))
			trialRefuse("an activity without a possible room");
		std::fprintf(f, "%d %d", unspecifiedPreferredRoom[i] ? 0 : 1, int(rooms.count()));
		for(int x : std::as_const(rooms))
			std::fprintf(f, " %d", x);
		std::fprintf(f, "\\n");
	}
	for(int i=0; i<r.nInternalRooms; i++){
		for(int t=0; t<r.nHoursPerWeek; t++)
			std::fprintf(f, "%lld ", trialWeight(notAllowedRoomTimePercentages[i][t]));
		std::fprintf(f, "\\n");
	}
	std::fclose(f);
}

static void trialDump(Generate& gen){
	trialRooms();
"""

TYPES = ["ROOM_NOT_AVAILABLE_TIMES", "ACTIVITY_PREFERRED_ROOM", "ACTIVITY_PREFERRED_ROOMS", "SUBJECT_PREFERRED_ROOM", "SUBJECT_PREFERRED_ROOMS",
         "SUBJECT_ACTIVITY_TAG_PREFERRED_ROOM", "SUBJECT_ACTIVITY_TAG_PREFERRED_ROOMS", "ACTIVITY_TAG_PREFERRED_ROOM", "ACTIVITY_TAG_PREFERRED_ROOMS",
         "STUDENTS_SET_HOME_ROOM", "STUDENTS_SET_HOME_ROOMS", "TEACHER_HOME_ROOM", "TEACHER_HOME_ROOMS"]
change("cl/trial.inc", [
    ("static void trialDump(Generate& gen){\n", ROOMS),
    ("\t\tif(c->type!=CONSTRAINT_BASIC_COMPULSORY_SPACE)\n",
     "\t\tif(c->type!=CONSTRAINT_BASIC_COMPULSORY_SPACE && (std::getenv(\"FET_TRIAL_ROOMS\")==nullptr || (%s)))\n"
     % " && ".join("c->type!=CONSTRAINT_" + t for t in TYPES)),
    ("\t\tif(fixedTimeActivity[i] || !unspecifiedPreferredRoom[i] || !unspecifiedHomeRoom[i])\n",
     "\t\tif(fixedTimeActivity[i] || (std::getenv(\"FET_TRIAL_ROOMS\")==nullptr && (!unspecifiedPreferredRoom[i] || !unspecifiedHomeRoom[i])))\n"),
    ("\tstd::fclose(f);\n\tstd::fprintf(stderr, \"trial: %.6f s, %llu rounds",
     "\tif(std::getenv(\"FET_TRIAL_ROOMS\")!=nullptr){\n\t\tfor(int i=0; i<gt.rules.nInternalActivities; i++)\n"
     "\t\t\tstd::fprintf(f, \"%d \", gen.c.rooms[i]==UNALLOCATED_SPACE || gen.c.rooms[i]==UNSPECIFIED_ROOM ? -1 : gen.c.rooms[i]);\n"
     "\t\tstd::fprintf(f, \"\\n\");\n\t}\n"
     "\tstd::fclose(f);\n\tstd::fprintf(stderr, \"trial: %.6f s, %llu rounds"),
])

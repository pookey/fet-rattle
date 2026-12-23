// Writes what `generate` is given and what it returns, for the trial of its port. Included at the end of the includes of `fetcl.cpp`.
// Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0. Only for inputs with the trial's constraints.
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <map>

extern unsigned long long trialSwaps, trialMoves, trialRounds;

static void trialRefuse(const char* why){
	std::fprintf(stderr, "trial: not supported: %s\n", why);
	std::exit(3);
}

// A weight as `skipRandom` uses it: 0 if there is no constraint, 2^32 - 1 if it always holds, and else
// 1 more than the number that a draw is compared with, which is below m1.
static long long trialWeight(double w){
	if(w<0.0)
		return 0;
	if(w>=100.0)
		return 4294967295LL;
	qint64 tt=qint64((w/100.0)*double(MULTIPLICANT_DOUBLE_PRECISION));
	tt*=MRG32k3a::m1;
	tt+=HALF_MULTIPLICANT_DOUBLE_PRECISION;
	tt/=MULTIPLICANT_DOUBLE_PRECISION;
	return tt+1;
}

// Whether an activity needs a room.
static bool trialHasRooms(){
	for(int i=0; i<gt.rules.nInternalActivities; i++)
		if(!unspecifiedPreferredRoom[i] || !unspecifiedHomeRoom[i])
			return true;
	return false;
}

// The limits on activities with an activity tag. For each activity they are listed as the loops of randomSwap go through them.
struct TrialLimits{
	QList<QList<int>> of; // for each activity, places in the lists after it
	QList<int> who, tag;
	QList<long long> a, b, c;

	void add(int i, int person, int activityTag, long long x, long long y, long long z){
		of[i].append(int(who.count()));
		who.append(person);
		tag.append(activityTag);
		a.append(x);
		b.append(y);
		c.append(z);
	}
};

template<typename L> static void trialList(FILE* f, const L& xs, bool counted){
	if(counted)
		std::fprintf(f, "%d", int(xs.count()));
	for(auto x : xs)
		std::fprintf(f, counted ? " %lld" : "%lld ", (long long)x);
	std::fprintf(f, "\n");
}

static QList<int> trialSorted(const QSet<int>& tags){
	QList<int> out(tags.constBegin(), tags.constEnd());
	std::sort(out.begin(), out.end());
	return out;
}

// Teachers or subgroups. `people` are those of an activity, and `inSet` those of an item of min gaps.
// The last number of a limit is 0 for a day, 1 for a real day and 2 for between a morning and its afternoon. Those come after those for a day.
template<typename People, typename Min, typename Total, typename Ordered, typename Between, typename InSet, typename Real>
static void trialTagsOf(FILE* f, int count, People people, Matrix1D<QList<int>>& dailyTag, Matrix1D<QList<int>>& dailyMax, Matrix1D<QList<double>>& dailyWeight,
 Matrix1D<QList<int>>& runTag, Matrix1D<QList<int>>& runMax, Matrix1D<QList<double>>& runWeight, Matrix1D<QList<Min*>>& min, Total total,
 Matrix1D<QList<Ordered*>>& ordered, Matrix1D<QList<Between*>>& between, InSet inSet,
 Matrix1D<QList<std::tuple<int, int, int>>>& perDay, Matrix1D<QList<int>>& perDayMax, const QList<QList<int>>& setOf,
 Matrix1D<int>& changesDay, Matrix1D<int>& changesWeek, Real& real){
	Rules& r=gt.rules;
	TrialLimits blocks[6];
	for(TrialLimits& block : blocks)
		for(int i=0; i<r.nInternalActivities; i++)
			block.of.append(QList<int>());
	for(int i=0; i<r.nInternalActivities; i++){
		const QSet<int>& own=r.internalActivitiesList[i].iActivityTagsSet;
		for(int p : std::as_const(people(i))){
			for(int k=0; k<dailyMax[p].count(); k++)
				if(own.contains(dailyTag[p].at(k)))
					blocks[0].add(i, p, dailyTag[p].at(k), dailyMax[p].at(k), trialWeight(dailyWeight[p].at(k)), 0);
			for(int k=0; k<runMax[p].count(); k++)
				if(own.contains(runTag[p].at(k)))
					blocks[1].add(i, p, runTag[p].at(k), runMax[p].at(k), trialWeight(runWeight[p].at(k)), 0);
			for(Min* item : std::as_const(min[p]))
				if(own.contains(item->activityTag))
					blocks[2].add(i, p, item->activityTag, item->minHoursDaily, item->minDaysWithTag, total(item));
		}
		if(r.mode==MORNINGS_AFTERNOONS)
			for(int p : std::as_const(people(i)))
				for(int k=0; k<real.dailyMax[p].count(); k++)
					if(own.contains(real.dailyTag[p].at(k)))
						blocks[0].add(i, p, real.dailyTag[p].at(k), real.dailyMax[p].at(k), trialWeight(real.dailyWeight[p].at(k)), 1);
	}
	auto addOrdered=[&](int i, auto* item, int days){
		for(int p : std::as_const(people(i)))
			if(inSet(item).contains(p)){
				bool first=r.internalActivitiesList[i].iActivityTagsSet.contains(item->firstActivityTag);
				blocks[3].add(i, p, first ? item->secondActivityTag : item->firstActivityTag, item->minGaps, first ? 1 : 0, days);
			}
	};
	auto addBetween=[&](int i, auto* item, int days){
		for(int p : std::as_const(people(i)))
			if(inSet(item).contains(p))
				blocks[4].add(i, p, item->activityTag, item->minGaps, 0, days);
	};
	auto addPerDay=[&](int i, const QList<std::tuple<int, int, int>>& limits, Matrix1D<QList<int>>& most, const QList<QList<int>>& places, int days){
		for(const std::tuple<int, int, int>& limit : std::as_const(limits)){
			int p=std::get<0>(limit), k=std::get<1>(limit);
			blocks[5].add(i, p, std::get<2>(limit), most[p].at(k), places.at(p).at(k), days);
		}
	};
	for(int i=0; i<r.nInternalActivities; i++){
		for(Ordered* item : std::as_const(ordered[i]))
			addOrdered(i, item, 0);
		for(Between* item : std::as_const(between[i]))
			addBetween(i, item, 0);
		addPerDay(i, perDay[i], perDayMax, setOf, 0);
		if(r.mode==MORNINGS_AFTERNOONS){
			for(auto* item : std::as_const(real.ordered[i]))
				addOrdered(i, item, 1);
			for(auto* item : std::as_const(real.orderedHalves[i]))
				addOrdered(i, item, 2);
			for(auto* item : std::as_const(real.between[i]))
				addBetween(i, item, 1);
			for(auto* item : std::as_const(real.betweenHalves[i]))
				addBetween(i, item, 2);
			addPerDay(i, real.perDay[i], real.perDayMax, real.setOf, 1);
		}
	}
	for(const TrialLimits& block : blocks){
		std::fprintf(f, "%d\n", int(block.who.count()));
		for(const QList<int>& of : std::as_const(block.of))
			trialList(f, of, true);
		trialList(f, block.who, false);
		trialList(f, block.tag, false);
		trialList(f, block.a, false);
		trialList(f, block.b, false);
		trialList(f, block.c, false);
	}
	for(Matrix1D<int>* changes : {&changesDay, &changesWeek}){
		for(int p=0; p<count; p++)
			std::fprintf(f, "%d ", (*changes)[p]);
		std::fprintf(f, "\n");
	}
}

// The same limits for real days.
template<typename Ordered, typename OrderedHalves, typename Between, typename BetweenHalves>
struct TrialRealTags {
	Matrix1D<QList<int>>& dailyTag;
	Matrix1D<QList<int>>& dailyMax;
	Matrix1D<QList<double>>& dailyWeight;
	Matrix1D<QList<Ordered*>>& ordered;
	Matrix1D<QList<OrderedHalves*>>& orderedHalves;
	Matrix1D<QList<Between*>>& between;
	Matrix1D<QList<BetweenHalves*>>& betweenHalves;
	Matrix1D<QList<std::tuple<int, int, int>>>& perDay;
	Matrix1D<QList<int>>& perDayMax;
	const QList<QList<int>>& setOf;
};
template<typename Ordered, typename OrderedHalves, typename Between, typename BetweenHalves>
TrialRealTags(Matrix1D<QList<int>>&, Matrix1D<QList<int>>&, Matrix1D<QList<double>>&, Matrix1D<QList<Ordered*>>&, Matrix1D<QList<OrderedHalves*>>&,
 Matrix1D<QList<Between*>>&, Matrix1D<QList<BetweenHalves*>>&, Matrix1D<QList<std::tuple<int, int, int>>>&, Matrix1D<QList<int>>&,
 const QList<QList<int>>&) -> TrialRealTags<Ordered, OrderedHalves, Between, BetweenHalves>;

static void trialTags(FILE* f){
	Rules& r=gt.rules;
	for(int i=0; i<r.nInternalActivities; i++)
		trialList(f, trialSorted(r.internalActivitiesList[i].iActivityTagsSet), true);
	// The sets of the limits on tags per day, and for each teacher and subgroup the places of its sets.
	QList<QList<int>> sets, ofTeacher, ofSubgroup, realOfTeacher, realOfSubgroup;
	for(int t=0; t<r.nInternalTeachers; t++)
		ofTeacher.append(QList<int>());
	realOfTeacher=ofTeacher;
	for(int s=0; s<r.nInternalSubgroups; s++)
		ofSubgroup.append(QList<int>());
	realOfSubgroup=ofSubgroup;
	for(int k=0; k<r.nInternalTimeConstraints; k++){
		TimeConstraint* c=r.internalTimeConstraintsList[k];
		int place=int(sets.count());
		if(c->type==CONSTRAINT_TEACHER_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET){
			ConstraintTeacherMaxActivityTagsPerDayFromSet* one=(ConstraintTeacherMaxActivityTagsPerDayFromSet*)c;
			sets.append(trialSorted(one->internalTagsSet));
			ofTeacher[one->teacher_ID].append(place);
		}
		else if(c->type==CONSTRAINT_TEACHERS_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET){
			sets.append(trialSorted(((ConstraintTeachersMaxActivityTagsPerDayFromSet*)c)->internalTagsSet));
			for(QList<int>& of : ofTeacher)
				of.append(place);
		}
		else if(c->type==CONSTRAINT_STUDENTS_SET_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET){
			ConstraintStudentsSetMaxActivityTagsPerDayFromSet* one=(ConstraintStudentsSetMaxActivityTagsPerDayFromSet*)c;
			sets.append(trialSorted(one->internalTagsSet));
			for(int s : std::as_const(one->iSubgroupsList))
				ofSubgroup[s].append(place);
		}
		else if(c->type==CONSTRAINT_STUDENTS_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET){
			sets.append(trialSorted(((ConstraintStudentsMaxActivityTagsPerDayFromSet*)c)->internalTagsSet));
			for(QList<int>& of : ofSubgroup)
				of.append(place);
		}
		else if(c->type==CONSTRAINT_TEACHER_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET){
			ConstraintTeacherMaxActivityTagsPerRealDayFromSet* one=(ConstraintTeacherMaxActivityTagsPerRealDayFromSet*)c;
			sets.append(trialSorted(one->internalTagsSet));
			realOfTeacher[one->teacher_ID].append(place);
		}
		else if(c->type==CONSTRAINT_TEACHERS_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET){
			sets.append(trialSorted(((ConstraintTeachersMaxActivityTagsPerRealDayFromSet*)c)->internalTagsSet));
			for(QList<int>& of : realOfTeacher)
				of.append(place);
		}
		else if(c->type==CONSTRAINT_STUDENTS_SET_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET){
			ConstraintStudentsSetMaxActivityTagsPerRealDayFromSet* one=(ConstraintStudentsSetMaxActivityTagsPerRealDayFromSet*)c;
			sets.append(trialSorted(one->internalTagsSet));
			for(int s : std::as_const(one->iSubgroupsList))
				realOfSubgroup[s].append(place);
		}
		else if(c->type==CONSTRAINT_STUDENTS_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET){
			sets.append(trialSorted(((ConstraintStudentsMaxActivityTagsPerRealDayFromSet*)c)->internalTagsSet));
			for(QList<int>& of : realOfSubgroup)
				of.append(place);
		}
	}
	std::fprintf(f, "%d\n", int(sets.count()));
	for(const QList<int>& set : std::as_const(sets))
		trialList(f, set, true);
	TrialRealTags teacherReal={teachersActivityTagMaxHoursDailyRealDaysActivityTag, teachersActivityTagMaxHoursDailyRealDaysMaxHours,
	 teachersActivityTagMaxHoursDailyRealDaysPercentage, tmgbopoatprdListForActivity, tmgbopoatbmaaListForActivity,
	 tmgbatprdListForActivity, tmgbatbmaaListForActivity, teachersMaxActivityTagsPerRealDayForActivity, teachersMaxActivityTagsPerRealDayFromSetMaxTags,
	 realOfTeacher};
	TrialRealTags subgroupReal={subgroupsActivityTagMaxHoursDailyRealDaysActivityTag, subgroupsActivityTagMaxHoursDailyRealDaysMaxHours,
	 subgroupsActivityTagMaxHoursDailyRealDaysPercentage, smgbopoatprdListForActivity, smgbopoatbmaaListForActivity,
	 smgbatprdListForActivity, smgbatbmaaListForActivity, subgroupsMaxActivityTagsPerRealDayForActivity, subgroupsMaxActivityTagsPerRealDayFromSetMaxTags,
	 realOfSubgroup};
	trialTagsOf(f, r.nInternalTeachers, [&r](int i) -> const QList<int>& { return r.internalActivitiesList[i].iTeachersList; },
	 teachersActivityTagMaxHoursDailyActivityTag, teachersActivityTagMaxHoursDailyMaxHours, teachersActivityTagMaxHoursDailyPercentage,
	 teachersActivityTagMaxHoursContinuouslyActivityTag, teachersActivityTagMaxHoursContinuouslyMaxHours, teachersActivityTagMaxHoursContinuouslyPercentage,
	 tatmhdListForTeacher, [](TeacherActivityTagMinHoursDaily_item* item){ return item->durationOfActivitiesWithActivityTagForTeacher; },
	 tmgbopoatListForActivity, tmgbatListForActivity, [](auto* item) -> const QSet<int>& { return item->canonicalSetOfTeachers; },
	 teachersMaxActivityTagsPerDayForActivity, teachersMaxActivityTagsPerDayFromSetMaxTags, ofTeacher,
	 teachersMaxActivityTagChangesPerDayMaxChanges, teachersMaxActivityTagChangesPerWeekMaxChanges, teacherReal);
	trialTagsOf(f, r.nInternalSubgroups, [&r](int i) -> const QList<int>& { return r.internalActivitiesList[i].iSubgroupsList; },
	 subgroupsActivityTagMaxHoursDailyActivityTag, subgroupsActivityTagMaxHoursDailyMaxHours, subgroupsActivityTagMaxHoursDailyPercentage,
	 subgroupsActivityTagMaxHoursContinuouslyActivityTag, subgroupsActivityTagMaxHoursContinuouslyMaxHours, subgroupsActivityTagMaxHoursContinuouslyPercentage,
	 satmhdListForSubgroup, [](SubgroupActivityTagMinHoursDaily_item* item){ return item->durationOfActivitiesWithActivityTagForSubgroup; },
	 smgbopoatListForActivity, smgbatListForActivity, [](auto* item) -> const QSet<int>& { return item->canonicalSetOfSubgroups; },
	 subgroupsMaxActivityTagsPerDayForActivity, subgroupsMaxActivityTagsPerDayFromSetMaxTags, ofSubgroup,
	 subgroupsMaxActivityTagChangesPerDayMaxChanges, subgroupsMaxActivityTagChangesPerWeekMaxChanges, subgroupReal);
}

// The constraints about chosen time slots, in the order in which randomSwap looks at them. Those about teachers or students are one for each person.
struct TrialChosen {
	QList<int> kind, who, limit, empty, labels, parts;
	QList<QList<int>> acts, slots, of;
	void start(int newKind, int newWho, int newLimit, bool newEmpty=false){
		kind.append(newKind);
		who.append(newWho);
		limit.append(newLimit);
		empty.append(newEmpty ? 1 : 0);
		acts.append(QList<int>());
		slots.append(QList<int>());
	}
	void set(const QList<int>& ofSet, int part){
		slots.last().append(ofSet);
		for(int i=0; i<ofSet.count(); i++)
			parts.append(part);
	}
	void activities(const QList<int>& list){
		for(int a : list){
			of[a].append(int(kind.count())-1);
			acts.last().append(a);
			labels.append(0);
		}
	}
	// Those from place `first` on belong to the persons of each activity.
	template<typename People> void persons(int first, int count, People people){
		QList<QList<int>> own;
		for(int p=0; p<count; p++)
			own.append(QList<int>());
		for(int k=first; k<kind.count(); k++)
			own[who.at(k)].append(k);
		for(int i=0; i<of.count(); i++)
			for(int p : std::as_const(people(i)))
				of[i].append(own.at(p));
	}
};

// Whether there is a limit that only the mode for mornings and afternoons has, on the days of a teacher's or a subgroup's week.
static bool trialHasHalfWeeks(){
	for(int i=0; i<gt.rules.nInternalTeachers; i++)
		if(teachersMaxMorningsPerWeekMaxMornings[i]>=0 || teachersMaxAfternoonsPerWeekMaxAfternoons[i]>=0
		 || teachersMaxRealDaysPerWeekMaxDays[i]>=0 || teachersMaxThreeConsecutiveDaysPercentages[i]>=0
		 || teachersMaxTwoConsecutiveMorningsPercentage[i]>=0 || teachersMaxTwoConsecutiveAfternoonsPercentage[i]>=0
		 || teachersMorningIntervalMaxDaysPerWeekMaxDays[i].count()>0 || teachersAfternoonIntervalMaxDaysPerWeekMaxDays[i].count()>0)
			return true;
	for(int i=0; i<gt.rules.nInternalSubgroups; i++)
		if(subgroupsMaxMorningsPerWeekMaxMornings[i]>=0 || subgroupsMaxAfternoonsPerWeekMaxAfternoons[i]>=0
		 || subgroupsMaxRealDaysPerWeekMaxDays[i]>=0 || subgroupsMaxThreeConsecutiveDaysPercentages[i]>=0
		 || subgroupsMorningIntervalMaxDaysPerWeekMaxDays[i].count()>0 || subgroupsAfternoonIntervalMaxDaysPerWeekMaxDays[i].count()>0)
			return true;
	return false;
}

// Whether there are limits on single gaps of mornings or afternoons, or on the changes of building or room in a real day.
static bool trialHasSingle(){
	for(int i=0; i<gt.rules.nInternalTeachers; i++)
		if(maxBuildingChangesPerRealDayForTeachersMaxChanges[i]>=0 || maxRoomChangesPerRealDayForTeachersMaxChanges[i]>=0
		 || maxBuildingChangesPerRealDayInIntervalForTeachersMaxChanges[i].count()+maxRoomChangesPerRealDayInIntervalForTeachersMaxChanges[i].count()>0)
			return true;
	for(int i=0; i<gt.rules.nInternalSubgroups; i++)
		if(subgroupsMaxSingleEarlyMorningGapsMaxGaps[i]>=0 || subgroupsMaxSingleEarlyAfternoonGapsMaxGaps[i]>=0
		 || subgroupsMaxSingleGapsBetweenMorningAndAfternoonMaxGaps[i]>=0
		 || maxBuildingChangesPerRealDayForSubgroupsMaxChanges[i]>=0 || maxRoomChangesPerRealDayForSubgroupsMaxChanges[i]>=0
		 || maxBuildingChangesPerRealDayInIntervalForStudentsMaxChanges[i].count()+maxRoomChangesPerRealDayInIntervalForStudentsMaxChanges[i].count()>0)
			return true;
	return false;
}

// Whether there are early beginnings, or least hours or days, of mornings, afternoons or real days.
static bool trialHasLeast(){
	for(int i=0; i<gt.rules.nInternalTeachers; i++)
		if(teachersMorningsEarlyMaxBeginningsAtSecondHourMaxBeginnings[i]>=0 || teachersAfternoonsEarlyMaxBeginningsAtSecondHourMaxBeginnings[i]>=0
		 || teachersMinHoursDailyMinHours[i][0]!=teachersMinHoursDailyMinHours[i][1] || teachersMinHoursPerAfternoonMinHours[i]>=0
		 || teachersMinHoursDailyRealDaysMinHours[i]>=0 || teachersMinRealDaysPerWeekMinDays[i]>=0
		 || teachersMinMorningsPerWeekMinMornings[i]>=0 || teachersMinAfternoonsPerWeekMinAfternoons[i]>=0)
			return true;
	for(int i=0; i<gt.rules.nInternalSubgroups; i++)
		if(subgroupsMorningsEarlyMaxBeginningsAtSecondHourMaxBeginnings[i]>=0 || subgroupsAfternoonsEarlyMaxBeginningsAtSecondHourMaxBeginnings[i]>=0
		 || subgroupsMinHoursDailyMinHours[i][0]!=subgroupsMinHoursDailyMinHours[i][1] || subgroupsMinHoursPerAfternoonMinHours[i]>=0
		 || !subgroupsMinHoursPerMorningAllowEmptyMornings[i] || !subgroupsMinHoursPerAfternoonAllowEmptyAfternoons[i]
		 || subgroupsMinMorningsPerWeekMinMornings[i]>=0 || subgroupsMinAfternoonsPerWeekMinAfternoons[i]>=0)
			return true;
	return false;
}

// Whether there is a limit on real days, or on the gaps or hours of afternoons.
static bool trialHasRealDays(){
	for(int i=0; i<gt.rules.nInternalTeachers; i++)
		if(teachersMaxHoursPerAllAfternoonsMaxHours[i]>=0 || teacherConstrainedToZeroGapsPerAfternoon[i]
		 || teachersMinRestingHoursBetweenMorningAndAfternoonMinHours[i]>=0 || teachersMaxSpanPerRealDayMaxSpan[i]>=0
		 || teachersMaxHoursDailyRealDaysMaxHours1[i]>=0 || teachersMaxGapsPerMorningAndAfternoonMaxGaps[i]>=0
		 || teachersMaxGapsPerRealDayMaxGaps[i]>=0 || teachersMaxGapsPerWeekForRealDaysMaxGaps[i]>=0)
			return true;
	for(int i=0; i<gt.rules.nInternalSubgroups; i++)
		if(subgroupsMaxHoursPerAllAfternoonsMaxHours[i]>=0 || subgroupsMaxHoursContinuouslyRealDaysMaxHours1[i]>=0
		 || subgroupsMinRestingHoursBetweenMorningAndAfternoonMinHours[i]>=0 || subgroupsMaxSpanPerRealDayMaxSpan[i]>=0
		 || subgroupsMaxHoursDailyRealDaysMaxHours1[i]>=0
		 || subgroupsMaxGapsPerRealDayMaxGaps[i]>=0 || subgroupsMaxGapsPerWeekForRealDaysMaxGaps[i]>=0)
			return true;
	return false;
}

static bool trialHasChosen(){
	Rules& r=gt.rules;
	for(int i=0; i<r.nInternalActivities; i++)
		if(apometsListForActivity[i].count()+apomesotsListForActivity[i].count()+aomsotsfsListForActivity[i].count()+aomtsListForActivity[i].count()
		 +aomintsListForActivity[i].count()+amsistsListForActivity[i].count()+aminsistsListForActivity[i].count()+amatfsistsListForActivity[i].count()
		 +amtnosistsListForActivity[i].count()>0)
			return true;
	for(int t=0; t<r.nInternalTeachers; t++)
		if(teachersPairOfMutuallyExclusiveTimeSlotsDay1[t].count()+tpomesotsListForTeacher[t].count()+tomsotsfsListForTeacher[t].count()
		 +tmsgistsListForTeacher[t].count()>0 || teachersMaxSingleEarlyGapsMaxGaps[t]>=0)
			return true;
	for(int s=0; s<r.nInternalSubgroups; s++)
		if(subgroupsPairOfMutuallyExclusiveTimeSlotsDay1[s].count()+spomesotsListForSubgroup[s].count()+somsotsfsListForSubgroup[s].count()
		 +smsgistsListForSubgroup[s].count()>0 || subgroupsMaxSingleEarlyGapsMaxGaps[s]>=0)
			return true;
	return false;
}

static void trialChosen(FILE* f){
	Rules& r=gt.rules;
	int days=r.nDaysPerWeek, teachers=r.nInternalTeachers, subgroups=r.nInternalSubgroups;
	TrialChosen x;
	for(int i=0; i<r.nInternalActivities; i++)
		x.of.append(QList<int>());
	auto teachersOf=[&r](int i) -> const QList<int>& { return r.internalActivitiesList[i].iTeachersList; };
	auto subgroupsOf=[&r](int i) -> const QList<int>& { return r.internalActivitiesList[i].iSubgroupsList; };
	for(const auto& item : apometsList){
		x.start(0, 0, 0);
		x.set({item.day1+item.hour1*days}, 0);
		x.set({item.day2+item.hour2*days}, 1);
		x.activities(item.activitiesList);
	}
	for(const auto& item : apomesotsList){
		x.start(1, 0, 0);
		x.set(item.timeSlotsList1, 0);
		x.set(item.timeSlotsList2, 1);
		x.activities(item.activitiesList);
	}
	for(const auto& item : aomsotsfsList){
		x.start(2, 0, item.maxOccupiedSets);
		for(int k=0; k<item.listOfLists.count(); k++)
			x.set(item.listOfLists.at(k), k);
		x.activities(item.listOfActivities);
	}
	auto pairs=[&x, days](int kind, int count, auto people, Matrix1D<QList<int>>& d1, Matrix1D<QList<int>>& h1, Matrix1D<QList<int>>& d2, Matrix1D<QList<int>>& h2){
		int first=int(x.kind.count());
		for(int p=0; p<count; p++)
			for(int k=0; k<d1[p].count(); k++){
				x.start(kind, p, 0);
				x.set({d1[p].at(k)+h1[p].at(k)*days}, 0);
				x.set({d2[p].at(k)+h2[p].at(k)*days}, 1);
			}
		x.persons(first, count, people);
	};
	auto pairsOfSets=[&x](int kind, int count, auto people, auto& listFor){
		int first=int(x.kind.count());
		for(int p=0; p<count; p++)
			for(const auto* item : std::as_const(listFor[p])){
				x.start(kind, p, 0);
				x.set(item->list1, 0);
				x.set(item->list2, 1);
			}
		x.persons(first, count, people);
	};
	auto maxSets=[&x](int kind, int count, auto people, auto& listFor){
		int first=int(x.kind.count());
		for(int p=0; p<count; p++)
			for(const auto* item : std::as_const(listFor[p])){
				x.start(kind, p, item->maxOccupiedSets);
				for(int k=0; k<item->listOfLists.count(); k++)
					x.set(item->listOfLists.at(k), k);
			}
		x.persons(first, count, people);
	};
	auto gaps=[&x](int kind, int count, auto people, auto& listFor){
		int first=int(x.kind.count());
		for(int p=0; p<count; p++)
			for(const auto* item : std::as_const(listFor[p])){
				x.start(kind, p, item->maxSingleGaps);
				x.set(item->selectedTimeSlotsList, 0);
			}
		x.persons(first, count, people);
	};
	pairs(3, teachers, teachersOf, teachersPairOfMutuallyExclusiveTimeSlotsDay1, teachersPairOfMutuallyExclusiveTimeSlotsHour1,
	 teachersPairOfMutuallyExclusiveTimeSlotsDay2, teachersPairOfMutuallyExclusiveTimeSlotsHour2);
	pairs(4, subgroups, subgroupsOf, subgroupsPairOfMutuallyExclusiveTimeSlotsDay1, subgroupsPairOfMutuallyExclusiveTimeSlotsHour1,
	 subgroupsPairOfMutuallyExclusiveTimeSlotsDay2, subgroupsPairOfMutuallyExclusiveTimeSlotsHour2);
	pairsOfSets(5, teachers, teachersOf, tpomesotsListForTeacher);
	pairsOfSets(6, subgroups, subgroupsOf, spomesotsListForSubgroup);
	gaps(7, subgroups, subgroupsOf, smsgistsListForSubgroup);
	maxSets(8, teachers, teachersOf, tomsotsfsListForTeacher);
	maxSets(9, subgroups, subgroupsOf, somsotsfsListForSubgroup);
	gaps(10, teachers, teachersOf, tmsgistsListForTeacher);
	for(const auto& item : amsistsList){
		x.start(11, 0, item.maxSimultaneous);
		x.set(item.selectedTimeSlotsList, 0);
		x.activities(item.activitiesList);
	}
	for(const auto& item : aomtsList){
		x.start(12, 0, item.maxOccupiedTimeSlots);
		x.set(item.selectedTimeSlotsList, 0);
		x.activities(item.activitiesList);
	}
	for(const auto& item : amatfsistsList){
		x.start(13, 0, item.maxTags);
		x.set(item.selectedTimeSlotsList, 0);
		QList<int> acts=trialSorted(item.activitiesSet), tags=trialSorted(item.activityTagsSet);
		x.activities(acts);
		// The place of the activity's tag among those of the constraint.
		for(int k=0; k<acts.count(); k++)
			for(int tag=0; tag<tags.count(); tag++)
				if(r.internalActivitiesList[acts.at(k)].iActivityTagsSet.contains(tags.at(tag)))
					x.labels[x.labels.count()-acts.count()+k]=tag;
	}
	for(const auto& item : amtnosistsList){
		x.start(14, 0, item.maxNumberOfStudents);
		x.set(item.selectedTimeSlotsList, 0);
		x.activities(item.activitiesList);
		for(int k=0; k<item.activitiesList.count(); k++)
			x.labels[x.labels.count()-item.activitiesList.count()+k]=r.internalActivitiesList[item.activitiesList.at(k)].nTotalStudents;
	}
	for(const auto& item : aomintsList){
		x.start(15, 0, item.minOccupiedTimeSlots);
		x.set(item.selectedTimeSlotsList, 0);
		x.activities(item.activitiesList);
	}
	for(const auto& item : aminsistsList){
		x.start(16, 0, item.minSimultaneous, item.allowEmptySlots);
		x.set(item.selectedTimeSlotsList, 0);
		x.activities(item.activitiesList);
	}
	for(const auto& item : amtfsistsList){
		x.start(17, 0, item.maxActivities);
		x.set(trialSorted(item.selectedTimeSlotsSet), 0);
		x.activities(item.activitiesList);
	}
	for(const auto& item : amiatList){
		x.start(18, 0, item.maxActivitiesInATerm);
		x.activities(item.activitiesList);
	}
	for(const auto& item : aminiatList){
		x.start(19, 0, item.minActivitiesInATerm, item.allowEmptyTerms);
		x.activities(item.activitiesList);
	}
	for(const auto& item : aomtList){
		x.start(20, 0, item.maxOccupiedTerms);
		x.activities(item.activitiesList);
	}
	for(const auto& item : assabList){
		x.start(21, 0, 0);
		x.set(trialSorted(item.oTimeSlotsSet), 0);
		x.activities(item.activitiesAList+item.activitiesBList);
	}
	std::fprintf(f, "%d\n", int(x.kind.count()));
	for(const QList<int>* column : {&x.kind, &x.who, &x.limit, &x.empty})
		trialList(f, *column, false);
	for(const QList<int>& acts : std::as_const(x.acts))
		trialList(f, acts, true);
	trialList(f, x.labels, false);
	for(const QList<int>& slots : std::as_const(x.slots))
		trialList(f, slots, true);
	trialList(f, x.parts, false);
	for(const QList<int>& of : std::as_const(x.of))
		trialList(f, of, true);
	for(int t=0; t<teachers; t++)
		std::fprintf(f, "%d ", teachersMaxSingleEarlyGapsMaxGaps[t]);
	std::fprintf(f, "\n");
	for(int s=0; s<subgroups; s++)
		std::fprintf(f, "%d ", subgroupsMaxSingleEarlyGapsMaxGaps[s]);
	std::fprintf(f, "\n");
}

// Whether there is a constraint about rooms or buildings other than those that say which rooms are available and which an activity can have.
static bool trialHasPlaces(){
	Rules& r=gt.rules;
	for(int i=0; i<r.nInternalSpaceConstraints; i++){
		int type=r.internalSpaceConstraintsList[i]->type;
		bool other=type==CONSTRAINT_BASIC_COMPULSORY_SPACE || type==CONSTRAINT_ROOM_NOT_AVAILABLE_TIMES
		 || (type>=CONSTRAINT_ACTIVITY_PREFERRED_ROOM && type<=CONSTRAINT_SUBJECT_ACTIVITY_TAG_PREFERRED_ROOMS)
		 || type==CONSTRAINT_ACTIVITY_TAG_PREFERRED_ROOM || type==CONSTRAINT_ACTIVITY_TAG_PREFERRED_ROOMS;
		if(!other)
			return true;
	}
	return false;
}

// How many intervals there are, which of them each person has, and then the most, the first hour and the hour after each.
static void trialWithin(FILE* f, int count, Matrix1D<QList<int>>& most, Matrix1D<QList<int>>& start, Matrix1D<QList<int>>& end){
	int next=0;
	QList<QList<int>> of;
	for(int p=0; p<count; p++){
		QList<int> own;
		for(int k=0; k<most[p].count(); k++)
			own.append(next++);
		of.append(own);
	}
	std::fprintf(f, "%d\n", next);
	for(const QList<int>& own : std::as_const(of))
		trialList(f, own, true);
	for(Matrix1D<QList<int>>* numbers : {&most, &start, &end}){
		for(int p=0; p<count; p++)
			for(int x : std::as_const((*numbers)[p]))
				std::fprintf(f, "%d ", x);
		std::fprintf(f, "\n");
	}
}

static void trialChanges(FILE* f, int count, Matrix1D<int>& week, Matrix1D<int>& day, Matrix1D<int>& gaps, Matrix1D<QList<int>>& most, Matrix1D<QList<int>>& start,
 Matrix1D<QList<int>>& end){
	for(Matrix1D<int>* limits : {&week, &day, &gaps}){
		for(int p=0; p<count; p++)
			std::fprintf(f, "%d ", (*limits)[p]);
		std::fprintf(f, "\n");
	}
	trialWithin(f, count, most, start, end);
}

// How many sets of activities there are, the sets, and for each activity those that it is in.
template<typename L> static void trialSets(FILE* f, const L& items){
	QList<QList<int>> of;
	for(int i=0; i<gt.rules.nInternalActivities; i++)
		of.append(QList<int>());
	int k=0;
	std::fprintf(f, "%d\n", int(items.size()));
	for(const auto& item : items){
		trialList(f, item.activitiesList, true);
		for(int a : std::as_const(item.activitiesList))
			of[a].append(k);
		k++;
	}
	for(const QList<int>& own : std::as_const(of))
		trialList(f, own, true);
}

// The constraints about chosen slots of rooms, each with its kind, limit, slots and the set of each slot, and the most tags in a room.
static void trialRoomRules(FILE* f){
	Rules& r=gt.rules;
	int days=r.nDaysPerWeek;
	TrialChosen x;
	for(int m=0; m<r.nInternalRooms; m++){
		for(int k=0; k<roomsPairOfMutuallyExclusiveTimeSlotsDay1[m].count(); k++){
			x.start(0, m, 0);
			x.set({roomsPairOfMutuallyExclusiveTimeSlotsDay1[m].at(k)+roomsPairOfMutuallyExclusiveTimeSlotsHour1[m].at(k)*days}, 0);
			x.set({roomsPairOfMutuallyExclusiveTimeSlotsDay2[m].at(k)+roomsPairOfMutuallyExclusiveTimeSlotsHour2[m].at(k)*days}, 1);
		}
		for(const auto* item : std::as_const(rpomesotsListForRoom[m])){
			x.start(1, m, 0);
			x.set(item->list1, 0);
			x.set(item->list2, 1);
		}
		for(const auto* item : std::as_const(romsotsfsListForRoom[m])){
			x.start(2, m, item->maxOccupiedSets);
			for(int k=0; k<item->listOfLists.count(); k++)
				x.set(item->listOfLists.at(k), k);
		}
	}
	std::fprintf(f, "%d\n", int(x.kind.count()));
	trialList(f, x.kind, false);
	trialList(f, x.limit, false);
	for(const QList<int>& slots : std::as_const(x.slots))
		trialList(f, slots, true);
	trialList(f, x.parts, false);
	for(int m=0; m<r.nInternalRooms; m++){
		QList<int> own;
		for(int k=0; k<x.who.count(); k++)
			if(x.who.at(k)==m)
				own.append(k);
		trialList(f, own, true);
	}
	QList<int> week, most;
	QList<QSet<int>> sets;
	QList<QList<int>> of;
	for(int m=0; m<r.nInternalRooms; m++)
		of.append(QList<int>());
	auto add=[&](int room, int days, int limit, const QSet<int>& set){
		for(int m=0; m<r.nInternalRooms; m++)
			if(room<0 || room==m)
				of[m].append(int(week.count()));
		week.append(days);
		most.append(limit);
		sets.append(set);
	};
	for(int i=0; i<r.nInternalSpaceConstraints; i++){
		SpaceConstraint* c=r.internalSpaceConstraintsList[i];
		if(c->type==CONSTRAINT_ROOM_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET){
			auto* one=(ConstraintRoomMaxActivityTagsPerDayFromSet*)c;
			add(one->room_ID, 0, one->maxTags, one->internalTagsSet);
		}
		else if(c->type==CONSTRAINT_ROOMS_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET){
			auto* one=(ConstraintRoomsMaxActivityTagsPerDayFromSet*)c;
			add(-1, 0, one->maxTags, one->internalTagsSet);
		}
		else if(c->type==CONSTRAINT_ROOM_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET){
			auto* one=(ConstraintRoomMaxActivityTagsPerRealDayFromSet*)c;
			add(one->room_ID, 2, one->maxTags, one->internalTagsSet);
		}
		else if(c->type==CONSTRAINT_ROOMS_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET){
			auto* one=(ConstraintRoomsMaxActivityTagsPerRealDayFromSet*)c;
			add(-1, 2, one->maxTags, one->internalTagsSet);
		}
		else if(c->type==CONSTRAINT_ROOM_MAX_ACTIVITY_TAGS_PER_WEEK_FROM_SET){
			auto* one=(ConstraintRoomMaxActivityTagsPerWeekFromSet*)c;
			add(one->room_ID, 1, one->maxTags, one->internalTagsSet);
		}
		else if(c->type==CONSTRAINT_ROOMS_MAX_ACTIVITY_TAGS_PER_WEEK_FROM_SET){
			auto* one=(ConstraintRoomsMaxActivityTagsPerWeekFromSet*)c;
			add(-1, 1, one->maxTags, one->internalTagsSet);
		}
	}
	std::fprintf(f, "%d\n", int(week.count()));
	trialList(f, week, false);
	trialList(f, most, false);
	// For each activity its tag in the set and 1 more, or 0.
	for(const QSet<int>& set : std::as_const(sets)){
		for(int i=0; i<r.nInternalActivities; i++){
			int own=0;
			for(int tag : std::as_const(r.internalActivitiesList[i].iActivityTagsSet))
				if(set.contains(tag))
					own=tag+1;
			std::fprintf(f, "%d ", own);
		}
		std::fprintf(f, "\n");
	}
	for(const QList<int>& own : std::as_const(of))
		trialList(f, own, true);
}

static void trialTeacherRooms(FILE* f){
	Rules& r=gt.rules;
	for(int m=0; m<r.nInternalRooms; m++)
		std::fprintf(f, "%d ", roomsMaxActivitiesPerTeacher[m]);
	std::fprintf(f, "\n");
	for(int m=0; m<r.nInternalRooms; m++)
		std::fprintf(f, "%d ", keepSameRoomInABuilding[m] ? 1 : 0);
	std::fprintf(f, "\n");
	QList<int> room, most, keep, offRoom, offSlot;
	QList<long long> offWeight;
	QList<QList<int>> of, offOf;
	for(int t=0; t<r.nInternalTeachers; t++){
		QList<int> own, offOwn;
		for(int m=0; m<r.nInternalRooms; m++){
			int limit=teacherMaxActivitiesInRoomHashMaxActivities.value(QPair<int, int>(t, m), -1);
			if(limit>=0){
				own.append(int(room.count()));
				room.append(m);
				most.append(limit);
				keep.append(teacherMaxActivitiesInRoomHashSameBuilding.value(QPair<int, int>(t, m), false) ? 1 : 0);
			}
			if(!notAllowedTeacherRoomTimePercentages.isEmpty())
				for(int slot=0; slot<r.nHoursPerWeek; slot++){
					double w=notAllowedTeacherRoomTimePercentages.value(QPair<qint64, qint64>(teacherRoomQInt64Combination(t, m),
					 dayHourQInt64Combination(slot%r.nDaysPerWeek, slot/r.nDaysPerWeek)), -1);
					if(w>=0){
						offOwn.append(int(offRoom.count()));
						offRoom.append(m);
						offSlot.append(slot);
						offWeight.append(trialWeight(w));
					}
				}
		}
		of.append(own);
		offOf.append(offOwn);
	}
	std::fprintf(f, "%d\n", int(room.count()));
	for(const QList<int>& own : std::as_const(of))
		trialList(f, own, true);
	for(const QList<int>* column : {&room, &most, &keep})
		trialList(f, *column, false);
	std::fprintf(f, "%d\n", int(offRoom.count()));
	for(const QList<int>& own : std::as_const(offOf))
		trialList(f, own, true);
	trialList(f, offRoom, false);
	trialList(f, offSlot, false);
	trialList(f, offWeight, false);
}

// The other constraints about rooms and buildings.
static void trialPlaces(FILE* f){
	Rules& r=gt.rules;
	std::fprintf(f, "%d\n", r.nInternalBuildings);
	for(int m=0; m<r.nInternalRooms; m++)
		std::fprintf(f, "%d ", r.internalRoomsList[m]->buildingIndex);
	std::fprintf(f, "\n");
	trialChanges(f, r.nInternalSubgroups, maxBuildingChangesPerWeekForStudentsMaxChanges, maxBuildingChangesPerDayForStudentsMaxChanges,
	 minGapsBetweenBuildingChangesForStudentsMinGaps, maxBuildingChangesPerDayInIntervalForStudentsMaxChanges,
	 maxBuildingChangesPerDayInIntervalForStudentsIntervalStart, maxBuildingChangesPerDayInIntervalForStudentsIntervalEnd);
	trialChanges(f, r.nInternalTeachers, maxBuildingChangesPerWeekForTeachersMaxChanges, maxBuildingChangesPerDayForTeachersMaxChanges,
	 minGapsBetweenBuildingChangesForTeachersMinGaps, maxBuildingChangesPerDayInIntervalForTeachersMaxChanges,
	 maxBuildingChangesPerDayInIntervalForTeachersIntervalStart, maxBuildingChangesPerDayInIntervalForTeachersIntervalEnd);
	trialChanges(f, r.nInternalSubgroups, maxRoomChangesPerWeekForStudentsMaxChanges, maxRoomChangesPerDayForStudentsMaxChanges,
	 minGapsBetweenRoomChangesForStudentsMinGaps, maxRoomChangesPerDayInIntervalForStudentsMaxChanges,
	 maxRoomChangesPerDayInIntervalForStudentsIntervalStart, maxRoomChangesPerDayInIntervalForStudentsIntervalEnd);
	trialChanges(f, r.nInternalTeachers, maxRoomChangesPerWeekForTeachersMaxChanges, maxRoomChangesPerDayForTeachersMaxChanges,
	 minGapsBetweenRoomChangesForTeachersMinGaps, maxRoomChangesPerDayInIntervalForTeachersMaxChanges,
	 maxRoomChangesPerDayInIntervalForTeachersIntervalStart, maxRoomChangesPerDayInIntervalForTeachersIntervalEnd);
	trialSets(f, aomdrList);
	for(const auto& item : aomdrList)
		std::fprintf(f, "%d ", item.maxDifferentRooms);
	std::fprintf(f, "\n");
	trialSets(f, asricList);
	trialRoomRules(f);
	trialTeacherRooms(f);
	// The least activities in each building, and when each is closed or has a break.
	for(int b=0; b<r.nInternalBuildings; b++)
		std::fprintf(f, "%d ", buildingsMinActivitiesInEachAvailableTimeSlotMinActivities[b]);
	std::fprintf(f, "\n");
	bool least=haveBuildingsMinActivitiesInEachAvailableTimeSlot;
	for(int b=0; b<r.nInternalBuildings; b++){
		for(int slot=0; slot<r.nHoursPerWeek; slot++){
			int d=slot%r.nDaysPerWeek, h=slot/r.nDaysPerWeek;
			std::fprintf(f, "%d ", least && (breakDayHour[d][h] || buildingNotAvailableDayHour[b][d][h]) ? 1 : 0);
		}
		std::fprintf(f, "\n");
	}
	for(int i=0; i<r.nInternalActivities; i++)
		std::fprintf(f, "%d ", least && activityHasInvolvementInBuildingConstraintMinActivities[i] ? 1 : 0);
	std::fprintf(f, "\n");
}

// Whether an activity can have a virtual room.
static bool trialHasReal(){
	if(trialHasRooms())
		for(int i=0; i<gt.rules.nInternalRooms; i++)
			if(gt.rules.internalRoomsList[i]->isVirtual)
				return true;
	return false;
}

// The sets of real rooms, those of each virtual room, for each activity the real rooms that it can have, none for any, and which activities are
// fixed in space.
static void trialReal(FILE* f){
	Rules& r=gt.rules;
	int count=0;
	for(int m=0; m<r.nInternalRooms; m++)
		count+=int(r.internalRoomsList[m]->rrsl.count());
	std::fprintf(f, "%d\n", count);
	for(int m=0; m<r.nInternalRooms; m++)
		for(const QList<int>& set : std::as_const(r.internalRoomsList[m]->rrsl))
			trialList(f, set, true);
	int next=0;
	for(int m=0; m<r.nInternalRooms; m++){
		QList<int> own;
		for(int k=0; k<r.internalRoomsList[m]->rrsl.count(); k++)
			own.append(next++);
		trialList(f, own, true);
	}
	for(int i=0; i<r.nInternalActivities; i++){
		QList<int> own(preferredRealRooms[i].constBegin(), preferredRealRooms[i].constEnd());
		std::stable_sort(own.begin(), own.end());
		trialList(f, own, true);
	}
	for(int i=0; i<r.nInternalActivities; i++)
		std::fprintf(f, "%d ", fixedSpaceActivity[i] ? 1 : 0);
	std::fprintf(f, "\n");
}

static int trialBothHalves(int behavior){
	switch(behavior){
		case TEACHER_MORNING_OR_EXCLUSIVELY_AFTERNOON: return 0;
		case TEACHER_ONE_DAY_EXCEPTION: return 1;
		case TEACHER_TWO_DAYS_EXCEPTION: return 2;
		case TEACHER_THREE_DAYS_EXCEPTION: return 3;
		case TEACHER_FOUR_DAYS_EXCEPTION: return 4;
		case TEACHER_FIVE_DAYS_EXCEPTION: return 5;
		default: return -1;
	}
}

static void trialDump(Generate& gen){
	const char* path=std::getenv("FET_TRIAL_DUMP");
	if(path==nullptr)
		return;
	Rules& r=gt.rules;
	for(TimeConstraint* c : std::as_const(r.timeConstraintsList))
		if(c->type!=CONSTRAINT_BASIC_COMPULSORY_TIME && c->type!=CONSTRAINT_MIN_DAYS_BETWEEN_ACTIVITIES && c->type!=CONSTRAINT_BREAK_TIMES
		 && c->type!=CONSTRAINT_TEACHER_NOT_AVAILABLE_TIMES && c->type!=CONSTRAINT_STUDENTS_SET_NOT_AVAILABLE_TIMES
		 && c->type!=CONSTRAINT_TEACHER_MAX_GAPS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MAX_GAPS_PER_WEEK
		 // Since 5b: preferred times, which only change notAllowedTimesPercentages.
		 && c->type!=CONSTRAINT_ACTIVITY_PREFERRED_STARTING_TIME && c->type!=CONSTRAINT_ACTIVITY_PREFERRED_STARTING_TIMES
		 && c->type!=CONSTRAINT_ACTIVITY_PREFERRED_TIME_SLOTS && c->type!=CONSTRAINT_ACTIVITIES_PREFERRED_STARTING_TIMES
		 && c->type!=CONSTRAINT_ACTIVITIES_PREFERRED_TIME_SLOTS
		 // Since 5b: students' gaps and early beginnings, which only the dump of version 3 has. The trial doesn't run them.
		 && c->type!=CONSTRAINT_STUDENTS_MAX_GAPS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_SET_MAX_GAPS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR
		 && c->type!=CONSTRAINT_STUDENTS_SET_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR
		 // Since 5b: min hours daily, also only in version 3.
		 && c->type!=CONSTRAINT_TEACHER_MIN_HOURS_DAILY && c->type!=CONSTRAINT_TEACHERS_MIN_HOURS_DAILY
		 && c->type!=CONSTRAINT_STUDENTS_MIN_HOURS_DAILY && c->type!=CONSTRAINT_STUDENTS_SET_MIN_HOURS_DAILY
		 // Since 5b: max hours daily, also only in version 3.
		 && c->type!=CONSTRAINT_TEACHER_MAX_HOURS_DAILY && c->type!=CONSTRAINT_TEACHERS_MAX_HOURS_DAILY
		 && c->type!=CONSTRAINT_STUDENTS_MAX_HOURS_DAILY && c->type!=CONSTRAINT_STUDENTS_SET_MAX_HOURS_DAILY
		 // Since 5b: teachers' max days per week, also only in version 3.
		 && c->type!=CONSTRAINT_TEACHER_MAX_DAYS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MAX_DAYS_PER_WEEK
		 // Since 5c: students' max days per week, only in version 4.
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_DAYS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_MAX_DAYS_PER_WEEK
		 // Since 5d: activities that start together or must not overlap, only in version 5.
		 && c->type!=CONSTRAINT_ACTIVITIES_SAME_STARTING_TIME && c->type!=CONSTRAINT_ACTIVITIES_SAME_STARTING_HOUR
		 && c->type!=CONSTRAINT_ACTIVITIES_SAME_STARTING_DAY && c->type!=CONSTRAINT_ACTIVITIES_NOT_OVERLAPPING
		 // Since 5g: gaps per day, max hours continuously and two activities consecutive, only in version 7.
		 && c->type!=CONSTRAINT_TEACHER_MAX_GAPS_PER_DAY && c->type!=CONSTRAINT_TEACHERS_MAX_GAPS_PER_DAY
		 && c->type!=CONSTRAINT_TEACHER_MAX_HOURS_CONTINUOUSLY && c->type!=CONSTRAINT_TEACHERS_MAX_HOURS_CONTINUOUSLY
		 && c->type!=CONSTRAINT_STUDENTS_MAX_HOURS_CONTINUOUSLY && c->type!=CONSTRAINT_STUDENTS_SET_MAX_HOURS_CONTINUOUSLY
		 && c->type!=CONSTRAINT_TWO_ACTIVITIES_CONSECUTIVE
		 // Since 5h: preferred times of subactivities, which only change notAllowedTimesPercentages; and gaps between activities and
		 // the end of the students' day, only in version 8.
		 && c->type!=CONSTRAINT_SUBACTIVITIES_PREFERRED_STARTING_TIMES && c->type!=CONSTRAINT_SUBACTIVITIES_PREFERRED_TIME_SLOTS
		 && c->type!=CONSTRAINT_MIN_GAPS_BETWEEN_ACTIVITIES
		 && c->type!=CONSTRAINT_ACTIVITY_ENDS_STUDENTS_DAY && c->type!=CONSTRAINT_ACTIVITIES_END_STUDENTS_DAY
		 // Since 5i: tags that must not overlap, which only change the lists of version 5; and the other relations between activities and the
		 // other ends of a day, only in version 9.
		 && c->type!=CONSTRAINT_ACTIVITY_TAGS_NOT_OVERLAPPING
		 && c->type!=CONSTRAINT_MAX_DAYS_BETWEEN_ACTIVITIES && c->type!=CONSTRAINT_MAX_DAYS_BETWEEN_EACH_PAIR_OF_CONSECUTIVE_ACTIVITIES
		 && c->type!=CONSTRAINT_ACTIVITIES_MAX_HOURLY_SPAN && c->type!=CONSTRAINT_ACTIVITIES_OVERLAP_COMPLETELY_OR_DO_NOT_OVERLAP
		 && c->type!=CONSTRAINT_TWO_ACTIVITIES_GROUPED && c->type!=CONSTRAINT_THREE_ACTIVITIES_GROUPED
		 && c->type!=CONSTRAINT_TWO_ACTIVITIES_ORDERED && c->type!=CONSTRAINT_TWO_SETS_OF_ACTIVITIES_ORDERED
		 && c->type!=CONSTRAINT_TWO_ACTIVITIES_ORDERED_IF_SAME_DAY
		 && c->type!=CONSTRAINT_ACTIVITY_BEGINS_STUDENTS_DAY && c->type!=CONSTRAINT_ACTIVITIES_BEGIN_STUDENTS_DAY
		 && c->type!=CONSTRAINT_ACTIVITY_BEGINS_TEACHERS_DAY && c->type!=CONSTRAINT_ACTIVITIES_BEGIN_TEACHERS_DAY
		 && c->type!=CONSTRAINT_ACTIVITY_ENDS_TEACHERS_DAY && c->type!=CONSTRAINT_ACTIVITIES_END_TEACHERS_DAY
		 && c->type!=CONSTRAINT_ACTIVITY_BEGINS_OR_ENDS_STUDENTS_DAY && c->type!=CONSTRAINT_ACTIVITIES_BEGIN_OR_END_STUDENTS_DAY
		 && c->type!=CONSTRAINT_ACTIVITY_BEGINS_OR_ENDS_TEACHERS_DAY && c->type!=CONSTRAINT_ACTIVITIES_BEGIN_OR_END_TEACHERS_DAY
		 // Since 5j: more limits on the days and hours of a person's week, only in version 10.
		 && c->type!=CONSTRAINT_TEACHER_INTERVAL_MAX_DAYS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_INTERVAL_MAX_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_INTERVAL_MAX_DAYS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_SET_INTERVAL_MAX_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHER_MAX_HOURS_DAILY_IN_INTERVAL && c->type!=CONSTRAINT_TEACHERS_MAX_HOURS_DAILY_IN_INTERVAL
		 && c->type!=CONSTRAINT_STUDENTS_MAX_HOURS_DAILY_IN_INTERVAL && c->type!=CONSTRAINT_STUDENTS_SET_MAX_HOURS_DAILY_IN_INTERVAL
		 && c->type!=CONSTRAINT_TEACHER_MAX_SPAN_PER_DAY && c->type!=CONSTRAINT_TEACHERS_MAX_SPAN_PER_DAY
		 && c->type!=CONSTRAINT_STUDENTS_MAX_SPAN_PER_DAY && c->type!=CONSTRAINT_STUDENTS_SET_MAX_SPAN_PER_DAY
		 && c->type!=CONSTRAINT_TEACHER_MIN_RESTING_HOURS && c->type!=CONSTRAINT_TEACHERS_MIN_RESTING_HOURS
		 && c->type!=CONSTRAINT_STUDENTS_MIN_RESTING_HOURS && c->type!=CONSTRAINT_STUDENTS_SET_MIN_RESTING_HOURS
		 && c->type!=CONSTRAINT_STUDENTS_MAX_GAPS_PER_DAY && c->type!=CONSTRAINT_STUDENTS_SET_MAX_GAPS_PER_DAY
		 && c->type!=CONSTRAINT_TEACHER_MIN_DAYS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MIN_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHER_NO_TWO_CONSECUTIVE_DAYS && c->type!=CONSTRAINT_TEACHERS_NO_TWO_CONSECUTIVE_DAYS
		 && c->type!=CONSTRAINT_TEACHER_ACTIVITY_TAG_MAX_HOURS_DAILY && c->type!=CONSTRAINT_TEACHERS_ACTIVITY_TAG_MAX_HOURS_DAILY
		 && c->type!=CONSTRAINT_STUDENTS_ACTIVITY_TAG_MAX_HOURS_DAILY && c->type!=CONSTRAINT_STUDENTS_SET_ACTIVITY_TAG_MAX_HOURS_DAILY
		 && c->type!=CONSTRAINT_TEACHER_ACTIVITY_TAG_MAX_HOURS_CONTINUOUSLY && c->type!=CONSTRAINT_TEACHERS_ACTIVITY_TAG_MAX_HOURS_CONTINUOUSLY
		 && c->type!=CONSTRAINT_STUDENTS_ACTIVITY_TAG_MAX_HOURS_CONTINUOUSLY && c->type!=CONSTRAINT_STUDENTS_SET_ACTIVITY_TAG_MAX_HOURS_CONTINUOUSLY
		 && c->type!=CONSTRAINT_TEACHER_ACTIVITY_TAG_MIN_HOURS_DAILY && c->type!=CONSTRAINT_TEACHERS_ACTIVITY_TAG_MIN_HOURS_DAILY
		 && c->type!=CONSTRAINT_STUDENTS_ACTIVITY_TAG_MIN_HOURS_DAILY && c->type!=CONSTRAINT_STUDENTS_SET_ACTIVITY_TAG_MIN_HOURS_DAILY
		 && c->type!=CONSTRAINT_TEACHER_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS && c->type!=CONSTRAINT_TEACHERS_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS
		 && c->type!=CONSTRAINT_STUDENTS_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS && c->type!=CONSTRAINT_STUDENTS_SET_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS
		 && c->type!=CONSTRAINT_TEACHER_MIN_GAPS_BETWEEN_ACTIVITY_TAG && c->type!=CONSTRAINT_TEACHERS_MIN_GAPS_BETWEEN_ACTIVITY_TAG
		 && c->type!=CONSTRAINT_STUDENTS_MIN_GAPS_BETWEEN_ACTIVITY_TAG && c->type!=CONSTRAINT_STUDENTS_SET_MIN_GAPS_BETWEEN_ACTIVITY_TAG
		 && c->type!=CONSTRAINT_TEACHER_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET && c->type!=CONSTRAINT_TEACHERS_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET
		 && c->type!=CONSTRAINT_STUDENTS_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET && c->type!=CONSTRAINT_STUDENTS_SET_MAX_ACTIVITY_TAGS_PER_DAY_FROM_SET
		 && c->type!=CONSTRAINT_TEACHER_MAX_ACTIVITY_TAG_CHANGES_PER_DAY && c->type!=CONSTRAINT_TEACHERS_MAX_ACTIVITY_TAG_CHANGES_PER_DAY
		 && c->type!=CONSTRAINT_STUDENTS_MAX_ACTIVITY_TAG_CHANGES_PER_DAY && c->type!=CONSTRAINT_STUDENTS_SET_MAX_ACTIVITY_TAG_CHANGES_PER_DAY
		 && c->type!=CONSTRAINT_TEACHER_MAX_ACTIVITY_TAG_CHANGES_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MAX_ACTIVITY_TAG_CHANGES_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_MAX_ACTIVITY_TAG_CHANGES_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_SET_MAX_ACTIVITY_TAG_CHANGES_PER_WEEK
		 // Since 5l: chosen time slots, only in version 12.
		 && c->type!=CONSTRAINT_TEACHER_PAIR_OF_MUTUALLY_EXCLUSIVE_TIME_SLOTS
		 && c->type!=CONSTRAINT_TEACHERS_PAIR_OF_MUTUALLY_EXCLUSIVE_TIME_SLOTS
		 && c->type!=CONSTRAINT_STUDENTS_SET_PAIR_OF_MUTUALLY_EXCLUSIVE_TIME_SLOTS
		 && c->type!=CONSTRAINT_STUDENTS_PAIR_OF_MUTUALLY_EXCLUSIVE_TIME_SLOTS
		 && c->type!=CONSTRAINT_ACTIVITIES_PAIR_OF_MUTUALLY_EXCLUSIVE_TIME_SLOTS
		 && c->type!=CONSTRAINT_TEACHER_PAIR_OF_MUTUALLY_EXCLUSIVE_SETS_OF_TIME_SLOTS
		 && c->type!=CONSTRAINT_TEACHERS_PAIR_OF_MUTUALLY_EXCLUSIVE_SETS_OF_TIME_SLOTS
		 && c->type!=CONSTRAINT_STUDENTS_SET_PAIR_OF_MUTUALLY_EXCLUSIVE_SETS_OF_TIME_SLOTS
		 && c->type!=CONSTRAINT_STUDENTS_PAIR_OF_MUTUALLY_EXCLUSIVE_SETS_OF_TIME_SLOTS
		 && c->type!=CONSTRAINT_ACTIVITIES_PAIR_OF_MUTUALLY_EXCLUSIVE_SETS_OF_TIME_SLOTS
		 && c->type!=CONSTRAINT_TEACHER_OCCUPIES_MAX_SETS_OF_TIME_SLOTS_FROM_SELECTION
		 && c->type!=CONSTRAINT_TEACHERS_OCCUPY_MAX_SETS_OF_TIME_SLOTS_FROM_SELECTION
		 && c->type!=CONSTRAINT_STUDENTS_SET_OCCUPIES_MAX_SETS_OF_TIME_SLOTS_FROM_SELECTION
		 && c->type!=CONSTRAINT_STUDENTS_OCCUPY_MAX_SETS_OF_TIME_SLOTS_FROM_SELECTION
		 && c->type!=CONSTRAINT_ACTIVITIES_OCCUPY_MAX_SETS_OF_TIME_SLOTS_FROM_SELECTION
		 && c->type!=CONSTRAINT_TEACHER_MAX_SINGLE_GAPS_IN_SELECTED_TIME_SLOTS
		 && c->type!=CONSTRAINT_TEACHERS_MAX_SINGLE_GAPS_IN_SELECTED_TIME_SLOTS
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_SINGLE_GAPS_IN_SELECTED_TIME_SLOTS
		 && c->type!=CONSTRAINT_STUDENTS_MAX_SINGLE_GAPS_IN_SELECTED_TIME_SLOTS
		 && c->type!=CONSTRAINT_TEACHER_MAX_SINGLE_EARLY_GAPS
		 && c->type!=CONSTRAINT_TEACHERS_MAX_SINGLE_EARLY_GAPS
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_SINGLE_EARLY_GAPS
		 && c->type!=CONSTRAINT_STUDENTS_MAX_SINGLE_EARLY_GAPS
		 && c->type!=CONSTRAINT_ACTIVITIES_MAX_SIMULTANEOUS_IN_SELECTED_TIME_SLOTS
		 && c->type!=CONSTRAINT_ACTIVITIES_OCCUPY_MAX_TIME_SLOTS_FROM_SELECTION
		 && c->type!=CONSTRAINT_ACTIVITIES_MAX_ACTIVITY_TAGS_FROM_SET_IN_SELECTED_TIME_SLOTS
		 && c->type!=CONSTRAINT_ACTIVITIES_MAX_TOTAL_NUMBER_OF_STUDENTS_IN_SELECTED_TIME_SLOTS
		 && c->type!=CONSTRAINT_ACTIVITIES_OCCUPY_MIN_TIME_SLOTS_FROM_SELECTION
		 && c->type!=CONSTRAINT_ACTIVITIES_MIN_SIMULTANEOUS_IN_SELECTED_TIME_SLOTS
		 // Since 5n: a preferred day, which only changes notAllowedTimesPercentages, and those of the modes for block planning and terms, only in
		 // version 15.
		 && c->type!=CONSTRAINT_ACTIVITY_PREFERRED_DAY && c->type!=CONSTRAINT_MAX_TOTAL_ACTIVITIES_FROM_SET_IN_SELECTED_TIME_SLOTS
		 && c->type!=CONSTRAINT_MAX_GAPS_BETWEEN_ACTIVITIES && c->type!=CONSTRAINT_TWO_SETS_OF_ACTIVITIES_SAME_SECTIONS
		 && c->type!=CONSTRAINT_ACTIVITIES_MAX_IN_A_TERM && c->type!=CONSTRAINT_ACTIVITIES_MIN_IN_A_TERM
		 && c->type!=CONSTRAINT_ACTIVITIES_OCCUPY_MAX_TERMS && c->type!=CONSTRAINT_MAX_TERMS_BETWEEN_ACTIVITIES
		 && c->type!=CONSTRAINT_TEACHER_MAX_HOURS_PER_TERM && c->type!=CONSTRAINT_TEACHERS_MAX_HOURS_PER_TERM
		 // Since 5o: those of Mornings-Afternoons, only in version 15.
		 && c->type!=CONSTRAINT_MIN_HALF_DAYS_BETWEEN_ACTIVITIES && c->type!=CONSTRAINT_MAX_HALF_DAYS_BETWEEN_ACTIVITIES
		 // Since 5p: the limits on mornings, afternoons and real days, only in version 16.
		 && c->type!=CONSTRAINT_TEACHER_MAX_MORNINGS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MAX_MORNINGS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_MORNINGS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_MAX_MORNINGS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHER_MAX_AFTERNOONS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MAX_AFTERNOONS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_AFTERNOONS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_MAX_AFTERNOONS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHER_MAX_REAL_DAYS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MAX_REAL_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_REAL_DAYS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_MAX_REAL_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHER_MAX_THREE_CONSECUTIVE_DAYS && c->type!=CONSTRAINT_TEACHERS_MAX_THREE_CONSECUTIVE_DAYS
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_THREE_CONSECUTIVE_DAYS && c->type!=CONSTRAINT_STUDENTS_MAX_THREE_CONSECUTIVE_DAYS
		 && c->type!=CONSTRAINT_TEACHER_MAX_TWO_CONSECUTIVE_MORNINGS && c->type!=CONSTRAINT_TEACHERS_MAX_TWO_CONSECUTIVE_MORNINGS
		 && c->type!=CONSTRAINT_TEACHER_MORNING_INTERVAL_MAX_DAYS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MORNING_INTERVAL_MAX_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_SET_MORNING_INTERVAL_MAX_DAYS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_MORNING_INTERVAL_MAX_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHER_MAX_TWO_CONSECUTIVE_AFTERNOONS && c->type!=CONSTRAINT_TEACHERS_MAX_TWO_CONSECUTIVE_AFTERNOONS
		 && c->type!=CONSTRAINT_TEACHER_AFTERNOON_INTERVAL_MAX_DAYS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_AFTERNOON_INTERVAL_MAX_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_SET_AFTERNOON_INTERVAL_MAX_DAYS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_AFTERNOON_INTERVAL_MAX_DAYS_PER_WEEK
		 // Since 5q: the limits on real days and on the gaps and hours of afternoons, only in version 17.
		 && c->type!=CONSTRAINT_TEACHER_MAX_HOURS_PER_ALL_AFTERNOONS && c->type!=CONSTRAINT_TEACHERS_MAX_HOURS_PER_ALL_AFTERNOONS
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_HOURS_PER_ALL_AFTERNOONS && c->type!=CONSTRAINT_STUDENTS_MAX_HOURS_PER_ALL_AFTERNOONS
		 && c->type!=CONSTRAINT_TEACHER_MAX_ZERO_GAPS_PER_AFTERNOON && c->type!=CONSTRAINT_TEACHERS_MAX_ZERO_GAPS_PER_AFTERNOON
		 && c->type!=CONSTRAINT_TEACHER_MIN_RESTING_HOURS_BETWEEN_MORNING_AND_AFTERNOON && c->type!=CONSTRAINT_TEACHERS_MIN_RESTING_HOURS_BETWEEN_MORNING_AND_AFTERNOON
		 && c->type!=CONSTRAINT_STUDENTS_SET_MIN_RESTING_HOURS_BETWEEN_MORNING_AND_AFTERNOON && c->type!=CONSTRAINT_STUDENTS_MIN_RESTING_HOURS_BETWEEN_MORNING_AND_AFTERNOON
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_HOURS_CONTINUOUSLY_REAL_DAYS && c->type!=CONSTRAINT_STUDENTS_MAX_HOURS_CONTINUOUSLY_REAL_DAYS
		 && c->type!=CONSTRAINT_TEACHER_MAX_SPAN_PER_REAL_DAY && c->type!=CONSTRAINT_TEACHERS_MAX_SPAN_PER_REAL_DAY
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_SPAN_PER_REAL_DAY && c->type!=CONSTRAINT_STUDENTS_MAX_SPAN_PER_REAL_DAY
		 && c->type!=CONSTRAINT_TEACHER_MAX_HOURS_DAILY_REAL_DAYS && c->type!=CONSTRAINT_TEACHERS_MAX_HOURS_DAILY_REAL_DAYS
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_HOURS_DAILY_REAL_DAYS && c->type!=CONSTRAINT_STUDENTS_MAX_HOURS_DAILY_REAL_DAYS
		 && c->type!=CONSTRAINT_TEACHER_MAX_GAPS_PER_MORNING_AND_AFTERNOON && c->type!=CONSTRAINT_TEACHERS_MAX_GAPS_PER_MORNING_AND_AFTERNOON
		 && c->type!=CONSTRAINT_TEACHER_MAX_GAPS_PER_REAL_DAY && c->type!=CONSTRAINT_TEACHERS_MAX_GAPS_PER_REAL_DAY
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_GAPS_PER_REAL_DAY && c->type!=CONSTRAINT_STUDENTS_MAX_GAPS_PER_REAL_DAY
		 && c->type!=CONSTRAINT_TEACHER_MAX_GAPS_PER_WEEK_FOR_REAL_DAYS && c->type!=CONSTRAINT_TEACHERS_MAX_GAPS_PER_WEEK_FOR_REAL_DAYS
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_GAPS_PER_WEEK_FOR_REAL_DAYS && c->type!=CONSTRAINT_STUDENTS_MAX_GAPS_PER_WEEK_FOR_REAL_DAYS
		 // Since 5s: activity tags in real days, only in the lists of versions 11 and 13.
		 && c->type!=CONSTRAINT_TEACHER_ACTIVITY_TAG_MAX_HOURS_DAILY_REAL_DAYS && c->type!=CONSTRAINT_TEACHERS_ACTIVITY_TAG_MAX_HOURS_DAILY_REAL_DAYS
		 && c->type!=CONSTRAINT_STUDENTS_ACTIVITY_TAG_MAX_HOURS_DAILY_REAL_DAYS && c->type!=CONSTRAINT_STUDENTS_SET_ACTIVITY_TAG_MAX_HOURS_DAILY_REAL_DAYS
		 && c->type!=CONSTRAINT_TEACHER_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS_PER_REAL_DAY && c->type!=CONSTRAINT_TEACHERS_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS_PER_REAL_DAY
		 && c->type!=CONSTRAINT_STUDENTS_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS_PER_REAL_DAY && c->type!=CONSTRAINT_STUDENTS_SET_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS_PER_REAL_DAY
		 && c->type!=CONSTRAINT_TEACHER_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS_BETWEEN_MORNING_AND_AFTERNOON && c->type!=CONSTRAINT_TEACHERS_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS_BETWEEN_MORNING_AND_AFTERNOON
		 && c->type!=CONSTRAINT_STUDENTS_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS_BETWEEN_MORNING_AND_AFTERNOON && c->type!=CONSTRAINT_STUDENTS_SET_MIN_GAPS_BETWEEN_ORDERED_PAIR_OF_ACTIVITY_TAGS_BETWEEN_MORNING_AND_AFTERNOON
		 && c->type!=CONSTRAINT_TEACHER_MIN_GAPS_BETWEEN_ACTIVITY_TAG_PER_REAL_DAY && c->type!=CONSTRAINT_TEACHERS_MIN_GAPS_BETWEEN_ACTIVITY_TAG_PER_REAL_DAY
		 && c->type!=CONSTRAINT_STUDENTS_MIN_GAPS_BETWEEN_ACTIVITY_TAG_PER_REAL_DAY && c->type!=CONSTRAINT_STUDENTS_SET_MIN_GAPS_BETWEEN_ACTIVITY_TAG_PER_REAL_DAY
		 && c->type!=CONSTRAINT_TEACHER_MIN_GAPS_BETWEEN_ACTIVITY_TAG_BETWEEN_MORNING_AND_AFTERNOON && c->type!=CONSTRAINT_TEACHERS_MIN_GAPS_BETWEEN_ACTIVITY_TAG_BETWEEN_MORNING_AND_AFTERNOON
		 && c->type!=CONSTRAINT_STUDENTS_MIN_GAPS_BETWEEN_ACTIVITY_TAG_BETWEEN_MORNING_AND_AFTERNOON && c->type!=CONSTRAINT_STUDENTS_SET_MIN_GAPS_BETWEEN_ACTIVITY_TAG_BETWEEN_MORNING_AND_AFTERNOON
		 && c->type!=CONSTRAINT_TEACHER_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET && c->type!=CONSTRAINT_TEACHERS_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET
		 && c->type!=CONSTRAINT_STUDENTS_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET && c->type!=CONSTRAINT_STUDENTS_SET_MAX_ACTIVITY_TAGS_PER_REAL_DAY_FROM_SET
		 // Since 5r: early beginnings, and the least hours and days of mornings, afternoons and real days, only in version 18.
		 && c->type!=CONSTRAINT_TEACHER_MORNINGS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR && c->type!=CONSTRAINT_TEACHER_AFTERNOONS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR
		 && c->type!=CONSTRAINT_TEACHER_MIN_HOURS_PER_MORNING && c->type!=CONSTRAINT_TEACHER_MIN_HOURS_PER_AFTERNOON
		 && c->type!=CONSTRAINT_TEACHER_MIN_MORNINGS_PER_WEEK && c->type!=CONSTRAINT_TEACHER_MIN_AFTERNOONS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHER_MIN_HOURS_DAILY_REAL_DAYS && c->type!=CONSTRAINT_TEACHER_MIN_REAL_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHERS_MORNINGS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR && c->type!=CONSTRAINT_TEACHERS_AFTERNOONS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR
		 && c->type!=CONSTRAINT_TEACHERS_MIN_HOURS_PER_MORNING && c->type!=CONSTRAINT_TEACHERS_MIN_HOURS_PER_AFTERNOON
		 && c->type!=CONSTRAINT_TEACHERS_MIN_MORNINGS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MIN_AFTERNOONS_PER_WEEK
		 && c->type!=CONSTRAINT_TEACHERS_MIN_HOURS_DAILY_REAL_DAYS && c->type!=CONSTRAINT_TEACHERS_MIN_REAL_DAYS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_SET_MORNINGS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR && c->type!=CONSTRAINT_STUDENTS_SET_AFTERNOONS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR
		 && c->type!=CONSTRAINT_STUDENTS_SET_MIN_HOURS_PER_MORNING && c->type!=CONSTRAINT_STUDENTS_SET_MIN_HOURS_PER_AFTERNOON
		 && c->type!=CONSTRAINT_STUDENTS_SET_MIN_MORNINGS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_SET_MIN_AFTERNOONS_PER_WEEK
		 && c->type!=CONSTRAINT_STUDENTS_MORNINGS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR && c->type!=CONSTRAINT_STUDENTS_AFTERNOONS_EARLY_MAX_BEGINNINGS_AT_SECOND_HOUR
		 && c->type!=CONSTRAINT_STUDENTS_MIN_HOURS_PER_MORNING && c->type!=CONSTRAINT_STUDENTS_MIN_HOURS_PER_AFTERNOON
		 && c->type!=CONSTRAINT_STUDENTS_MIN_MORNINGS_PER_WEEK && c->type!=CONSTRAINT_STUDENTS_MIN_AFTERNOONS_PER_WEEK
		 // Since 5t: the single gaps of mornings and afternoons, only in version 19.
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_SINGLE_EARLY_MORNING_GAPS && c->type!=CONSTRAINT_STUDENTS_MAX_SINGLE_EARLY_MORNING_GAPS
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_SINGLE_EARLY_AFTERNOON_GAPS && c->type!=CONSTRAINT_STUDENTS_MAX_SINGLE_EARLY_AFTERNOON_GAPS
		 && c->type!=CONSTRAINT_STUDENTS_SET_MAX_SINGLE_GAPS_BETWEEN_MORNING_AND_AFTERNOON
		 && c->type!=CONSTRAINT_STUDENTS_MAX_SINGLE_GAPS_BETWEEN_MORNING_AND_AFTERNOON)
			trialRefuse("a time constraint");
	// Since 5m: all space constraints, of which the real days only exist in the other modes.
	int n=r.nInternalActivities;
	bool roomy=trialHasRooms();
	bool counted=false;
	for(int i=0; i<n; i++)
		if(mustComputeTimetableSubgroups[i].count()>0)
			counted=true;
	for(int t=0; t<r.nInternalTeachers; t++)
		if(teachersMinHoursDailyMinHours[t][1]>=0 || teachersMaxHoursDailyMaxHours1[t]>=0 || teachersMaxDaysPerWeekMaxDays[t]>=0)
			counted=true;
	for(int s=0; s<r.nInternalSubgroups; s++)
		if(subgroupsMaxHoursDailyMaxHours1[s]>=0)
			counted=true;
	// Version 4 is version 3 and then the students' max days per week.
	bool studentsDays=false;
	for(int s=0; s<r.nInternalSubgroups; s++)
		if(subgroupsMaxDaysPerWeekMaxDays[s]>=0)
			studentsDays=true;
	// Version 5 is version 4 and then, for each activity, those that start with it or must not overlap it.
	bool linked=false;
	for(int i=0; i<n; i++)
		if(activitiesSameStartingTimeActivities[i].count()>0 || activitiesSameStartingHourActivities[i].count()>0
		 || activitiesSameStartingDayActivities[i].count()>0 || activitiesNotOverlappingActivities[i].count()>0)
			linked=true;
	// Version 7 is version 6 and then the gaps per day, the max hours continuously and the activities that follow each other.
	bool more=false;
	for(int t=0; t<r.nInternalTeachers; t++)
		if(teachersMaxGapsPerDayMaxGaps[t]>=0 || teachersMaxHoursContinuouslyMaxHours1[t]>=0)
			more=true;
	for(int s=0; s<r.nInternalSubgroups; s++)
		if(subgroupsMaxHoursContinuouslyMaxHours1[s]>=0)
			more=true;
	for(int i=0; i<n; i++)
		if(constrTwoActivitiesConsecutiveActivities[i].count()>0)
			more=true;
	// Version 8 is version 7 and then the gaps between activities and those that end the students' day.
	bool ends=false;
	for(int i=0; i<n; i++)
		if(minGapsBetweenActivitiesListOfActivities[i].count()>0 || activityEndsStudentsDayPercentages[i]>=0)
			ends=true;
	// Version 9 is version 8 and then the other relations between activities and the other ends of a day.
	bool relations=false;
	for(int i=0; i<n; i++)
		if(maxDaysListOfActivities[i].count()>0 || maxHourlySpanListOfActivities[i].count()>0 || constrTwoActivitiesGroupedActivities[i].count()>0
		 || constrThreeActivitiesGroupedActivities[i].count()>0 || constrTwoActivitiesOrderedActivities[i].count()>0
		 || constrTwoActivitiesOrderedIfSameDayActivities[i].count()>0 || aocodnoListForActivity[i].count()>0 || mdbepocaListForActivity[i].count()>0
		 || activityBeginsStudentsDayPercentages[i]>=0 || activityBeginsTeachersDayPercentages[i]>=0 || activityEndsTeachersDayPercentages[i]>=0
		 || activityBeginsOrEndsStudentsDayPercentages[i]>=0 || activityBeginsOrEndsTeachersDayPercentages[i]>=0)
			relations=true;
	// Version 10 is version 9 and then more limits on the days and hours of each teacher's and subgroup's week.
	bool weeks=false;
	for(int t=0; t<r.nInternalTeachers; t++)
		if(teachersMaxSpanPerDayMaxSpan[t]>=0 || teachersMinRestingHoursCircularMinHours[t]>=0 || teachersMinRestingHoursNotCircularMinHours[t]>=0
		 || teachersMinDaysPerWeekMinDays[t]>=0 || teachersNoTwoConsecutiveDaysPercentages[t]>=0
		 || teachersIntervalMaxDaysPerWeekMaxDays[t].count()>0 || teachersMaxHoursDailyInIntervalMaxHours[t].count()>0)
			weeks=true;
	for(int s=0; s<r.nInternalSubgroups; s++)
		if(subgroupsMaxGapsPerDayMaxGaps[s]>=0 || subgroupsMaxSpanPerDayMaxSpan[s]>=0 || subgroupsMinRestingHoursCircularMinHours[s]>=0
		 || subgroupsMinRestingHoursNotCircularMinHours[s]>=0
		 || subgroupsIntervalMaxDaysPerWeekMaxDays[s].count()>0 || subgroupsMaxHoursDailyInIntervalMaxHours[s].count()>0)
			weeks=true;
	// Version 11 is version 10 and then the limits on activities with an activity tag.
	bool tags=false;
	for(int i=0; i<n; i++)
		if(smgbopoatListForActivity[i].count()>0 || tmgbopoatListForActivity[i].count()>0 || smgbatListForActivity[i].count()>0 || tmgbatListForActivity[i].count()>0)
			tags=true;
	if(r.mode==MORNINGS_AFTERNOONS)
		for(int i=0; i<n; i++)
			if(smgbopoatprdListForActivity[i].count()>0 || tmgbopoatprdListForActivity[i].count()>0 || smgbopoatbmaaListForActivity[i].count()>0
			 || tmgbopoatbmaaListForActivity[i].count()>0 || smgbatprdListForActivity[i].count()>0 || tmgbatprdListForActivity[i].count()>0
			 || smgbatbmaaListForActivity[i].count()>0 || tmgbatbmaaListForActivity[i].count()>0)
				tags=true;
	for(int t=0; t<r.nInternalTeachers; t++)
		if(teachersActivityTagMaxHoursDailyMaxHours[t].count()>0 || teachersActivityTagMaxHoursContinuouslyMaxHours[t].count()>0
		 || tatmhdListForTeacher[t].count()>0 || teachersMaxActivityTagsPerDayFromSetMaxTags[t].count()>0
		 || teachersActivityTagMaxHoursDailyRealDaysMaxHours[t].count()>0 || teachersMaxActivityTagsPerRealDayFromSetMaxTags[t].count()>0
		 || teachersMaxActivityTagChangesPerDayMaxChanges[t]>=0 || teachersMaxActivityTagChangesPerWeekMaxChanges[t]>=0)
			tags=true;
	for(int s=0; s<r.nInternalSubgroups; s++)
		if(subgroupsActivityTagMaxHoursDailyMaxHours[s].count()>0 || subgroupsActivityTagMaxHoursContinuouslyMaxHours[s].count()>0
		 || satmhdListForSubgroup[s].count()>0 || subgroupsMaxActivityTagsPerDayFromSetMaxTags[s].count()>0
		 || subgroupsActivityTagMaxHoursDailyRealDaysMaxHours[s].count()>0 || subgroupsMaxActivityTagsPerRealDayFromSetMaxTags[s].count()>0
		 || subgroupsMaxActivityTagChangesPerDayMaxChanges[s]>=0 || subgroupsMaxActivityTagChangesPerWeekMaxChanges[s]>=0)
			tags=true;
	// Version 12 is version 11 and then the constraints about chosen time slots.
	bool chosen=trialHasChosen();
	// Version 13 is version 12 and then the other constraints about rooms and buildings.
	// Version 14 is version 13 and then the virtual rooms.
	// Version 15 is version 14 and then what the other modes add.
	// Version 16 is version 15 and then the limits that only the mode for mornings and afternoons has.
	// Version 17 is version 16 and then the limits on real days, and on afternoons for their gaps and hours.
	// Version 18 is version 17 and then early beginnings and the least hours and days of mornings, afternoons and real days.
	// Version 19 is version 18 and then the single gaps of mornings and afternoons and the changes of building or room in real days.
	bool single=r.mode==MORNINGS_AFTERNOONS && trialHasSingle();
	bool least=single || (r.mode==MORNINGS_AFTERNOONS && trialHasLeast());
	bool byRealDay=least || (r.mode==MORNINGS_AFTERNOONS && trialHasRealDays());
	bool halved=byRealDay || (r.mode==MORNINGS_AFTERNOONS && trialHasHalfWeeks());
	bool moded=r.mode!=OFFICIAL;
	bool real=moded || trialHasReal();
	bool places=real || trialHasPlaces();
	if(places)
		chosen=true;
	if(chosen)
		tags=true;
	if(tags)
		weeks=true;
	if(weeks)
		relations=true;
	if(relations)
		ends=true;
	if(ends)
		more=true;
	// Version 6 is version 5 and then the rooms, if an activity needs one or version 7 follows.
	bool rooms=roomy || more;
	if(rooms)
		linked=true;
	if(linked)
		studentsDays=true;
	if(studentsDays)
		counted=true;
	FILE* f=std::fopen(path, "w");
	if(f==nullptr)
		trialRefuse("can't write the file");
	std::fprintf(f, "%d\n%d %d %d %d %d\n", single ? 19 : least ? 18 : byRealDay ? 17 : halved ? 16 : moded ? 15 : real ? 14 : places ? 13 : chosen ? 12 : tags ? 11 : weeks ? 10 : relations ? 9 : ends ? 8 : more ? 7 : rooms ? 6 : linked ? 5 : studentsDays ? 4 : counted ? 3 : 2, r.nDaysPerWeek, r.nHoursPerDay, n, r.nInternalTeachers, r.nInternalSubgroups);
	std::fprintf(f, "%lld %lld %lld %lld %lld %lld\n", (long long)gen.rng.s10, (long long)gen.rng.s11, (long long)gen.rng.s12,
	 (long long)gen.rng.s20, (long long)gen.rng.s21, (long long)gen.rng.s22);
	// Each column is written whole. A list is its length and then its numbers.
	auto list=[f](const QList<int>& l){
		std::fprintf(f, "%d", int(l.count()));
		for(int x : l)
			std::fprintf(f, " %d", x);
		std::fprintf(f, "\n");
	};
	for(int i=0; i<n; i++)
		std::fprintf(f, "%d ", copyOfInitialPermutation[i]);
	std::fprintf(f, "\n");
	for(int i=0; i<n; i++)
		std::fprintf(f, "%d ", r.internalActivitiesList[i].duration);
	std::fprintf(f, "\n");
	for(int i=0; i<n; i++)
		list(r.internalActivitiesList[i].iTeachersList);
	for(int i=0; i<n; i++)
		list(r.internalActivitiesList[i].iSubgroupsList);
	for(int i=0; i<n; i++)
		list(mustComputeTimetableTeachers[i]);
	// The activities of each constraint of minimum days. Then for each activity its pairs: the others, the days, the weights,
	// whether they are consecutive if on the same day, and the constraints.
	auto minDays=[&](const std::list<QList<int>>& constraints, Matrix1D<QList<int>>& others, Matrix1D<QList<int>>& days,
	 Matrix1D<QList<double>>& weights, Matrix1D<QList<bool>>& consecutive, Matrix1D<QList<QList<int>*>>& same){
		std::map<const QList<int>*, int> number;
		std::fprintf(f, "%d\n", int(constraints.size()));
		for(const QList<int>& l : constraints){
			int k=int(number.size());
			number[&l]=k;
			list(l);
		}
		for(int i=0; i<n; i++)
			list(others[i]);
		for(int i=0; i<n; i++)
			for(int x : std::as_const(days[i]))
				std::fprintf(f, "%d ", x);
		std::fprintf(f, "\n");
		for(int i=0; i<n; i++)
			for(double w : std::as_const(weights[i]))
				std::fprintf(f, "%lld ", trialWeight(w));
		std::fprintf(f, "\n");
		for(int i=0; i<n; i++)
			for(bool b : std::as_const(consecutive[i]))
				std::fprintf(f, "%d ", b ? 1 : 0);
		std::fprintf(f, "\n");
		for(int i=0; i<n; i++)
			for(const QList<int>* l : std::as_const(same[i]))
				std::fprintf(f, "%d ", number.at(l));
		std::fprintf(f, "\n");
	};
	minDays(minDaysListOfActivitiesFromThisConstraint, minDaysListOfActivities, minDaysListOfMinDays, minDaysListOfWeightPercentages,
	 minDaysListOfConsecutiveIfSameDay, minDaysListOfActivitiesFromTheSameConstraint);
	for(int i=0; i<n; i++){
		for(int t=0; t<r.nHoursPerWeek; t++)
			std::fprintf(f, "%lld ", trialWeight(notAllowedTimesPercentages(i,t)));
		std::fprintf(f, "\n");
	}
	// For each teacher, the weight of the limit on gaps, the limit, the hours in a week, and whether the gaps are counted.
	for(int t=0; t<r.nInternalTeachers; t++)
		std::fprintf(f, "%lld ", trialWeight(teachersMaxGapsPerWeekPercentage[t]));
	std::fprintf(f, "\n");
	for(int t=0; t<r.nInternalTeachers; t++)
		std::fprintf(f, "%d ", teachersMaxGapsPerWeekPercentage[t]<0 ? 0 : teachersMaxGapsPerWeekMaxGaps[t]);
	std::fprintf(f, "\n");
	for(int t=0; t<r.nInternalTeachers; t++)
		std::fprintf(f, "%d ", nHoursPerTeacher[t]);
	std::fprintf(f, "\n");
	for(int t=0; t<r.nInternalTeachers; t++)
		std::fprintf(f, "%d ", mustComputeTimetableTeacher[t] ? 1 : 0);
	std::fprintf(f, "\n");
	for(int d=0; d<r.nDaysPerWeek; d++)
		for(int h=0; h<r.nHoursPerDay; h++)
			std::fprintf(f, "%d ", breakDayHour(d,h) ? 1 : 0);
	std::fprintf(f, "\n");
	for(int t=0; t<r.nInternalTeachers; t++){
		for(int d=0; d<r.nDaysPerWeek; d++)
			for(int h=0; h<r.nHoursPerDay; h++)
				std::fprintf(f, "%d ", teacherNotAvailableDayHour(t,d,h) ? 1 : 0);
		std::fprintf(f, "\n");
	}
	// Only for the check of the result.
	for(int s=0; s<r.nInternalSubgroups; s++){
		for(int d=0; d<r.nDaysPerWeek; d++)
			for(int h=0; h<r.nHoursPerDay; h++)
				std::fprintf(f, "%d ", subgroupNotAvailableDayHour(s,d,h) ? 1 : 0);
		std::fprintf(f, "\n");
	}
	auto two=[f](int count, Matrix1D<int>& m1, Matrix1D<double>& w1, Matrix1D<int>& m2, Matrix1D<double>& w2){
		for(int i=0; i<count; i++)
			std::fprintf(f, "%d ", m1[i]);
		std::fprintf(f, "\n");
		for(int i=0; i<count; i++)
			std::fprintf(f, "%lld ", trialWeight(w1[i]));
		std::fprintf(f, "\n");
		for(int i=0; i<count; i++)
			std::fprintf(f, "%d ", m2[i]);
		std::fprintf(f, "\n");
		for(int i=0; i<count; i++)
			std::fprintf(f, "%lld ", trialWeight(w2[i]));
		std::fprintf(f, "\n");
	};
	auto links=[f, n, &list](Matrix1D<QList<int>>& others, Matrix1D<QList<double>>& weights){
		for(int i=0; i<n; i++)
			list(others[i]);
		for(int i=0; i<n; i++)
			for(double w : std::as_const(weights[i]))
				std::fprintf(f, "%lld ", trialWeight(w));
		std::fprintf(f, "\n");
	};
	if(counted){
		int ns=r.nInternalSubgroups;
		for(int s=0; s<ns; s++)
			std::fprintf(f, "%lld ", trialWeight(subgroupsMaxGapsPerWeekPercentage[s]));
		std::fprintf(f, "\n");
		for(int s=0; s<ns; s++)
			std::fprintf(f, "%d ", subgroupsMaxGapsPerWeekMaxGaps[s]);
		std::fprintf(f, "\n");
		for(int s=0; s<ns; s++)
			std::fprintf(f, "%lld ", trialWeight(subgroupsEarlyMaxBeginningsAtSecondHourPercentage[s]));
		std::fprintf(f, "\n");
		for(int s=0; s<ns; s++)
			std::fprintf(f, "%d ", subgroupsEarlyMaxBeginningsAtSecondHourMaxBeginnings[s]);
		std::fprintf(f, "\n");
		for(int s=0; s<ns; s++)
			std::fprintf(f, "%d ", nHoursPerSubgroup[s]);
		std::fprintf(f, "\n");
		for(int s=0; s<ns; s++)
			std::fprintf(f, "%d ", mustComputeTimetableSubgroup[s] ? 1 : 0);
		std::fprintf(f, "\n");
		for(int i=0; i<n; i++)
			list(mustComputeTimetableSubgroups[i]);
		for(int k : {1, 0}){
			for(int t=0; t<r.nInternalTeachers; t++)
				std::fprintf(f, "%d ", teachersMinHoursDailyMinHours[t][k]);
			std::fprintf(f, "\n");
		}
		for(int k : {1, 0}){
			for(int t=0; t<r.nInternalTeachers; t++)
				std::fprintf(f, "%lld ", trialWeight(teachersMinHoursDailyPercentages[t][k]));
			std::fprintf(f, "\n");
		}
		for(int k : {1, 0}){
			for(int s=0; s<ns; s++)
				std::fprintf(f, "%d ", subgroupsMinHoursDailyMinHours[s][k]);
			std::fprintf(f, "\n");
		}
		for(int k : {1, 0}){
			for(int s=0; s<ns; s++)
				std::fprintf(f, "%lld ", trialWeight(subgroupsMinHoursDailyPercentages[s][k]));
			std::fprintf(f, "\n");
		}
		for(int s=0; s<ns; s++)
			std::fprintf(f, "%d ", subgroupsMinHoursDailyAllowEmptyDays[s] ? 1 : 0);
		std::fprintf(f, "\n");
		two(r.nInternalTeachers, teachersMaxHoursDailyMaxHours1, teachersMaxHoursDailyPercentages1, teachersMaxHoursDailyMaxHours2,
		 teachersMaxHoursDailyPercentages2);
		two(ns, subgroupsMaxHoursDailyMaxHours1, subgroupsMaxHoursDailyPercentages1, subgroupsMaxHoursDailyMaxHours2,
		 subgroupsMaxHoursDailyPercentages2);
		std::fprintf(f, "%d %d \n", thereAreTeachersWithMaxHoursDailyOrPerRealDayWithUnder100Weight ? 1 : 0,
		 thereAreSubgroupsWithMaxHoursDailyOrPerRealDayWithUnder100Weight ? 1 : 0);
		for(int t=0; t<r.nInternalTeachers; t++)
			std::fprintf(f, "%d ", teachersMaxDaysPerWeekMaxDays[t]);
		std::fprintf(f, "\n");
		for(int t=0; t<r.nInternalTeachers; t++)
			std::fprintf(f, "%lld ", trialWeight(teachersMaxDaysPerWeekWeightPercentages[t]));
		std::fprintf(f, "\n");
		for(int i=0; i<n; i++)
			list(teachersWithMaxDaysPerWeekForActivities[i]);
	}
	if(studentsDays){
		for(int s=0; s<r.nInternalSubgroups; s++)
			std::fprintf(f, "%d ", subgroupsMaxDaysPerWeekMaxDays[s]);
		std::fprintf(f, "\n");
		for(int s=0; s<r.nInternalSubgroups; s++)
			std::fprintf(f, "%lld ", trialWeight(subgroupsMaxDaysPerWeekWeightPercentages[s]));
		std::fprintf(f, "\n");
		for(int i=0; i<n; i++)
			list(subgroupsWithMaxDaysPerWeekForActivities[i]);
	}
	if(linked){
		links(activitiesSameStartingTimeActivities, activitiesSameStartingTimePercentages);
		links(activitiesSameStartingHourActivities, activitiesSameStartingHourPercentages);
		links(activitiesSameStartingDayActivities, activitiesSameStartingDayPercentages);
		links(activitiesNotOverlappingActivities, activitiesNotOverlappingPercentages);
	}
	if(rooms){
		// The number of rooms. Then the constraints of preferred rooms: how many there are, their weights, their rooms in ascending order, and
		// which of them each activity has, in the order of `activitiesPreferredRoomsList`.
		int count=0;
		for(int i=0; i<n; i++)
			count+=int(activitiesPreferredRoomsList[i].count());
		std::fprintf(f, "%d\n%d\n", r.nInternalRooms, count);
		for(int i=0; i<n; i++)
			for(const PreferredRoomsItem& it : std::as_const(activitiesPreferredRoomsList[i]))
				std::fprintf(f, "%lld ", trialWeight(it.percentage));
		std::fprintf(f, "\n");
		for(int i=0; i<n; i++)
			for(const PreferredRoomsItem& it : std::as_const(activitiesPreferredRoomsList[i])){
				QList<int> rooms(it.preferredRooms.constBegin(), it.preferredRooms.constEnd());
				std::sort(rooms.begin(), rooms.end());
				list(rooms);
			}
		int next=0;
		for(int i=0; i<n; i++){
			QList<int> own;
			for(int k=0; k<activitiesPreferredRoomsList[i].count(); k++)
				own.append(next++);
			list(own);
		}
		// The home rooms of each activity, their weights, and for each room its weight for each slot.
		for(int i=0; i<n; i++)
			list(activitiesHomeRoomsHomeRooms[i]);
		for(int i=0; i<n; i++)
			std::fprintf(f, "%lld ", trialWeight(activitiesHomeRoomsPercentage[i]));
		std::fprintf(f, "\n");
		for(int i=0; i<r.nInternalRooms; i++){
			for(int t=0; t<r.nHoursPerWeek; t++)
				std::fprintf(f, "%lld ", trialWeight(notAllowedRoomTimePercentages[i][t]));
			std::fprintf(f, "\n");
		}
	}
	if(more){
		for(int t=0; t<r.nInternalTeachers; t++)
			std::fprintf(f, "%d ", teachersMaxGapsPerDayMaxGaps[t]);
		std::fprintf(f, "\n");
		two(r.nInternalTeachers, teachersMaxHoursContinuouslyMaxHours1, teachersMaxHoursContinuouslyPercentages1,
		 teachersMaxHoursContinuouslyMaxHours2, teachersMaxHoursContinuouslyPercentages2);
		two(r.nInternalSubgroups, subgroupsMaxHoursContinuouslyMaxHours1, subgroupsMaxHoursContinuouslyPercentages1,
		 subgroupsMaxHoursContinuouslyMaxHours2, subgroupsMaxHoursContinuouslyPercentages2);
		// The activities that must come right after each one, and those that must come right before it.
		links(constrTwoActivitiesConsecutiveActivities, constrTwoActivitiesConsecutivePercentages);
		links(inverseConstrTwoActivitiesConsecutiveActivities, inverseConstrTwoActivitiesConsecutivePercentages);
	}
	if(ends){
		links(minGapsBetweenActivitiesListOfActivities, minGapsBetweenActivitiesListOfWeightPercentages);
		for(int i=0; i<n; i++)
			for(int gap : std::as_const(minGapsBetweenActivitiesListOfMinGaps[i]))
				std::fprintf(f, "%d ", gap);
		std::fprintf(f, "\n");
		for(int i=0; i<n; i++)
			std::fprintf(f, "%lld ", trialWeight(activityEndsStudentsDayPercentages[i]));
		std::fprintf(f, "\n");
	}
	if(relations){
		auto numbers=[f, n](Matrix1D<QList<int>>& lists){
			for(int i=0; i<n; i++)
				for(int x : std::as_const(lists[i]))
					std::fprintf(f, "%d ", x);
			std::fprintf(f, "\n");
		};
		links(maxDaysListOfActivities, maxDaysListOfWeightPercentages);
		numbers(maxDaysListOfMaxDays);
		links(maxHourlySpanListOfActivities, maxHourlySpanListOfWeightPercentages);
		numbers(maxHourlySpanListOfMaxSpan);
		links(constrTwoActivitiesGroupedActivities, constrTwoActivitiesGroupedPercentages);
		links(constrTwoActivitiesOrderedActivities, constrTwoActivitiesOrderedPercentages);
		links(inverseConstrTwoActivitiesOrderedActivities, inverseConstrTwoActivitiesOrderedPercentages);
		links(constrTwoActivitiesOrderedIfSameDayActivities, constrTwoActivitiesOrderedIfSameDayPercentages);
		links(inverseConstrTwoActivitiesOrderedIfSameDayActivities, inverseConstrTwoActivitiesOrderedIfSameDayPercentages);
		// Three activities grouped: the two others of each constraint one after the other, and its weight for both.
		for(int i=0; i<n; i++){
			QList<int> both;
			for(const QPair<int, int>& two : std::as_const(constrThreeActivitiesGroupedActivities[i]))
				both<<two.first<<two.second;
			list(both);
		}
		for(int i=0; i<n; i++)
			for(double w : std::as_const(constrThreeActivitiesGroupedPercentages[i]))
				std::fprintf(f, "%lld %lld ", trialWeight(w), trialWeight(w));
		std::fprintf(f, "\n");
		// The sets of activities that overlap completely or not at all, and which of them each activity is in.
		std::map<const void*, int> place;
		std::fprintf(f, "%d\n", int(aocodnoList.size()));
		for(const auto& item : aocodnoList){
			int k=int(place.size());
			place[&item]=k;
			list(item.activitiesList);
		}
		for(int i=0; i<n; i++){
			QList<int> own;
			for(const auto* item : std::as_const(aocodnoListForActivity[i]))
				own.append(place.at(item));
			list(own);
		}
		// The same for the most days between each activity and the next one, with their weights, days, and whether the week is a circle.
		place.clear();
		std::fprintf(f, "%d\n", int(mdbepocaList.size()));
		for(const auto& item : mdbepocaList){
			int k=int(place.size());
			place[&item]=k;
			list(item.activitiesList);
		}
		for(int i=0; i<n; i++){
			QList<int> own;
			for(const auto* item : std::as_const(mdbepocaListForActivity[i]))
				own.append(place.at(item));
			list(own);
		}
		for(const auto& item : mdbepocaList)
			std::fprintf(f, "%lld ", trialWeight(item.weight));
		std::fprintf(f, "\n");
		for(const auto& item : mdbepocaList)
			std::fprintf(f, "%d ", item.maxDays);
		std::fprintf(f, "\n");
		for(const auto& item : mdbepocaList)
			std::fprintf(f, "%d ", item.circular ? 1 : 0);
		std::fprintf(f, "\n");
		for(Matrix1D<double>* w : {&activityBeginsStudentsDayPercentages, &activityBeginsTeachersDayPercentages, &activityEndsTeachersDayPercentages,
		 &activityBeginsOrEndsStudentsDayPercentages, &activityBeginsOrEndsTeachersDayPercentages}){
			for(int i=0; i<n; i++)
				std::fprintf(f, "%lld ", trialWeight((*w)[i]));
			std::fprintf(f, "\n");
		}
	}
	auto column=[f](int count, Matrix1D<int>* values){
		for(int i=0; i<count; i++)
			std::fprintf(f, "%d ", values==nullptr ? -1 : (*values)[i]);
		std::fprintf(f, "\n");
	};
	// Limits for an interval of the day: how many there are, which of them each one has, and then their numbers of days or hours, the first
	// hour of each and the hour after it.
	auto intervals=[f, &list](int count, Matrix1D<QList<int>>& most, Matrix1D<QList<int>>& start, Matrix1D<QList<int>>& end){
		int all=0;
		for(int i=0; i<count; i++)
			all+=int(most[i].count());
		std::fprintf(f, "%d\n", all);
		int next=0;
		for(int i=0; i<count; i++){
			QList<int> own;
			for(int k=0; k<most[i].count(); k++)
				own.append(next++);
			list(own);
		}
		for(Matrix1D<QList<int>>* numbers : {&most, &start, &end}){
			for(int i=0; i<count; i++)
				for(int x : std::as_const((*numbers)[i]))
					std::fprintf(f, "%d ", x);
			std::fprintf(f, "\n");
		}
	};
	if(weeks){
		// First for teachers, then for subgroups: max gaps per day, max span per day and whether one day can have one hour more, min resting hours
		// with the first day after the last and without, min days per week, and no two consecutive days.
		int count=r.nInternalTeachers;
		column(count, nullptr);
		column(count, &teachersMaxSpanPerDayMaxSpan);
		for(int t=0; t<count; t++)
			std::fprintf(f, "%d ", teachersMaxSpanPerDayMaxSpan[t]>=0 && teachersMaxSpanPerDayAllowOneDayExceptionPlusOne[t] ? 1 : 0);
		std::fprintf(f, "\n");
		column(count, &teachersMinRestingHoursCircularMinHours);
		column(count, &teachersMinRestingHoursNotCircularMinHours);
		column(count, &teachersMinDaysPerWeekMinDays);
		for(int t=0; t<count; t++)
			std::fprintf(f, "%d ", teachersNoTwoConsecutiveDaysPercentages[t]>=0 ? 1 : 0);
		std::fprintf(f, "\n");
		intervals(count, teachersIntervalMaxDaysPerWeekMaxDays, teachersIntervalMaxDaysPerWeekIntervalStart, teachersIntervalMaxDaysPerWeekIntervalEnd);
		intervals(count, teachersMaxHoursDailyInIntervalMaxHours, teachersMaxHoursDailyInIntervalStartHour, teachersMaxHoursDailyInIntervalEndHour);
		count=r.nInternalSubgroups;
		column(count, &subgroupsMaxGapsPerDayMaxGaps);
		column(count, &subgroupsMaxSpanPerDayMaxSpan);
		for(int s=0; s<count; s++)
			std::fprintf(f, "0 ");
		std::fprintf(f, "\n");
		column(count, &subgroupsMinRestingHoursCircularMinHours);
		column(count, &subgroupsMinRestingHoursNotCircularMinHours);
		column(count, nullptr);
		for(int s=0; s<count; s++)
			std::fprintf(f, "0 ");
		std::fprintf(f, "\n");
		intervals(count, subgroupsIntervalMaxDaysPerWeekMaxDays, subgroupsIntervalMaxDaysPerWeekIntervalStart, subgroupsIntervalMaxDaysPerWeekIntervalEnd);
		intervals(count, subgroupsMaxHoursDailyInIntervalMaxHours, subgroupsMaxHoursDailyInIntervalStartHour, subgroupsMaxHoursDailyInIntervalEndHour);
	}
	if(tags)
		trialTags(f);
	if(chosen)
		trialChosen(f);
	if(places)
		trialPlaces(f);
	if(real)
		trialReal(f);
	if(moded){
		// The mode, the days of a term, the most hours of a teacher in a term, and the limits on the terms or hours between activities.
		std::fprintf(f, "%d\n%d\n", r.mode==MORNINGS_AFTERNOONS ? 1 : r.mode==BLOCK_PLANNING ? 2 : 3, r.nDaysPerTerm);
		for(int t=0; t<r.nInternalTeachers; t++)
			std::fprintf(f, "%d ", teachersMaxHoursPerTermMaxHours[t]);
		std::fprintf(f, "\n");
		auto limits=[&](Matrix1D<QList<int>>& others, Matrix1D<QList<double>>& weights, Matrix1D<QList<int>>& most){
			links(others, weights);
			for(int i=0; i<n; i++)
				for(int limit : std::as_const(most[i]))
					std::fprintf(f, "%d ", limit);
			std::fprintf(f, "\n");
		};
		limits(maxTermsListOfActivities, maxTermsListOfWeightPercentages, maxTermsListOfMaxTerms);
		limits(maxGapsBetweenActivitiesListOfActivities, maxGapsBetweenActivitiesListOfWeightPercentages, maxGapsBetweenActivitiesListOfMaxGaps);
		if(r.mode==MORNINGS_AFTERNOONS){
			// On how many days each teacher can work in both halves, or -1 for all, and the limits on the half days between activities.
			for(int t=0; t<r.nInternalTeachers; t++)
				std::fprintf(f, "%d ", trialBothHalves(r.internalTeachersList[t]->morningsAfternoonsBehavior));
			std::fprintf(f, "\n");
			minDays(minHalfDaysListOfActivitiesFromThisConstraint, minHalfDaysListOfActivities, minHalfDaysListOfMinDays,
			 minHalfDaysListOfWeightPercentages, minHalfDaysListOfConsecutiveIfSameDay, minHalfDaysListOfActivitiesFromTheSameConstraint);
			limits(maxHalfDaysListOfActivities, maxHalfDaysListOfWeightPercentages, maxHalfDaysListOfMaxDays);
		}
	}
	if(halved){
		// For teachers and then for subgroups: max mornings, afternoons and real days per week, max three consecutive days and whether there can be
		// four from an afternoon on, max two consecutive mornings and afternoons, and the max mornings and afternoons with something in an interval.
		column(r.nInternalTeachers, &teachersMaxMorningsPerWeekMaxMornings);
		column(r.nInternalTeachers, &teachersMaxAfternoonsPerWeekMaxAfternoons);
		column(r.nInternalTeachers, &teachersMaxRealDaysPerWeekMaxDays);
		for(int i=0; i<r.nInternalTeachers; i++)
			std::fprintf(f, "%d ", teachersMaxThreeConsecutiveDaysPercentages[i]<0 ? -1 : teachersMaxThreeConsecutiveDaysAllowAMAMException[i] ? 1 : 0);
		std::fprintf(f, "\n");
		for(int i=0; i<r.nInternalTeachers; i++)
			std::fprintf(f, "%d ", teachersMaxTwoConsecutiveMorningsPercentage[i]>=0 ? 1 : 0);
		std::fprintf(f, "\n");
		for(int i=0; i<r.nInternalTeachers; i++)
			std::fprintf(f, "%d ", teachersMaxTwoConsecutiveAfternoonsPercentage[i]>=0 ? 1 : 0);
		std::fprintf(f, "\n");
		intervals(r.nInternalTeachers, teachersMorningIntervalMaxDaysPerWeekMaxDays, teachersMorningIntervalMaxDaysPerWeekIntervalStart,
		 teachersMorningIntervalMaxDaysPerWeekIntervalEnd);
		intervals(r.nInternalTeachers, teachersAfternoonIntervalMaxDaysPerWeekMaxDays, teachersAfternoonIntervalMaxDaysPerWeekIntervalStart,
		 teachersAfternoonIntervalMaxDaysPerWeekIntervalEnd);
		column(r.nInternalSubgroups, &subgroupsMaxMorningsPerWeekMaxMornings);
		column(r.nInternalSubgroups, &subgroupsMaxAfternoonsPerWeekMaxAfternoons);
		column(r.nInternalSubgroups, &subgroupsMaxRealDaysPerWeekMaxDays);
		for(int i=0; i<r.nInternalSubgroups; i++)
			std::fprintf(f, "%d ", subgroupsMaxThreeConsecutiveDaysPercentages[i]<0 ? -1 : subgroupsMaxThreeConsecutiveDaysAllowAMAMException[i] ? 1 : 0);
		std::fprintf(f, "\n");
		for(int i=0; i<r.nInternalSubgroups; i++)
			std::fprintf(f, "%d ", 0);
		std::fprintf(f, "\n");
		for(int i=0; i<r.nInternalSubgroups; i++)
			std::fprintf(f, "%d ", 0);
		std::fprintf(f, "\n");
		intervals(r.nInternalSubgroups, subgroupsMorningIntervalMaxDaysPerWeekMaxDays, subgroupsMorningIntervalMaxDaysPerWeekIntervalStart,
		 subgroupsMorningIntervalMaxDaysPerWeekIntervalEnd);
		intervals(r.nInternalSubgroups, subgroupsAfternoonIntervalMaxDaysPerWeekMaxDays, subgroupsAfternoonIntervalMaxDaysPerWeekIntervalStart,
		 subgroupsAfternoonIntervalMaxDaysPerWeekIntervalEnd);
	}
	if(byRealDay){
		// For teachers and then for subgroups: max hours of all afternoons, whether afternoons have no gaps, min resting hours between morning
		// and afternoon, max hours continuously, max span and whether one real day can have one more, max hours, max gaps of a morning and its
		// afternoon, and max gaps per real day, with whether one can have one more, and per week for real days.
		auto truths=[f](int count, Matrix1D<bool>* values){
			for(int i=0; i<count; i++)
				std::fprintf(f, "%d ", values!=nullptr && (*values)[i] ? 1 : 0);
			std::fprintf(f, "\n");
		};
		auto noTwo=[f](int count){
			for(int line=0; line<4; line++){
				for(int i=0; i<count; i++)
					std::fprintf(f, "%lld ", line%2==0 ? -1LL : trialWeight(-1));
				std::fprintf(f, "\n");
			}
		};
		int teachers=r.nInternalTeachers;
		column(teachers, &teachersMaxHoursPerAllAfternoonsMaxHours);
		truths(teachers, &teacherConstrainedToZeroGapsPerAfternoon);
		column(teachers, &teachersMinRestingHoursBetweenMorningAndAfternoonMinHours);
		noTwo(teachers);
		column(teachers, &teachersMaxSpanPerRealDayMaxSpan);
		truths(teachers, &teachersMaxSpanPerRealDayAllowOneDayExceptionPlusOne);
		two(teachers, teachersMaxHoursDailyRealDaysMaxHours1, teachersMaxHoursDailyRealDaysPercentages1,
		 teachersMaxHoursDailyRealDaysMaxHours2, teachersMaxHoursDailyRealDaysPercentages2);
		column(teachers, &teachersMaxGapsPerMorningAndAfternoonMaxGaps);
		column(teachers, &teachersMaxGapsPerRealDayMaxGaps);
		truths(teachers, &teachersMaxGapsPerRealDayAllowException);
		column(teachers, &teachersMaxGapsPerWeekForRealDaysMaxGaps);
		int subgroups=r.nInternalSubgroups;
		column(subgroups, &subgroupsMaxHoursPerAllAfternoonsMaxHours);
		truths(subgroups, nullptr);
		column(subgroups, &subgroupsMinRestingHoursBetweenMorningAndAfternoonMinHours);
		two(subgroups, subgroupsMaxHoursContinuouslyRealDaysMaxHours1, subgroupsMaxHoursContinuouslyRealDaysPercentages1,
		 subgroupsMaxHoursContinuouslyRealDaysMaxHours2, subgroupsMaxHoursContinuouslyRealDaysPercentages2);
		column(subgroups, &subgroupsMaxSpanPerRealDayMaxSpan);
		truths(subgroups, nullptr);
		two(subgroups, subgroupsMaxHoursDailyRealDaysMaxHours1, subgroupsMaxHoursDailyRealDaysPercentages1,
		 subgroupsMaxHoursDailyRealDaysMaxHours2, subgroupsMaxHoursDailyRealDaysPercentages2);
		column(subgroups, nullptr);
		column(subgroups, &subgroupsMaxGapsPerRealDayMaxGaps);
		truths(subgroups, nullptr);
		column(subgroups, &subgroupsMaxGapsPerWeekForRealDaysMaxGaps);
	}
	if(least){
		// For teachers and then for subgroups: the most mornings and afternoons that begin late, the least hours of an afternoon, whether
		// mornings and afternoons can be empty, the least hours of a real day, and the least real days, mornings and afternoons.
		auto truths=[f](int count, Matrix1D<bool>* values){
			for(int i=0; i<count; i++)
				std::fprintf(f, "%d ", values==nullptr || (*values)[i] ? 1 : 0);
			std::fprintf(f, "\n");
		};
		int teachers=r.nInternalTeachers;
		column(teachers, &teachersMorningsEarlyMaxBeginningsAtSecondHourMaxBeginnings);
		column(teachers, &teachersAfternoonsEarlyMaxBeginningsAtSecondHourMaxBeginnings);
		column(teachers, &teachersMinHoursPerAfternoonMinHours);
		truths(teachers, nullptr);
		truths(teachers, nullptr);
		column(teachers, &teachersMinHoursDailyRealDaysMinHours);
		column(teachers, &teachersMinRealDaysPerWeekMinDays);
		column(teachers, &teachersMinMorningsPerWeekMinMornings);
		column(teachers, &teachersMinAfternoonsPerWeekMinAfternoons);
		int subgroups=r.nInternalSubgroups;
		column(subgroups, &subgroupsMorningsEarlyMaxBeginningsAtSecondHourMaxBeginnings);
		column(subgroups, &subgroupsAfternoonsEarlyMaxBeginningsAtSecondHourMaxBeginnings);
		column(subgroups, &subgroupsMinHoursPerAfternoonMinHours);
		truths(subgroups, &subgroupsMinHoursPerMorningAllowEmptyMornings);
		truths(subgroups, &subgroupsMinHoursPerAfternoonAllowEmptyAfternoons);
		column(subgroups, nullptr);
		column(subgroups, nullptr);
		column(subgroups, &subgroupsMinMorningsPerWeekMinMornings);
		column(subgroups, &subgroupsMinAfternoonsPerWeekMinAfternoons);
	}
	if(single){
		// The single gaps of mornings, of afternoons and between them, and the changes in a real day, for subgroups and for teachers.
		int teachers=r.nInternalTeachers, subgroups=r.nInternalSubgroups;
		column(subgroups, &subgroupsMaxSingleEarlyMorningGapsMaxGaps);
		column(subgroups, &subgroupsMaxSingleEarlyAfternoonGapsMaxGaps);
		column(subgroups, &subgroupsMaxSingleGapsBetweenMorningAndAfternoonMaxGaps);
		column(subgroups, &maxBuildingChangesPerRealDayForSubgroupsMaxChanges);
		trialWithin(f, subgroups, maxBuildingChangesPerRealDayInIntervalForStudentsMaxChanges,
		 maxBuildingChangesPerRealDayInIntervalForStudentsIntervalStart, maxBuildingChangesPerRealDayInIntervalForStudentsIntervalEnd);
		column(teachers, &maxBuildingChangesPerRealDayForTeachersMaxChanges);
		trialWithin(f, teachers, maxBuildingChangesPerRealDayInIntervalForTeachersMaxChanges,
		 maxBuildingChangesPerRealDayInIntervalForTeachersIntervalStart, maxBuildingChangesPerRealDayInIntervalForTeachersIntervalEnd);
		column(subgroups, &maxRoomChangesPerRealDayForSubgroupsMaxChanges);
		trialWithin(f, subgroups, maxRoomChangesPerRealDayInIntervalForStudentsMaxChanges,
		 maxRoomChangesPerRealDayInIntervalForStudentsIntervalStart, maxRoomChangesPerRealDayInIntervalForStudentsIntervalEnd);
		column(teachers, &maxRoomChangesPerRealDayForTeachersMaxChanges);
		trialWithin(f, teachers, maxRoomChangesPerRealDayInIntervalForTeachersMaxChanges,
		 maxRoomChangesPerRealDayInIntervalForTeachersIntervalStart, maxRoomChangesPerRealDayInIntervalForTeachersIntervalEnd);
	}
	std::fclose(f);
}

static std::chrono::steady_clock::time_point trialStart;

// What came out, and then end the program, since the rest only writes files.
static void trialResult(Generate& gen, bool impossible, bool timeExceeded){
	long long ns=std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now()-trialStart).count();
	const char* path=std::getenv("FET_TRIAL_RESULT");
	if(path==nullptr)
		return;
	FILE* f=std::fopen(path, "w");
	if(f==nullptr)
		trialRefuse("can't write the file");
	std::fprintf(f, "%s\n", impossible ? "impossible" : timeExceeded ? "timeout" : "placed");
	std::fprintf(f, "%llu %llu %llu\n", trialRounds, trialSwaps, trialMoves);
	std::fprintf(f, "%lld %lld %lld %lld %lld %lld\n", (long long)gen.rng.s10, (long long)gen.rng.s11, (long long)gen.rng.s12,
	 (long long)gen.rng.s20, (long long)gen.rng.s21, (long long)gen.rng.s22);
	for(int i=0; i<gt.rules.nInternalActivities; i++)
		std::fprintf(f, "%d ", gen.c.times[i]==UNALLOCATED_TIME ? -1 : gen.c.times[i]);
	std::fprintf(f, "\n");
	if(trialHasRooms()){
		for(int i=0; i<gt.rules.nInternalActivities; i++)
			std::fprintf(f, "%d ", gen.c.rooms[i]==UNALLOCATED_SPACE || gen.c.rooms[i]==UNSPECIFIED_ROOM ? -1 : gen.c.rooms[i]);
		std::fprintf(f, "\n");
	}
	if(trialHasReal()){
		for(int i=0; i<gt.rules.nInternalActivities; i++){
			// The list can still have rooms from a virtual room that the activity didn't get.
			int own=gen.c.rooms[i];
			bool inVirtual=own!=UNALLOCATED_SPACE && own!=UNSPECIFIED_ROOM && gt.rules.internalRoomsList[own]->isVirtual;
			std::fprintf(f, "%d ", inVirtual ? int(gen.c.realRoomsList[i].count()) : 0);
			if(inVirtual)
				for(int room : std::as_const(gen.c.realRoomsList[i]))
					std::fprintf(f, "%d ", room);
		}
		std::fprintf(f, "\n");
	}
	std::fclose(f);
	std::fprintf(stderr, "trial: %.6f s, %llu rounds, %llu calls of randomSwap, %llu of moveActivity\n", ns/1e9, trialRounds, trialSwaps, trialMoves);
	std::fflush(nullptr); // the trace
	std::_Exit(0);
}

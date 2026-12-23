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

static void trialDump(Generate& gen){
	const char* path=std::getenv("FET_TRIAL_DUMP");
	if(path==nullptr)
		return;
	Rules& r=gt.rules;
	if(r.mode!=OFFICIAL)
		trialRefuse("a mode other than Official");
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
		 && c->type!=CONSTRAINT_TEACHER_NO_TWO_CONSECUTIVE_DAYS && c->type!=CONSTRAINT_TEACHERS_NO_TWO_CONSECUTIVE_DAYS)
			trialRefuse("a time constraint");
	for(SpaceConstraint* c : std::as_const(r.spaceConstraintsList))
		if(c->type!=CONSTRAINT_BASIC_COMPULSORY_SPACE
		 // Since 5f: preferred and home rooms, and rooms that aren't available, only in version 6.
		 && c->type!=CONSTRAINT_ROOM_NOT_AVAILABLE_TIMES
		 && c->type!=CONSTRAINT_ACTIVITY_PREFERRED_ROOM && c->type!=CONSTRAINT_ACTIVITY_PREFERRED_ROOMS
		 && c->type!=CONSTRAINT_SUBJECT_PREFERRED_ROOM && c->type!=CONSTRAINT_SUBJECT_PREFERRED_ROOMS
		 && c->type!=CONSTRAINT_SUBJECT_ACTIVITY_TAG_PREFERRED_ROOM && c->type!=CONSTRAINT_SUBJECT_ACTIVITY_TAG_PREFERRED_ROOMS
		 && c->type!=CONSTRAINT_ACTIVITY_TAG_PREFERRED_ROOM && c->type!=CONSTRAINT_ACTIVITY_TAG_PREFERRED_ROOMS
		 && c->type!=CONSTRAINT_STUDENTS_SET_HOME_ROOM && c->type!=CONSTRAINT_STUDENTS_SET_HOME_ROOMS
		 && c->type!=CONSTRAINT_TEACHER_HOME_ROOM && c->type!=CONSTRAINT_TEACHER_HOME_ROOMS)
			trialRefuse("a space constraint");
	int n=r.nInternalActivities;
	bool roomy=trialHasRooms();
	if(roomy)
		for(int i=0; i<r.nInternalRooms; i++)
			if(r.internalRoomsList[i]->isVirtual)
				trialRefuse("a virtual room");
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
	std::fprintf(f, "%d\n%d %d %d %d %d\n", weeks ? 10 : relations ? 9 : ends ? 8 : more ? 7 : rooms ? 6 : linked ? 5 : studentsDays ? 4 : counted ? 3 : 2, r.nDaysPerWeek, r.nHoursPerDay, n, r.nInternalTeachers, r.nInternalSubgroups);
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
	std::map<const QList<int>*, int> number;
	std::fprintf(f, "%d\n", int(minDaysListOfActivitiesFromThisConstraint.size()));
	for(const QList<int>& l : minDaysListOfActivitiesFromThisConstraint){
		int k=int(number.size());
		number[&l]=k;
		list(l);
	}
	for(int i=0; i<n; i++)
		list(minDaysListOfActivities[i]);
	for(int i=0; i<n; i++)
		for(int x : std::as_const(minDaysListOfMinDays[i]))
			std::fprintf(f, "%d ", x);
	std::fprintf(f, "\n");
	for(int i=0; i<n; i++)
		for(double w : std::as_const(minDaysListOfWeightPercentages[i]))
			std::fprintf(f, "%lld ", trialWeight(w));
	std::fprintf(f, "\n");
	for(int i=0; i<n; i++)
		for(bool b : std::as_const(minDaysListOfConsecutiveIfSameDay[i]))
			std::fprintf(f, "%d ", b ? 1 : 0);
	std::fprintf(f, "\n");
	for(int i=0; i<n; i++)
		for(const QList<int>* l : std::as_const(minDaysListOfActivitiesFromTheSameConstraint[i]))
			std::fprintf(f, "%d ", number.at(l));
	std::fprintf(f, "\n");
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
	if(weeks){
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
	std::fclose(f);
	std::fprintf(stderr, "trial: %.6f s, %llu rounds, %llu calls of randomSwap, %llu of moveActivity\n", ns/1e9, trialRounds, trialSwaps, trialMoves);
	std::fflush(nullptr); // the trace
	std::_Exit(0);
}

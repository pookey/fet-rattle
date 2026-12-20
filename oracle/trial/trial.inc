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
		 && c->type!=CONSTRAINT_TEACHER_MAX_GAPS_PER_WEEK && c->type!=CONSTRAINT_TEACHERS_MAX_GAPS_PER_WEEK)
			trialRefuse("a time constraint");
	for(SpaceConstraint* c : std::as_const(r.spaceConstraintsList))
		if(c->type!=CONSTRAINT_BASIC_COMPULSORY_SPACE)
			trialRefuse("a space constraint");
	int n=r.nInternalActivities;
	for(int i=0; i<n; i++)
		if(fixedTimeActivity[i] || !unspecifiedPreferredRoom[i] || !unspecifiedHomeRoom[i])
			trialRefuse("an activity with a fixed time or a room");
	for(int i=0; i<n; i++)
		if(mustComputeTimetableSubgroups[i].count()>0)
			trialRefuse("a constraint on the students' days");
	FILE* f=std::fopen(path, "w");
	if(f==nullptr)
		trialRefuse("can't write the file");
	std::fprintf(f, "2\n%d %d %d %d %d\n", r.nDaysPerWeek, r.nHoursPerDay, n, r.nInternalTeachers, r.nInternalSubgroups);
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
	std::fclose(f);
	std::fprintf(stderr, "trial: %.6f s, %llu rounds, %llu calls of randomSwap, %llu of moveActivity\n", ns/1e9, trialRounds, trialSwaps, trialMoves);
	std::fflush(nullptr); // the trace
	std::_Exit(0);
}

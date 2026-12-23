// Excerpts from the patches for the About page, copied line for line. "…" marks lines left out. test/about.test.ts checks them against the files.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export interface Excerpt {
  /** The patch, from the repository's root. */
  patch: string;
  code: string;
}

export const EXCERPTS = {
  twoConsecutive: {
    patch: "patches/fet-7.14.1-fixes/two-consecutive-mornings-afternoons.patch",
    code: ` 				for(int tc : std::as_const(act->iTeachersList)){
 					if((d%2==0 && teachersMaxTwoConsecutiveMorningsPercentage[tc]>=0) || (d%2==1 && teachersMaxTwoConsecutiveAfternoonsPercentage[tc]>=0)){
+						d_first=d-4;
+						d_last=d+4;`,
  },
  checks: {
    patch: "patches/fet-7.14.1/0001-check-only-the-subgroups-and-teachers-that-have-each-constraint.patch",
    code: ` 		okstudentsintervalmaxdaysperweek=true;
-		for(int sbg : std::as_const(act->iSubgroupsList)){
+		for(int sbg : std::as_const(subgroupsToCheck(ai, SBG_INTERVAL_MAX_DAYS))){
 			for(int cnt=0; cnt<subgroupsIntervalMaxDaysPerWeekPercentages[sbg].count(); cnt++){
…
+			if(subgroupsIntervalMaxDaysPerWeekPercentages[x].count()>0)
+				subgroupsToCheckLists(ai, SBG_INTERVAL_MAX_DAYS).append(x);`,
  },
  rooms: {
    patch: "patches/fet-7.14.1/0002-choose-rooms-without-rebuilding-lists.patch",
    code: `-	QList<QList<int>> conflActivitiesRooms;
-	QList<int> nConflActivitiesRooms;
-	QList<int> listedRooms;
-	
-	QList<int> minWrong;
-	QList<int> nWrong;
-	QList<int> minIndexAct;
…
+				if(better){
…
+					bestRooms.clear();
+					bestRoomsConfl.clear();
+					bestRoomsConflStart.clear();
+				}
+				if(better || same){
+					bestRooms.append(rm);
+					bestRoomsConflStart.append(bestRoomsConfl.count());
+					for(int ai2 : std::as_const(tmp_list))
+						bestRoomsConfl.append(ai2);
 				}
…
-	int q=rng.intMRG32k3a(allowedRoomsIndex.count());
-	int t=allowedRoomsIndex.at(q);
…
+	int t=rng.intMRG32k3a(bestRooms.count());
+	int r=bestRooms.at(t);`,
  },
  days: {
    patch: "patches/fet-7.14.1/0003-count-hours-and-gaps-only-for-the-days-that-changed.patch",
    code: `+	//speed patch: called right after getTchTimetable. A day it took nothing out of has the numbers already kept for the teacher.
+	const bool kept=mustComputeTimetableTeacher[tch];
+	for(int d2=0; d2<gt.rules.nDaysPerWeek; d2++){
+		if(!kept || tchDayChanged[d2])
+			updateTchNHoursGaps(tch, d2);
+		else{
+			tchDayNHours[d2]=newTeachersDayNHours(tch,d2);
+			tchDayNGaps[d2]=newTeachersDayNGaps(tch,d2);
+			if(gt.rules.mode==MORNINGS_AFTERNOONS)
+				if((haveTeachersAfternoonsEarly && (d2%2)==1) || (haveTeachersMorningsEarly && (d2%2)==0))
+					tchDayNFirstGaps[d2]=newTeachersDayNFirstGaps(tch,d2);
 		}
 	}
 }`,
  },
  sorting: {
    patch: "patches/fet-7.14.1/0004-fewer-allocations-table-lookups-and-sorting-steps.patch",
    code: `-	//O(n*log(n)) stable sorting
-	currentLevel=level;
-	std::stable_sort(perm+0, perm+gt.rules.nHoursPerWeek, [this](int i, int j){return compareFunctionGenerate(i, j);});
+	//stable sorting
+	//speed patch: most slots are usually impossible, so move those to the end first; few others are left to sort
+	{
+		int nPossible=0, nImpossible=0;
+		for(int i=0; i<gt.rules.nHoursPerWeek; i++){
+			int t=perm[i];
+			if(nConflActivities[t]!=MAX_ACTIVITIES)
+				perm[nPossible++]=t;
+			else
+				impossibleSlots[nImpossible++]=t;
+		}
+		for(int i=0; i<nImpossible; i++)
+			perm[nPossible+i]=impossibleSlots[i];
+		
+		currentLevel=level;
+		if(nPossible<=32){
…
+			std::stable_sort(perm+0, perm+nPossible, [this](int i, int j){return compareFunctionGenerate(i, j);});
+		}
+	}`,
  },
  loops: {
    patch: "patches/fet-7.14.1/0005-shorter-loops-where-the-time-now-goes.patch",
    code: `-						int cnt=0;
-						for(int ai2 : std::as_const(tl)){
-							if(!isGlobalConfl[ai2] /*&& !tmp_list.contains(ai2)*/){
-								cnt++;
-							}
-						}
+						int cnt=tl.count();
+						if(!globalConflActivities.isEmpty()) //speed patch: most often there are none to leave out
+							for(int ai2 : std::as_const(tl))
+								if(isGlobalConfl[ai2] /*|| tmp_list.contains(ai2)*/)
+									cnt--;
…
 				else
 					increased=false;
 					
-				QList<int> removableActs;
+				if(!increased) //speed patch: nothing below has an effect then
+					continue;
+
+				ShortList<int> removableActs;`,
  },
  bits: {
    patch: "patches/fet-7.14.1/0006-weeks-and-days-as-bits.patch",
    code: `+		if(useWeekBits && bitOf(&impossibleNow[0], newtime)){
+			nConflActivities[newtime]=MAX_ACTIVITIES;
+			continue;
+		}
…
+	for(int p : std::as_const(peopleToCheck[ai])){
+		const quint64* const pImmovable=weekImmovable[p];
+		const quint64* const pBusy=weekBusy[p];
+		for(int i=0; i<weekWords; i++){
+			immovable[i]|=pImmovable[i];
+			busy[i]|=pBusy[i];
+		}
+	}`,
  },
  parts: {
    patch: "patches/fet-7.14.1/0007-pass-by-the-checks-that-an-activity-does-not-have.patch",
    code: `+		if(!hasChecks(ai, CHECKS_STUDENTS_DAYS)) //speed patch
+			goto after_students_days_checks;`,
  },
  early: {
    patch: "patches/fet-7.14.1/0008-cheaper-random-numbers-and-sorting-and-leave-useless-slots-early.patch",
    code: `+		if(mayStopEarly){ //speed patch
+			if(nConflActivities[newtime]>=fewestConflicts || (fewestConflicts<=1 && useWeekBits && bitOf(&busyNow[0], newtime))){
+				nConflActivities[newtime]=MAX_ACTIVITIES;
+				continue;
+			}
+			if(onlyBestSlot)
+				fewestConflicts=nConflActivities[newtime];
+		}`,
  },
  useless: {
    patch: "patches/fet-7.14.1-search/0001-stop-evaluating-a-slot-that-cannot-be-chosen.patch",
    code: `+	int leastConflicts=INF; //of the slots evaluated so far
…
+	const bool onlyBestSlot=(level>=LEVEL_ONLY_BEST_SLOT); //only the slot with the fewest conflicts is tried, and the first of equals
+	const bool onlyFreeSlot=(level>0 && (level==level_limit-1 || ncallsrandomswap>=limitcallsrandomswap)); //nothing can be displaced from here, see the end of this function
…
+		auto slotIsUseless=[&]()->bool{
+			if(onlyFreeSlot)
+				return nConflActivities[newtime]>0;
+			return onlyBestSlot && nConflActivities[newtime]>=leastConflicts;
+		};
…
 			nConflActivities[newtime]=MAX_ACTIVITIES;
 			continue;
 		}
+		if(slotIsUseless()){
+			nConflActivities[newtime]=MAX_ACTIVITIES;
+			continue;
+		}`,
  },
  learn: {
    patch: "patches/fet-7.14.1-search/0002-learn-which-activities-are-hard-to-place-again.patch",
    code: `+const double FAILURE_COST=20.0;
+const double FAILURE_RATE_CHANGE=0.02; //how much one more success or failure changes that rate
…
-const int LEVEL_ONLY_BEST_SLOT=5; //speed patch: a name for the number at the end of randomSwap: from this level on, only the best slot is tried
+const int LEVEL_ONLY_BEST_SLOT=1; //from this level on, only the best slot is tried (FET has 5)
…
-	limitcallsrandomswap=2*gt.rules.nInternalActivities; //Value found practically
+	limitcallsrandomswap=std::max(1, int(0.7*gt.rules.nInternalActivities)); //search patch: FET has 2*
…
+inline double Generate::displacementCost(int ai)
+{
+	return 1.0+FAILURE_COST*failureRate[ai];
+}
…
+			if(conflActivities[newtime].count()>1)
+				std::stable_sort(conflActivities[newtime].begin(), conflActivities[newtime].end(), [this](int a, int b){return failureRate[a]>failureRate[b];});
…
 			for(int a : std::as_const(conflActivities[newtime])){
 				randomSwap(a, level+1);
+				if(foundGoodSwap || ncallsrandomswap<limitcallsrandomswap) //running out of calls says nothing about the activity
+					failureRate[a]+=FAILURE_RATE_CHANGE*((foundGoodSwap ? 0.0 : 1.0)-failureRate[a]);
 				if(!foundGoodSwap){
 					ok=false;
 					break;`,
  },
} satisfies Record<string, Excerpt>;

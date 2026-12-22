// Reads every .fet file of a folder with the original Rules::read and writes it with the original Rules::write.
// Part of the Rattle port of FET (AGPL-3.0); links the unmodified FET 7.14.1 engine.
// usage: fet-readwrite IN_DIR OUT_DIR [text|all]    for IN/a.fet: OUT/a.fet, OUT/a.status, OUT/a/warnings.txt, OUT/a/errors.txt;
// with text or all, OUT/a.text (the descriptions of the constraints); with all, also OUT/a.internal (the result of
// Rules::computeInternalStructure, whose messages are added to OUT/a/warnings.txt)
// fet-readwrite IN_DIR OUT_DIR resize DAYS HOURS    (each N, +N or -N) changes the number of days and then of hours before writing, as DaysForm::ok
// and HoursForm::ok do (new ones named as the forms name them, the last ones taken away); OUT/a.resize has the counts of the
// constraints modified and removed by each
// fet-readwrite IN_DIR OUT_DIR activities    also OUT/a.activities: for each activity, Activity::getDescription, getDetailedDescription
// and getDetailedDescriptionWithConstraints (plain text), each followed by a line with a single \x1e
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QTextStream>
#include <sys/wait.h>
#include <unistd.h>
#include <algorithm>
#include <cassert>
#include <iostream>
#include "timetable_defs.h"
#include "timetable.h"
#include "rules.h"
extern Timetable gt;
extern QString logsDir;

static void internal(const QString& path){
	Rules& r=gt.rules;
	QFile f(path);
	if(!f.open(QIODeviceBase::WriteOnly)) _exit(9);
	QTextStream o(&f);
	o<<"subgroups "<<r.nInternalSubgroups<<"\n";
	for(int i=0; i<r.nInternalSubgroups; i++){
		o<<"s "<<r.internalSubgroupsList[i]->name;
		for(int a : std::as_const(r.internalSubgroupsList[i]->activitiesForSubgroup)) o<<"|"<<a;
		o<<"\n";
	}
	for(StudentsGroup* g : std::as_const(r.internalGroupsList)) o<<"g "<<g->name<<"\n";
	for(int i=0; i<r.nInternalActivities; i++){
		Activity& a=r.internalActivitiesList[i];
		o<<"a "<<a.id<<" "<<a.subjectIndex<<" t";
		for(int t : std::as_const(a.iTeachersList)) o<<" "<<t;
		o<<" s";
		for(int t : std::as_const(a.iSubgroupsList)) o<<" "<<t;
		o<<" g";
		QList<int> tags(a.iActivityTagsSet.constBegin(), a.iActivityTagsSet.constEnd());
		std::sort(tags.begin(), tags.end());
		for(int t : std::as_const(tags)) o<<" "<<t;
		o<<" n "<<a.nTotalStudents<<"\n";
	}
	for(int i=0; i<r.nInternalRooms; i++){
		o<<"r "<<r.internalRoomsList[i]->buildingIndex;
		for(const QList<int>& l : std::as_const(r.internalRoomsList[i]->rrsl)){
			o<<" :";
			for(int t : l) o<<" "<<t;
		}
		o<<"\n";
	}
	o<<"constraints "<<r.nInternalTimeConstraints<<" "<<r.nInternalSpaceConstraints<<"\n";
	for(int i=0; i<r.nInternalTimeConstraints; i++) o<<"tc "<<r.timeConstraintsList.indexOf(r.internalTimeConstraintsList[i])<<"\n";
	for(int i=0; i<r.nInternalSpaceConstraints; i++) o<<"sc "<<r.spaceConstraintsList.indexOf(r.internalSpaceConstraintsList[i])<<"\n";
}

static void describe(const QString& path){
	Rules& r=gt.rules;
	QFile f(path);
	if(!f.open(QIODeviceBase::WriteOnly)) _exit(9);
	QTextStream o(&f);
	for(TimeConstraint* c : std::as_const(r.timeConstraintsList)) o<<c->getDescription(r)<<"\n"<<c->getDetailedDescription(r)<<"\n";
	for(SpaceConstraint* c : std::as_const(r.spaceConstraintsList)) o<<c->getDescription(r)<<"\n"<<c->getDetailedDescription(r)<<"\n";
}

// The three descriptions of each activity that the advanced lock and unlock filters search (advancedlockunlockform.cpp).
static void activities(const QString& path){
	Rules& r=gt.rules;
	QFile f(path);
	if(!f.open(QIODeviceBase::WriteOnly)) _exit(9);
	QTextStream o(&f);
	for(Activity* a : std::as_const(r.activitiesList))
		o<<a->getDescription(r)<<"\n\x1e\n"<<a->getDetailedDescription(r)<<"\x1e\n"<<a->getDetailedDescriptionWithConstraints(r, false, false)<<"\x1e\n";
}

// The constraints' part of DaysForm::ok (interface/daysform.cpp 376-472) and HoursForm::ok, without the questions.
static void repair(int& n, int value, QTextStream& o){
	Rules& r=gt.rules;
	int old=n;
	n=value;
	int mod=0, rem=0;
	QList<TimeConstraint*> tr;
	for(TimeConstraint* tc : std::as_const(r.timeConstraintsList))
		if(tc->hasWrongDayOrHour(r)){
			if(tc->canRepairWrongDayOrHour(r)){ int t=tc->repairWrongDayOrHour(r); assert(t); mod++; }
			else{ tr.append(tc); rem++; }
		}
	for(TimeConstraint* tc : std::as_const(tr)){ bool t=r.removeTimeConstraint(tc); assert(t); }
	QList<SpaceConstraint*> sr;
	for(SpaceConstraint* sc : std::as_const(r.spaceConstraintsList))
		if(sc->hasWrongDayOrHour(r)){
			if(sc->canRepairWrongDayOrHour(r)){ int t=sc->repairWrongDayOrHour(r); assert(t); mod++; }
			else{ sr.append(sc); rem++; }
		}
	for(SpaceConstraint* sc : std::as_const(sr)){ bool t=r.removeSpaceConstraint(sc); assert(t); }
	n=old;
	o<<mod<<" "<<rem<<"\n";
}

// "+N" or "-N" changes the number by N (to 1 at least); "N" sets it.
static int number(const QString& a, int now){
	int v=(a.startsWith("+") || a.startsWith("-")) ? now+a.toInt() : a.toInt();
	return v<1 ? 1 : v;
}

static void resize(const QString& d, const QString& h, const QString& path){
	Rules& r=gt.rules;
	int days=number(d, r.nDaysPerWeek), hours=number(h, r.nHoursPerDay);
	QFile f(path);
	if(!f.open(QIODeviceBase::WriteOnly)) _exit(9);
	QTextStream o(&f);
	repair(r.nDaysPerWeek, days, o);
	while(r.daysOfTheWeek.count()>days){ r.daysOfTheWeek.removeLast(); r.daysOfTheWeek_longNames.removeLast(); }
	for(int i=r.daysOfTheWeek.count(); i<days; i++){ r.daysOfTheWeek.append(QString("%1").arg(i+1)); r.daysOfTheWeek_longNames.append(QString("Day %1").arg(i+1)); }
	r.nDaysPerWeek=days;
	if(r.mode==MORNINGS_AFTERNOONS){ // DaysForm::numberOfRealDaysChanged, and ok
		while(r.realDaysOfTheWeek.count()>days/2){ r.realDaysOfTheWeek.removeLast(); r.realDaysOfTheWeek_longNames.removeLast(); }
		for(int i=r.realDaysOfTheWeek.count(); i<days/2; i++){ r.realDaysOfTheWeek.append(QString("%1").arg(i+1)); r.realDaysOfTheWeek_longNames.append(QString("Real day %1").arg(i+1)); }
		r.nRealDaysPerWeek=days/2;
	}
	repair(r.nHoursPerDay, hours, o);
	while(r.hoursOfTheDay.count()>hours){ r.hoursOfTheDay.removeLast(); r.hoursOfTheDay_longNames.removeLast(); }
	for(int i=r.hoursOfTheDay.count(); i<hours; i++){ r.hoursOfTheDay.append(QString("%1").arg(i+1)); r.hoursOfTheDay_longNames.append(QString("Hour %1").arg(i+1)); }
	r.nHoursPerDay=hours;
	if(r.mode==MORNINGS_AFTERNOONS){ // HoursForm::numberOfRealHoursChanged, and ok
		while(r.realHoursOfTheDay.count()>2*hours){ r.realHoursOfTheDay.removeLast(); r.realHoursOfTheDay_longNames.removeLast(); }
		for(int i=r.realHoursOfTheDay.count(); i<2*hours; i++){ r.realHoursOfTheDay.append(QString("%1").arg(i+1)); r.realHoursOfTheDay_longNames.append(QString("Real hour %1").arg(i+1)); }
		r.nRealHoursPerDay=2*hours;
	}
}

int main(int argc, char** argv){
	QCoreApplication app(argc, argv);
	if(argc<3) return 2;
	QDir in(argv[1]), out(argv[2]);
	const QStringList files=in.entryList(QStringList("*.fet"), QDir::Files, QDir::Name);
	for(const QString& name : files){
		QString base=out.absoluteFilePath(name.left(name.length()-4));
		pid_t p=fork();
		if(p==0){
			QDir().mkpath(base);
			logsDir=base+"/";
			bool ok=gt.rules.read(nullptr, in.absoluteFilePath(name), true, base);
			int code=1;
			if(ok && argc>5 && QString(argv[3])=="resize") resize(QString(argv[4]), QString(argv[5]), base+".resize");
			if(ok){
				ok=gt.rules.write(nullptr, base+".fet");
				code=ok ? 0 : 3;
				if(ok && argc>3 && QString(argv[3])=="activities") activities(base+".activities");
				else if(ok && argc>3 && QString(argv[3])!="resize") describe(base+".text");
				if(ok && argc>3 && QString(argv[3])=="all"){
					if(gt.rules.computeInternalStructure(nullptr)) internal(base+".internal");
				}
			}
			std::cout.flush();
			_exit(code);
		}
		int st=0;
		waitpid(p, &st, 0);
		QFile f(base+".status");
		if(f.open(QIODeviceBase::WriteOnly)){
			QTextStream o(&f);
			if(WIFEXITED(st)) o<<"exit "<<WEXITSTATUS(st)<<"\n"; else o<<"signal "<<WTERMSIG(st)<<"\n";
		}
	}
	return 0;
}

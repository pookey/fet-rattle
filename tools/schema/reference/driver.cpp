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
// fet-readwrite IN_DIR OUT_DIR planning    also OUT/a.planning: the tables of the activity planning dialog (see planning() below)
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

// The tables of ActivityPlanningForm (interface/activityplanningform.cpp): StartActivityPlanning::startActivityPlanning's lists, then
// updateTables_Students_Subjects and updateTables_Teachers copied with the table models replaced by text, for each choice of
// "Active / Inactive / All", "Show teachers" and "Show tags". Each record ends with a line with a single \x1e.
static void planning(const QString& path){
	Rules& r=gt.rules;
	QFile f(path);
	if(!f.open(QIODeviceBase::WriteOnly)) _exit(9);
	QTextStream o(&f);
	QStringList allStudentsNames, allSubjectsNames, allTeachersNames;
	for(StudentsYear* sty : std::as_const(r.yearsList)){
		allStudentsNames<<sty->name;
		for(StudentsGroup* stg : std::as_const(sty->groupsList)){
			allStudentsNames<<stg->name;
			for(StudentsSubgroup* sts : std::as_const(stg->subgroupsList)) allStudentsNames<<sts->name;
		}
	}
	QList<int> teachersTargetNumberOfHours;
	for(Teacher* t : std::as_const(r.teachersList)){ allTeachersNames<<t->name; teachersTargetNumberOfHours<<t->targetNumberOfHours; }
	for(Subject* s : std::as_const(r.subjectsList)) allSubjectsNames<<s->name;
	const QString comma=", ";
	for(int shown=0; shown<3; shown++) for(int showT=0; showT<2; showT++) for(int showTags=0; showTags<2; showTags++){
		o<<"== "<<shown<<" "<<showT<<" "<<showTags<<"\n\x1e\n";
		QMultiHash<QString, int> studentsActivities;
		QHash<QString, int> studentsTotalNumberOfHours, studentsTotalNumberOfHours2, subjectsTotalNumberOfHours, subjectsTotalNumberOfHours4;
		for(int ai=0; ai<r.activitiesList.size(); ai++){
			Activity* act=r.activitiesList[ai];
			if((act->active && shown==0) || (!act->active && shown==1) || shown==2){
				subjectsTotalNumberOfHours.insert(act->subjectName, subjectsTotalNumberOfHours.value(act->subjectName)+act->duration);
				for(const QString& st : std::as_const(act->studentsNames)){
					studentsActivities.insert(st, ai);
					studentsTotalNumberOfHours.insert(st, studentsTotalNumberOfHours.value(st)+act->duration);
				}
				for(const QString& st : std::as_const(act->studentsNames))
					studentsTotalNumberOfHours2.insert(st, studentsTotalNumberOfHours2.value(st)+act->duration*act->teachersNames.count());
				subjectsTotalNumberOfHours4.insert(act->subjectName, subjectsTotalNumberOfHours4.value(act->subjectName)+act->duration*act->studentsNames.count()*act->teachersNames.count());
			}
		}
		for(int students=0; students<allStudentsNames.count(); students++){
			QMultiHash<QString, int> tmpSubjects;
			for(int aidx : studentsActivities.values(allStudentsNames.at(students))) tmpSubjects.insert(r.activitiesList.at(aidx)->subjectName, aidx);
			QString label=allStudentsNames.at(students)+"\n"+CustomFETString::number(studentsTotalNumberOfHours.value(allStudentsNames.at(students)));
			if(studentsTotalNumberOfHours.value(allStudentsNames.at(students))!=studentsTotalNumberOfHours2.value(allStudentsNames.at(students)))
				label+=" ("+CustomFETString::number(studentsTotalNumberOfHours2.value(allStudentsNames.at(students)))+")";
			o<<"S "<<label<<"\n\x1e\n";
			for(int subject=0; subject<allSubjectsNames.count(); subject++){
				QList<int> tmpActivities=tmpSubjects.values(allSubjectsNames.at(subject));
				if(tmpActivities.isEmpty()) continue;
				QMap<LocaleString, int> tmpIdentDuration;
				for(int tmpAct : std::as_const(tmpActivities)){
					Activity* act=r.activitiesList[tmpAct];
					int tmpD=act->duration;
					QString tmpIdent;
					if(showT) tmpIdent+=act->teachersNames.join(comma);
					tmpIdent+=" ";
					if(showTags) tmpIdent+=act->activityTagsNames.join(comma);
					tmpD+=tmpIdentDuration.value(tmpIdent);
					tmpIdentDuration.insert(tmpIdent, tmpD);
				}
				QString tmpString;
				QMap<LocaleString, int>::const_iterator it=tmpIdentDuration.constBegin();
				while(it!=tmpIdentDuration.constEnd()){
					tmpString+=CustomFETString::number(it.value())+" "+it.key();
					it++;
					if(it!=tmpIdentDuration.constEnd()) tmpString+="\n";
				}
				o<<"C "<<students<<" "<<subject<<" "<<tmpString<<"\n\x1e\n";
			}
		}
		for(const QString& subjects : std::as_const(allSubjectsNames)){
			QString label=subjects+"\n"+CustomFETString::number(subjectsTotalNumberOfHours.value(subjects));
			if(subjectsTotalNumberOfHours.value(subjects)!=subjectsTotalNumberOfHours4.value(subjects))
				label+=" ("+CustomFETString::number(subjectsTotalNumberOfHours4.value(subjects))+")";
			o<<"J "<<label<<"\n\x1e\n";
		}
		QMultiHash<QString, int> teachersActivities;
		QHash<QString, int> teachersTotalNumberOfHours, teachersTotalNumberOfHours2;
		for(int ai=0; ai<r.activitiesList.size(); ai++){
			Activity* act=r.activitiesList[ai];
			if((act->active && shown==0) || (!act->active && shown==1) || shown==2){
				for(const QString& t : std::as_const(act->teachersNames)){
					teachersActivities.insert(t, ai);
					teachersTotalNumberOfHours.insert(t, teachersTotalNumberOfHours.value(t)+act->duration);
				}
				for(const QString& t : std::as_const(act->teachersNames))
					teachersTotalNumberOfHours2.insert(t, teachersTotalNumberOfHours2.value(t)+act->duration*act->studentsNames.count());
			}
		}
		for(int teacher=0; teacher<allTeachersNames.count(); teacher++){
			const QString& tn=allTeachersNames.at(teacher);
			int target=teachersTargetNumberOfHours.at(teacher);
			QString p1, p2;
			if(target!=0){
				if(teachersTotalNumberOfHours.value(tn)>target) p1="+"; else if(teachersTotalNumberOfHours.value(tn)==target) p1="=";
				if(teachersTotalNumberOfHours2.value(tn)>target) p2="+"; else if(teachersTotalNumberOfHours2.value(tn)==target) p2="=";
			}
			QString label=tn+"\n"+p1+CustomFETString::number(teachersTotalNumberOfHours.value(tn)-target);
			if(teachersTotalNumberOfHours.value(tn)!=teachersTotalNumberOfHours2.value(tn))
				label+=" ("+p2+CustomFETString::number(teachersTotalNumberOfHours2.value(tn)-target)+")";
			QMap<LocaleString, int> tmpSubjectsNumberOfHours, tmpStudentsNumberOfHours;
			for(int aidx : teachersActivities.values(tn)){
				Activity* act=r.activitiesList.at(aidx);
				QString tmpIdent=act->studentsNames.join(comma)+" ";
				if(showTags) tmpIdent+=act->activityTagsNames.join(comma);
				tmpStudentsNumberOfHours.insert(tmpIdent, act->duration+tmpStudentsNumberOfHours.value(tmpIdent));
				tmpIdent=act->subjectName+" ";
				if(showTags) tmpIdent+=act->activityTagsNames.join(comma);
				tmpSubjectsNumberOfHours.insert(tmpIdent, act->duration+tmpSubjectsNumberOfHours.value(tmpIdent));
			}
			QString subj, stud;
			for(auto it=tmpSubjectsNumberOfHours.constBegin(); it!=tmpSubjectsNumberOfHours.constEnd(); it++) subj+=CustomFETString::number(it.value())+" "+it.key()+"\n";
			for(auto it=tmpStudentsNumberOfHours.constBegin(); it!=tmpStudentsNumberOfHours.constEnd(); it++) stud+=CustomFETString::number(it.value())+" "+it.key()+"\n";
			o<<"T "<<label<<"\n\x1e\n"<<CustomFETString::number(target)<<"\n\x1e\n"<<subj<<"\x1e\n"<<stud<<"\x1e\n";
		}
	}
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
				else if(ok && argc>3 && QString(argv[3])=="planning") planning(base+".planning");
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

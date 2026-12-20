// Reads every .fet file of a folder with the original Rules::read and writes it with the original Rules::write.
// Part of the Rattle port of FET (AGPL-3.0); links the unmodified FET 7.14.0 engine.
// usage: fet-readwrite IN_DIR OUT_DIR [text|all]    for IN/a.fet: OUT/a.fet, OUT/a.status, OUT/a/warnings.txt, OUT/a/errors.txt;
// with text or all, OUT/a.text (the descriptions of the constraints); with all, also OUT/a.internal (the result of
// Rules::computeInternalStructure, whose messages are added to OUT/a/warnings.txt)
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QTextStream>
#include <sys/wait.h>
#include <unistd.h>
#include <algorithm>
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
			if(ok){
				ok=gt.rules.write(nullptr, base+".fet");
				code=ok ? 0 : 3;
				if(ok && argc>3) describe(base+".text");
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

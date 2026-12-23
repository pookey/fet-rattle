// The FET side of app/scripts/share-fet-check.ts: shares out the teachers of its files with patches/fet-7.14.1-features/share-out-teachers.patch,
// taking the possible teachers from the comments of the activities, as the app does, and prints file|seed|activity|teacher.
// Derived from FET 7.14.1 by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
// Built like patches/fet-7.14.1-features/check-share-teachers.cpp.   compare FILE.fet... (QT_QPA_PLATFORM=offscreen)
#include "timetable_defs.h"
#include "timetable.h"
#include "shareteachers.h"
#include <QApplication>
#include <QDir>
#include <QElapsedTimer>
#include <QJsonArray>
#include <QJsonDocument>
#include <QPushButton>
#include <QTimer>
#include <cstdio>
extern Timetable gt;
static const QString MARK="Possible teachers, one to be chosen: ";
int main(int c, char** v){
	QApplication app(c, v);
	QCoreApplication::setOrganizationName("compare");
	FET_LANGUAGE="en_US"; FET_LANGUAGE_WITH_LOCALE="en_GB"; OUTPUT_DIR=QDir::tempPath();
	gt.rules.init();
	QTimer notes; QObject::connect(&notes, &QTimer::timeout, []{ if(auto* w=QApplication::activeModalWidget()){ auto b=w->findChildren<QPushButton*>(); if(b.isEmpty()) w->close(); else b.last()->click(); } });
	notes.start(50);
	for(int f=1; f<c; f++){
		if(!gt.rules.read(nullptr, v[f], true, QDir::tempPath())){ printf("can't read %s\n", v[f]); continue; }
		QList<LessonToShare> lessons; QHash<int,int> group;
		for(Activity* a : std::as_const(gt.rules.activitiesList)){
			if(a->activityGroupId>0 && group.contains(a->activityGroupId)){ int i=group.value(a->activityGroupId); if(i>=0) lessons[i].components.append(a); continue; }
			LessonToShare l; l.components.append(a);
			for(const QString& line : a->comments.split('\n')) if(line.startsWith(MARK)) for(const auto& x : QJsonDocument::fromJson(line.mid(MARK.size()).toUtf8()).array()) l.possibleTeachers.append(x.toString());
			if(a->activityGroupId>0) group.insert(a->activityGroupId, l.possibleTeachers.isEmpty() ? -1 : int(lessons.count()));
			if(!l.possibleTeachers.isEmpty()) lessons.append(l);
		}
		QList<LessonToShare> active; for(const auto& l : lessons) if(l.activeHours()>0) active.append(l);
		for(int seed : {1,2}){
			QElapsedTimer t; t.start();
			const QStringList r=ShareTeachers::share(gt.rules, active, true, seed);
			fprintf(stderr, "%s seed %d: %d lessons in %d ms\n", v[f], seed, int(active.count()), int(t.elapsed()));
			for(int i=0; i<active.count(); i++) printf("%s|%d|%d|%s\n", qPrintable(QFileInfo(v[f]).fileName()), seed, active[i].components[0]->id, r[i].toUtf8().constData());
		}
	}
}

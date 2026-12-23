// Opens FET's real Activity planning window with patches/fet-7.14.1-features/share-out-teachers.patch, presses its buttons and checks the activities.
// Derived from FET 7.14.1 by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
// Link it with the object files of a build of FET's window program, whose main() has been renamed:
//   objcopy --redefine-sym main=fet_main fet.o fet_nomain.o
//   check-share-teachers IN.fet OUT.fet PICTURE.png     (QT_QPA_PLATFORM=offscreen)
// IN.fet is any file with teachers; each becomes qualified for the subjects they teach, as the teachers dialog offers to do, and the
// activities of one teacher lose that teacher.
#include "timetable_defs.h"
#include "timetable.h"
#include "activityplanningform.h"
#include "shareteachersform.h"
#include <QApplication>
#include <QCheckBox>
#include <QDialogButtonBox>
#include <QDir>
#include <QLabel>
#include <QPushButton>
#include <QTableWidget>
#include <QTimer>
#include <cstdio>
#include <functional>
extern Timetable gt;
static int bad=0;
static void check(bool ok, const QString& what){ printf("%s %s\n", ok?"ok  ":"FAIL", qPrintable(what)); if(!ok) bad++; }
typedef QHash<int, QStringList> Who;
static Who who(){ Who w; for(const Activity* a : std::as_const(gt.rules.activitiesList)) w.insert(a->id, a->teachersNames); return w; }
static QPushButton* button(QWidget* w, const QString& text){ for(QPushButton* b : w->findChildren<QPushButton*>()) if(b->text()==text) return b; return nullptr; }
static QPushButton* standard(QWidget* w, QDialogButtonBox::StandardButton b){ return w->findChild<QDialogButtonBox*>()->button(b); }
// Opens the planning window, and in it the new one if `inside` is given.
static void planning(std::function<void(QWidget*, QPushButton*)> window, std::function<void(QWidget*)> inside=nullptr){
	QTimer::singleShot(200, [&]{
		QWidget* w=QApplication::activeModalWidget();
		QPushButton* b=button(w, "Share out teachers");
		check(b!=nullptr, "the planning window has the button");
		if(inside){
			QTimer::singleShot(200, [&]{ inside(QApplication::activeModalWidget()); });
			b->click();
		}
		if(window) window(w, b);
		w->close();
	});
	StartActivityPlanning::startActivityPlanning(nullptr);
}
static QString label(QWidget* w){ return w->findChildren<QLabel*>().last()->text(); }
static void clearSingles(){ for(Activity* a : std::as_const(gt.rules.activitiesList)) if(a->teachersNames.count()==1) a->teachersNames.clear(); }
int main(int c, char** v){
	QApplication app(c, v);
	QCoreApplication::setOrganizationName("drive");
	FET_LANGUAGE="en_US"; FET_LANGUAGE_WITH_LOCALE="en_GB"; OUTPUT_DIR=QDir::tempPath();
	gt.rules.init();
	if(c<4) return 2;
	QTimer notes; QObject::connect(&notes, &QTimer::timeout, []{ if(auto* w=QApplication::activeModalWidget()){ auto b=w->findChildren<QPushButton*>(); if(b.isEmpty()) w->close(); else b.last()->click(); } });
	notes.start(100);
	if(!gt.rules.read(nullptr, v[1], true, QDir::tempPath())){ printf("can't read\n"); return 2; }
	notes.stop();
	if(gt.rules.mode==BLOCK_PLANNING){
		planning([](QWidget*, QPushButton* b){ check(!b->isEnabled(), "block planning: the button is off"); });
		return bad;
	}
	
	const Who original=who();
	clearSingles();
	planning(nullptr, [](QWidget* w){ // nobody is qualified for anything yet
		check(label(w).contains("no activities to share out") && label(w).contains("nobody is qualified"), "nobody qualified: it says so");
		check(!standard(w, QDialogButtonBox::Ok)->isEnabled() && !button(w, "Another solution")->isEnabled(), "and OK is off");
		standard(w, QDialogButtonBox::Cancel)->click();
	});
	
	for(Teacher* t : std::as_const(gt.rules.teachersList)){
		t->targetNumberOfHours=0;
		for(const Activity* a : std::as_const(gt.rules.activitiesList))
			if(original.value(a->id).contains(t->name)){
				if(a->active) t->targetNumberOfHours+=a->duration;
				if(!t->qualifiedSubjectsHash.contains(a->subjectName)){ t->qualifiedSubjectsList.push_back(a->subjectName); t->qualifiedSubjectsHash.insert(a->subjectName, std::prev(t->qualifiedSubjectsList.end())); }
			}
	}
	gt.rules.internalStructureComputed=true; // to see that OK says it isn't any more
	gt.rules.addUndoPoint("start", false, true);
	const Who before=who();
	QStringList first;
	planning([&](QWidget*, QPushButton*){ check(who()==before && gt.rules.internalStructureComputed, "Cancel changes nothing"); }, [&](QWidget* w){
		auto tables=w->findChildren<QTableWidget*>();
		check(tables.count()==2 && tables[0]->rowCount()==gt.rules.teachersList.count() && tables[1]->rowCount()>0, QString("the window shows %1 teachers and %2 activities").arg(tables[0]->rowCount()).arg(tables[1]->rowCount()));
		auto column=[&]{ QStringList l; for(int i=0;i<tables[1]->rowCount();i++) l<<tables[1]->item(i,4)->text(); return l; };
		first=column();
		check(who()==before, "nothing is changed while it is open");
		button(w, "Another solution")->click();
		check(column()!=first, "Another solution is another one");
		w->grab().save(v[3]);
		standard(w, QDialogButtonBox::Cancel)->click();
	});
	
	QHash<QString,int> shown;
	planning(nullptr, [&](QWidget* w){
		auto tables=w->findChildren<QTableWidget*>();
		QStringList now; for(int i=0;i<tables[1]->rowCount();i++) now<<tables[1]->item(i,4)->text();
		check(now==first, "opened again, the first solution is the same");
		for(int i=0;i<tables[0]->rowCount();i++) shown.insert(tables[0]->item(i,0)->text(), tables[0]->item(i,2)->text().toInt());
		printf("     %s\n", qPrintable(label(w).replace("\n", "\n     ")));
		standard(w, QDialogButtonBox::Ok)->click();
	});
	const Who after=who();
	int given=0, none=0; bool qualified=true, kept=true, together=true; QHash<QString,int> hours; QHash<int,QStringList> ofGroup;
	for(const Activity* a : std::as_const(gt.rules.activitiesList)){
		const QStringList t=after.value(a->id);
		if(a->active) for(const QString& x : t) hours[x]+=a->duration;
		if(a->activityGroupId>0 && before.value(a->id).isEmpty()){ if(ofGroup.contains(a->activityGroupId) && a->active && ofGroup.value(a->activityGroupId)!=t) together=false; if(a->active) ofGroup.insert(a->activityGroupId, t); }
		if(!before.value(a->id).isEmpty()){ kept=kept && t==before.value(a->id); continue; }
		if(t.isEmpty()){ if(a->active) none++; continue; }
		given++;
		qualified=qualified && t.count()==1 && gt.rules.teachersList[gt.rules.searchTeacher(t[0])]->qualifiedSubjectsHash.contains(a->subjectName);
	}
	check(given>0 && qualified, QString("%1 activities have one qualified teacher now, %2 none").arg(given).arg(none));
	check(kept, "activities which had teachers keep them");
	check(together, "the components of a split activity have the same teacher");
	bool same=true; for(const Teacher* t : std::as_const(gt.rules.teachersList)) same=same && shown.value(t->name)==hours.value(t->name);
	check(same, "the hours shown are the hours they have");
	check(!gt.rules.internalStructureComputed && gt.rules.modified, "FET knows that the data changed");
	
	planning(nullptr, [&](QWidget* w){
		check(!standard(w, QDialogButtonBox::Ok)->isEnabled() || none>0, "a second time there is nothing left to give");
		w->findChild<QCheckBox*>()->setChecked(true);
		auto tables=w->findChildren<QTableWidget*>();
		check(tables[1]->rowCount()>0, "with the tick, the ones with a teacher are shared again");
		QHash<QString,int> change; // from the list of activities
		for(int i=0;i<tables[1]->rowCount();i++){ const int h=tables[1]->item(i,2)->text().toInt(); change[tables[1]->item(i,3)->text()]-=h; change[tables[1]->item(i,4)->text()]+=h; }
		bool agree=true; for(int i=0;i<tables[0]->rowCount();i++) agree=agree && tables[0]->item(i,2)->text().toInt()-tables[0]->item(i,1)->text().toInt()==change.value(tables[0]->item(i,0)->text());
		check(agree, "and the hours of each teacher agree with the list of activities");
		standard(w, QDialogButtonBox::Cancel)->click();
	});
	check(who()==after, "and Cancel keeps them");
	check(gt.rules.write(nullptr, v[2]), "saved");
	
	gt.rules.restoreState(nullptr, 1);
	check(who()==before, "Undo takes all of it back");
	gt.rules.restoreState(nullptr, -1);
	check(who()==after, "Redo brings it back");
	printf("%d failed\n", bad);
	return bad;
}

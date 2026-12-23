// Opens FET's real window for the days with patches/fet-7.14.1-features/fill-in-dates.patch, presses its buttons and checks the days.
// Derived from FET 7.14.1 by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
// Link it with the object files of a build of FET's window program, whose main() has been renamed:
//   objcopy --redefine-sym main=fet_main fet.o fet_nomain.o
//   check-fill-in-dates official|mornings|terms|block IN.fet OUT.fet FOLDER-FOR-PICTURES [LANGUAGE]     (QT_QPA_PLATFORM=offscreen)
#include "timetable_defs.h"
#include "timetable.h"
#include "daysform.h"
#include "filldayswithdatesform.h"
#include <QApplication>
#include <QCheckBox>
#include <QDateEdit>
#include <QDialogButtonBox>
#include <QDir>
#include <QLabel>
#include <QListWidget>
#include <QMessageBox>
#include <QPlainTextEdit>
#include <QPushButton>
#include <QSpinBox>
#include <QTimer>
#include <cstdio>
#include <functional>
extern Timetable gt;
static int bad=0;
static void check(bool ok, const QString& what){ printf("%s %s\n", ok?"ok  ":"FAIL", qPrintable(what)); if(!ok) bad++; }
static QString shots;
struct Fill{ QString first,last,off; QList<int> untick; };
// Runs `during` while the dialog that `press` opens is up.
static void withDialog(QPushButton* press, std::function<void(QWidget*)> during){
	QTimer::singleShot(150, [=]{ during(QApplication::activeModalWidget()); });
	press->click();
}
static void set(QWidget* w, const Fill& f){
	auto e=w->findChildren<QDateEdit*>();
	e[0]->setDate(QDate::fromString(f.first, Qt::ISODate)); e[1]->setDate(QDate::fromString(f.last, Qt::ISODate));
	w->findChild<QPlainTextEdit*>()->setPlainText(f.off);
	auto c=w->findChildren<QCheckBox*>(); for(int i=0;i<7;i++) c[i]->setChecked(i<5 && !f.untick.contains(i));
}
static QString lastLabel(QWidget* w){ return w->findChildren<QLabel*>().last()->text(); }
static QString count(QWidget* w){ for(QLabel* l : w->findChildren<QLabel*>()) if(l->text().contains("Number of dates")) return l->text(); return QString(); }
int main(int c, char** v){
	QApplication app(c, v);
	QCoreApplication::setOrganizationName("drive"); 
	QString mode=v[1], file=v[2], out=v[3]; shots=v[4];
	FET_LANGUAGE="en_US"; FET_LANGUAGE_WITH_LOCALE=(c>5?v[5]:"en_GB");
	OUTPUT_DIR=QDir::tempPath();
	gt.rules.init();
	// FET tells about files from older versions; press its button.
	QTimer notes; QObject::connect(&notes, &QTimer::timeout, []{ if(auto* w=QApplication::activeModalWidget()){ auto b=w->findChildren<QPushButton*>(); printf("     note closed: %s\n", qPrintable(w->windowTitle())); if(b.isEmpty()) w->close(); else b.last()->click(); } });
	notes.start(100);
	if(!gt.rules.read(nullptr, file, true, QDir::tempPath())){ printf("can't read\n"); return 2; }
	notes.stop();
	DaysForm d(nullptr); d.show();
	auto* fill=d.findChild<QPushButton*>("fillInDatesPushButton"); auto* list=d.findChild<QListWidget*>("daysListWidget");
	auto* spin=d.findChild<QSpinBox*>("nDaysSpinBox");
	auto okButton=[](QWidget* w){ return w->findChild<QDialogButtonBox*>()->button(QDialogButtonBox::Ok); };
	if(mode=="block"){ check(!fill->isEnabled(), "block planning: the button is off"); return bad; }
	check(fill->isEnabled(), mode+": the button is on");
	const int before=list->count(); const QStringList names=d.realNamesForDays;
	withDialog(fill, [&](QWidget* w){ set(w, {"2027-01-05","2027-02-26","",{}}); w->findChild<QDialogButtonBox*>()->button(QDialogButtonBox::Cancel)->click(); });
	check(list->count()==before && d.realNamesForDays==names, "Cancel changes nothing");
	const Fill term={"2027-01-05","2027-02-26","2027-01-15\n  2027-02-08   2027-02-12 \n\n",{}};
	withDialog(fill, [&](QWidget* w){
		for(auto& [f,why] : QList<std::pair<Fill,QString>>{
			{{"2027-02-26","2027-01-05","",{}},"before the first"}, {{"2027-01-05","2027-02-26","2027-02-1",{}},"not a date"}, {{"2027-01-05","2027-02-26","2027-02-30",{}},"not a date"},
			{{"2027-01-05","2027-02-26","2027-02-12 2027-02-08",{}},"not a date"}, {{"2027-01-05","2027-02-26","2027-02-08 half-term",{}},"not a date"},
			{{"2027-01-05","2027-02-26","",{0,1,2,3,4}},"no dates left"}, {{"2027-01-01","2031-01-01","",{}},"which is the maximum"}}){
			set(w, f); QString said;
			QTimer::singleShot(100, [&]{ auto* b=qobject_cast<QMessageBox*>(QApplication::activeModalWidget()); if(b){ said=b->text(); b->accept(); } });
			okButton(w)->click();
			check(said.contains(why) && w->isVisible(), "refused: "+said);
		}
		set(w, term); check(count(w)=="Number of dates: 33", count(w));
		w->grab().save(shots+"/"+mode+"-dialog.png");
		okButton(w)->click();
	});
	const int per=(gt.rules.mode==MORNINGS_AFTERNOONS)?2:1;
	check(list->count()==33*per && spin->value()==33*per && d.realNamesForDays.count()==33*per, QString("%1 days in the list").arg(list->count()));
	for(int i : {0,1,2*per}) printf("     %s\n", qPrintable(list->item(i)->text()));
	QStringList all=d.realNamesForDays;
	check(!all.join(" ").contains("2027-01-15") && !all.join(" ").contains("2027-02-10") && !all.join(" ").contains("2027-01-09") && all.first().startsWith("2027-01-05") && all.last().startsWith("2027-02-26"), "holidays and weekends are left out, both ends are in");
	if(per==2){ auto* r=d.findChild<QListWidget*>("realDaysListWidget"); check(r->count()==33 && d.realNamesForRealDays.first()=="2027-01-05" && d.realNamesForRealDays.last()=="2027-02-26", "33 real days: "+r->item(0)->text()); }
	d.grab().save(shots+"/"+mode+"-days.png");
	d.findChild<QPushButton*>("okPushButton")->click();
	check(!d.isVisible() && gt.rules.nDaysPerWeek==33*per, "OK keeps the days");
	check(gt.rules.write(nullptr, out), "saved");
	// And a longer one, then a shorter one, with the maximum exactly.
	DaysForm e(nullptr); auto* f2=e.findChild<QPushButton*>("fillInDatesPushButton"); auto* l2=e.findChild<QListWidget*>("daysListWidget");
	const int max=1000/per;
	withDialog(f2, [&](QWidget* w){ set(w, {"2027-01-04", QDate(2027,1,4).addDays((max/5)*7-1).toString(Qt::ISODate),"",{}}); okButton(w)->click(); });
	check(l2->count()==1000, QString("the maximum: %1").arg(l2->count()));
	withDialog(f2, [&](QWidget* w){ set(w, {"2027-01-04","2027-01-04","",{}}); okButton(w)->click(); });
	check(l2->count()==per, QString("one date: %1").arg(l2->count()));
	return bad;
}

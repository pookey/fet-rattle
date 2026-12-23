// Drives the dialog of patches/fet-7.14.1-features/common-free-periods-of-teachers.patch in FET's own graphical program, for
// check.py: opens each file, generates, writes FET's results, opens the dialog from the menu, and selects teachers and a duration.
// Included at the end of src/interface/fet.cpp in a copy of FET made by build.sh; never part of the patch.
// Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
#include <QAbstractButton>
#include <QAction>
#include <QCoreApplication>
#include <QDialog>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QListWidget>
#include <QPlainTextEdit>
#include <QSpinBox>
#include <QTableWidget>
#include <QTimer>
#include "timetableexport.h"

extern QString CURRENT_OUTPUT_DIRECTORY;

static const char* const DIALOG="TeachersCommonFreePeriodsForm";

static QJsonObject readDialog(QDialog* dialog)
{
	QJsonArray who, rows;
	QListWidget* list=dialog->findChild<QListWidget*>();
	QTableWidget* table=dialog->findChild<QTableWidget*>();
	for(int i=0; i<list->count(); i++)
		if(list->item(i)->isSelected())
			who.append(list->item(i)->text());
	for(int h=0; h<table->rowCount(); h++){
		QJsonArray row;
		for(int d=0; d<table->columnCount(); d++)
			row.append(table->item(h, d)->text());
		rows.append(row);
	}
	return QJsonObject{{"who", who}, {"duration", dialog->findChild<QSpinBox*>()->value()}, {"cells", rows}};
}

//FET_TRY: the folder for the results. Arguments come from its files.txt, one .fet file a line.
static void tryDialog(FetMainForm& mainForm)
{
	const QString out=qEnvironmentVariable("FET_TRY");
	const int seconds=qEnvironmentVariableIntValue("FET_TRY_SECONDS");
	const bool pictures=qEnvironmentVariableIsSet("FET_TRY_PICTURES");
	//nobody is there to press OK
	QTimer ok;
	QObject::connect(&ok, &QTimer::timeout, [](){
		QDialog* dialog=qobject_cast<QDialog*>(QApplication::activeModalWidget());
		if(dialog!=nullptr && QString(dialog->metaObject()->className())!=DIALOG)
			dialog->accept();
	});
	ok.start(20);

	QAction* action=mainForm.findChild<QAction*>("timetableViewTeachersCommonFreePeriodsAction");
	QFile files(out+"/files.txt");
	if(!files.open(QIODevice::ReadOnly))
		return;
	const QStringList names=QString::fromUtf8(files.readAll()).split("\n", Qt::SkipEmptyParts);
	for(int n=0; n<names.count(); n++){
		students_schedule_ready=teachers_schedule_ready=rooms_buildings_schedule_ready=false;
		mainForm.openFile(names.at(n));
		OUTPUT_DIR=out+"/"+QString::number(n);
		CURRENT_OUTPUT_DIRECTORY=OUTPUT_DIR;
		QDir().mkpath(OUTPUT_DIR);
		bool restarted=false, impossible=false, timeExceeded=false;
		gen.rng.initializeMRG32k3a(1, 2, 3, 4, 5, 6);
		gen.abortOptimization=false;
		if(!gt.rules.initialized || !gt.rules.computeInternalStructure(nullptr) || !gen.precompute(nullptr))
			continue;
		gen.generate(seconds, restarted, impossible, timeExceeded, false, false);
		if(impossible || timeExceeded)
			continue;
		FakeString tmp;
		gen.c.fitness(gt.rules, &tmp);
		TimetableExport::getStudentsTeachersRoomsBuildingsTimetable(gen.c);
		students_schedule_ready=teachers_schedule_ready=rooms_buildings_schedule_ready=true;
		TimetableExport::writeGenerationResults(nullptr);

		QJsonArray seen;
		QTimer::singleShot(0, [&](){
			QDialog* dialog=qobject_cast<QDialog*>(QApplication::activeModalWidget());
			if(dialog==nullptr || QString(dialog->metaObject()->className())!=DIALOG)
				return;
			QListWidget* list=dialog->findChild<QListWidget*>();
			QTableWidget* table=dialog->findChild<QTableWidget*>();
			QSpinBox* duration=dialog->findChild<QSpinBox*>();
			seen.append(readDialog(dialog)); //nobody is selected
			quint32 x=n+1;
			auto random=[&x](int below){x=quint32((quint64(x)*48271)%2147483647); return int(x%quint32(below));};
			for(int i=0; i<list->count(); i++){ //each teacher alone
				list->clearSelection();
				list->item(i)->setSelected(true);
				seen.append(readDialog(dialog));
			}
			for(int i=0; i<20 && list->count()>0; i++){
				list->clearSelection();
				for(int k=0; k<2+i%4; k++)
					list->item(random(list->count()))->setSelected(true);
				duration->setValue(1+i%3);
				table->setCurrentCell(random(table->rowCount()), random(table->columnCount()));
				seen.append(readDialog(dialog));
			}
			if(pictures && list->count()>0){
				duration->setValue(1);
				list->clearSelection();
				for(int i : {0, 2, 3, 5})
					if(i<list->count())
						list->item(i)->setSelected(true);
				for(int d=table->columnCount()-1; d>=0; d--)
					for(int h=table->rowCount()-1; h>=0; h--)
						if(table->item(h, d)->text().contains(" of "))
							table->setCurrentCell(h, d);
				dialog->resize(900, 620);
				QCoreApplication::processEvents();
				dialog->grab().save(out+"/"+QString::number(n)+".png");
			}
			for(QAbstractButton* b : dialog->findChildren<QAbstractButton*>())
				if(b->text()=="Clear" || b->text()=="&Clear")
					b->click();
			seen.append(readDialog(dialog));
			dialog->close();
		});
		action->trigger();
		QFile json(out+"/"+QString::number(n)+".json");
		if(json.open(QIODevice::WriteOnly))
			json.write(QJsonDocument(seen).toJson(QJsonDocument::Compact));
	}
}

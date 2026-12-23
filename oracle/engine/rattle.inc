// Lets the port in Rattle do the search of FET's command-line program, which goes on reading the school, preparing it and writing all files.
// Included in `fetcl.cpp` after `oracle/trial/trial.inc`, whose `trialDump` writes what the search is given (oracle/engine/patch.py).
// The search is the program `fet-rattle-search` beside this one: `rattle/speed_search/engine`, where the lines that it writes are described.
// Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.
#include <QCoreApplication>
#include <QDir>
#include <QProcess>
#include <QTemporaryFile>
#include <csignal>
#include <ctime>
#include <iostream>
#include <sys/prctl.h>

// Counted in `generate.cpp` for the trial, and only there.
unsigned long long trialSwaps=0, trialMoves=0, trialRounds=0;

[[noreturn]] static void rattleFail(const QString& why){
	std::cout<<"The Rattle engine can't generate this timetable: "<<qPrintable(why)<<std::endl;
	std::exit(1);
}

// The numbers of a line after its first word.
struct RattleLine{
	QList<QByteArray> words;
	int at=1;

	bool more() const{
		return at<words.count();
	}
	long long next(long long least, long long most){
		bool ok=false;
		long long x= more() ? words.at(at).toLongLong(&ok) : 0;
		if(!ok || x<least || x>most)
			rattleFail("it wrote something unexpected");
		at++;
		return x;
	}
};

static void rattleSeats(RattleLine& line, Solution& c){
	while(line.more()){
		int ai=int(line.next(0, gt.rules.nInternalActivities-1));
		int time=int(line.next(-1, gt.rules.nHoursPerWeek-1));
		int room=int(line.next(-1, gt.rules.nInternalRooms-1));
		int count=int(line.next(0, gt.rules.nInternalRooms));
		c.times[ai]= time<0 ? UNALLOCATED_TIME : time;
		c.rooms[ai]= time<0 ? UNALLOCATED_SPACE : room<0 ? UNSPECIFIED_ROOM : room;
		c.realRoomsList[ai].clear();
		for(int k=0; k<count; k++)
			c.realRoomsList[ai].append(int(line.next(0, gt.rules.nInternalRooms-1)));
	}
	c._fitness=-1;
	c.changedForMatrixCalculationTeachers=true;
	c.changedForMatrixCalculationStudents=true;
	c.changedForMatrixCalculationRooms=true;
}

// In place of `Generate::generate`, with the same results in `gen` for what comes after it.
static void rattleGenerate(Generate& gen, int maxSeconds, bool& restarted, bool& impossible, bool& timeExceeded, QTextStream& maxPlacedActivityStream){
	restarted=impossible=timeExceeded=false;
	const int n=gt.rules.nInternalActivities;
	gen.c.makeUnallocated(gt.rules);
	gen.highestStageSolution.copy(gt.rules, gen.c);
	gen.maxActivitiesPlaced=0;
	gen.nDifficultActivities=0;
	gen.difficultActivities.resize(n);
	gen.searchTime=gen.timeToHighestStage=0;
	const time_t start=time(nullptr);

	QTemporaryFile school(QDir::currentPath()+"/school-XXXXXX");
	if(!school.open())
		rattleFail("no temporary file can be written");
	school.close();
	setenv("FET_TRIAL_DUMP", school.fileName().toLocal8Bit().constData(), 1);
	trialDump(gen);

	QProcess search;
	search.setProcessChannelMode(QProcess::ForwardedErrorChannel);
	search.setChildProcessModifier([]{
		prctl(PR_SET_PDEATHSIG, SIGKILL); // it never outlives this program
	});
	search.start(QCoreApplication::applicationDirPath()+"/fet-rattle-search", {school.fileName(), "learning"}, QIODevice::ReadOnly);
	if(!search.waitForStarted())
		rattleFail(search.errorString());

	bool over=false, done=false;
	while(!over){
		const bool ended= search.state()==QProcess::NotRunning;
		if(!ended && !search.canReadLine())
			search.waitForReadyRead(100);
		while(!over && search.canReadLine()){
			RattleLine line{search.readLine().trimmed().split(' ')};
			const QByteArray what=line.words.at(0);
			gen.searchTime=int(time(nullptr)-start);
			if(what=="best"){
				gen.maxActivitiesPlaced=int(line.next(1, n));
				rattleSeats(line, gen.highestStageSolution);
				gen.c.copy(gt.rules, gen.highestStageSolution);
				gen.timeToHighestStage=gen.searchTime;
				const int sec=gen.searchTime;
				maxPlacedActivityStream<<Generate::tr("At time %1 h %2 m %3 s, FET reached %4 activities placed", "h=hours, m=minutes, s=seconds. Please leave spaces between 'time', %1, h, %2, m, %3, s, so they are visible")
					.arg(sec/3600).arg(sec/60%60).arg(sec%60).arg(gen.maxActivitiesPlaced)<<Qt::endl;
			}
			else if(what=="now")
				rattleSeats(line, gen.c);
			else if(what=="hard"){
				gen.nDifficultActivities=0;
				while(line.more())
					gen.difficultActivities[gen.nDifficultActivities++]=int(line.next(0, n-1));
			}
			else if(what=="done"){
				qint64 s[6];
				for(qint64& x : s)
					x=line.next(0, 4294967295LL);
				gen.rng.initializeMRG32k3a(s[0], s[1], s[2], s[3], s[4], s[5]);
				over=done=true;
			}
			else if(what=="none"){
				gen.nDifficultActivities=1;
				gen.difficultActivities[0]=int(line.next(0, n-1));
				over=impossible=true;
			}
			else
				rattleFail(QString::fromUtf8(line.words.join(' ')));
		}
		if(over)
			break;
		if(ended && !search.canReadLine())
			rattleFail("it ended early");
		if(gen.abortOptimization)
			over=true;
		else if(time(nullptr)-start>=maxSeconds)
			over=timeExceeded=true;
	}
	gen.searchTime=int(time(nullptr)-start);
	if(done){
		if(gen.maxActivitiesPlaced!=n)
			rattleFail("it ended early");
		for(int ai=0; ai<n; ai++)
			if(gen.c.times[ai]==UNALLOCATED_TIME)
				rattleFail("an activity has no time");
		std::cout<<"Total searching time (seconds): "<<gen.searchTime<<std::endl;
	}
	search.kill();
	search.waitForFinished();
}

// /about: what this project changed in FET, for FET's developers. Visible without signing in.
// The speed figures come from about-fet/timings.ts, which oracle/bench/about_figures.py writes. The others come from oracle/bench/RESULTS.md and docs/status/{fet-speed,fet-build,fet-search,solver-research,impossible}.md: change them there first.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useEffect } from "react";
import { PublicPage } from "../components/PublicPage";
import { CHANGES, day } from "./about-fet/changes";
import { EXCERPTS } from "./about-fet/excerpts";
import { A, DataTable, Diff, FlowDiagram, LevelsDiagram, List, Repo, Section, SpeedChart, Sub } from "./about-fet/parts";
import { CHECKS, FEATURES, FIXES, OTHER, SAME, TOOLS } from "./about-fet/pick";
import { Picks } from "./about-fet/picks";
import { IN_THE_APP } from "./about-fet/status";
import { HARD, OPTIONS, SEARCH, SECONDS, VERSIONS } from "./about-fet/timings";

const CONTENTS = [
  ["pick", "Pick what is useful to FET"],
  ["two-consecutive", "A crash in FET 7.14.1"],
  ["dates", "Filling in dates"],
  ["teachers", "Sharing out teachers"],
  ["app", "How the app uses FET"],
  ["timing", "How much time it saves"],
  ["faster", "Faster, with the same timetables"],
  ["search", "A changed search, with other timetables"],
  ["impossible", "Explaining an impossible timetable"],
  ["rattle", "FET's search in another language"],
  ["reproduce", "Source code and how to repeat this"],
  ["changes", "Changelog"],
];

export function About() {
  // The browser looks for an address's #part before the page is drawn, so go there once it is.
  useEffect(() => {
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <PublicPage title="About">
      <div className="max-w-4xl space-y-10 leading-relaxed">
        <Intro />
        <PickList />
        <TwoConsecutive />
        <FillInDates />
        <ShareOutTeachers />
        <HowTheAppUsesFet />
        <Timing />
        <SameTimetables />
        <ChangedSearch />
        <Impossible />
        <Rattle />
        <Reproduce />
        <Changes />
      </div>
    </PublicPage>
  );
}

function Intro() {
  return (
    <div className="space-y-4">
      <p className="text-lg">
        Timetabler is a web app built on <A href="https://lalescu.ro/liviu/fet/">FET</A>, the timetabling program by Liviu Lalescu, Volker Dirr and contributors. This page is written for them. It first lists everything we made that could be useful to
        FET, one piece at a time, so that you can take what you like and leave the rest. After that it explains how each piece works, how we measured and checked it, and where it falls short.
      </p>
      <p>
        This isn't an official FET site, and FET's authors haven't endorsed it. Everything that makes the timetables work is theirs. The patches, the measurements and this page were made with an AI assistant (Claude), directed by one person. As of 23
        December 2026, nobody who knows FET's code well has reviewed them.
      </p>
      <p>
        Last changed on <time dateTime={CHANGES[0]!.date}>{day(CHANGES[0]!.date)}</time>. <A href="#changes">See what is new.</A>
      </p>
      <DataTable
        caption="Three versions of fet-cl 7.14.1"
        head={["Version", "What is different", "Timetable for the same seeds", "Speed", "In the app"]}
        rows={[
          ["Original FET", "Nothing", "FET's", "1", IN_THE_APP.newSearch ? "Yes, as a choice" : "Used for tests"],
          ["Faster FET", "Nine patches, and a better build", "Identical", `${times(NINE.speed)} times the original`, IN_THE_APP.newSearch ? "Yes, by default" : "Yes"],
          ["New search", "Two more patches, which change the search", "Different, under the same constraints", `${times(SEARCH["search-clang-pgo-lto"].speed)} times Faster FET`, IN_THE_APP.newSearch ? "Yes, as a choice" : <Repo path="pull/14">Not yet (pull request 14)</Repo>],
        ]}
      />
      <p className="muted text-sm">
        Both speeds are averages from the same machine, but from different files, and they vary a lot from file to file. <A href="#timing">The seconds for each file are below.</A>
      </p>
      <nav aria-label="On this page">
        <h2 className="font-semibold">On this page</h2>
        <ul className="mt-2 space-y-1">
          {CONTENTS.map(([id, title]) => (
            <li key={id}>
              <A href={`#${id}`}>{title}</A>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function PickList() {
  return (
    <Section id="pick" title="Pick what is useful to FET">
      <p>
        Everything here is for FET 7.14.1 and under FET's own licence, the GNU AGPL version 3. "Works alone" means that the patch goes on FET 7.14.1 as it is, without any other from this page. We built and tested each of those by itself.
      </p>
      <div className="card p-4">
        <h3 className="font-semibold">Where we would start</h3>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5">
          <li>
            <A href="#pick-two-consecutive">The crash with two consecutive mornings or afternoons</A>: a mistake in FET 7.14.1, corrected by two lines.
          </li>
          <li>
            <Repo path="patches/fet-7.14.1/README.md">The first five speed patches</Repo>, together: 1.55 times as fast, with the same timetables. Each one alone gains 3% to 11%.
          </li>
          <li>
            <A href="#pick-search-1">Stop working out a slot that can't be chosen</A>: the largest gain for one simple idea, if other timetables for the same seeds are acceptable.
          </li>
        </ol>
      </div>
      <Sub title="Corrections">
        <Picks of={FIXES} />
      </Sub>
      <Sub title="Small additions">
        <p>
          These are for FET's own program. The app doesn't use them, because it has its own pages for the same needs. The four additions, the two corrections and <Repo path="patches/fet-7.14.1/README.md">the series of nine speed patches</Repo> all go on FET together, the nine first. We built FET with all fifteen on Linux and ran its command-line program, but we didn't try the windows of that build.
        </p>
        <Picks of={FEATURES} />
      </Sub>
      <Sub title="Same timetables, less time">
        <p>For the same seeds, FET makes the same choices, draws the same random numbers and writes the same timetable.</p>
        <Picks of={SAME} />
        <p className="muted text-sm">
          The patches that work alone change some of the same lines, so two of them don't go together, except that the one for random numbers goes with any. To take several, use <Repo path="patches/fet-7.14.1/README.md">the series of nine</Repo> from the start and stop where you like: FET compiles and gives the same timetables after each.
          The gains of single patches are for the search alone, on the 16 files <A href="#timing">below</A>, on a cloud server that others also use. So differences of about 2% mean nothing there. All of the series together gave {times(NINE_PLAIN.speed)} times on a quiet server.
        </p>
      </Sub>
      <Sub title="Less time, with other timetables">
        <p>FET's own code still checks every constraint, but the same seeds lead to another timetable.</p>
        <Picks of={OTHER} />
      </Sub>
      <Sub title="Telling people that a timetable is impossible">
        <Picks of={CHECKS} />
      </Sub>
      <Sub title="Tools for working on FET">
        <Picks of={TOOLS} />
      </Sub>
      <p>
        If you want one of these in another form, such as split up further or with FET's own naming, say so in <A href="https://lalescu.ro/liviu/fet/forum/index.php?topic=7061.0">the forum topic</A>.
      </p>
    </Section>
  );
}

function TwoConsecutive() {
  return (
    <Section id="two-consecutive" title="A crash in FET 7.14.1">
      <p>
        In the Mornings-Afternoons mode, with the constraints for teachers of max two consecutive mornings or afternoons, FET can place a teacher on three in a row if an activity has two or more teachers. The search ends with "Generation successful". Then the
        check in <code>timeconstraint.cpp</code> finds the third one and stops FET at <code>assert(0)</code>, on line 55166 for mornings and 55719 for afternoons. No timetable is written.
      </p>
      <p>
        <strong className="font-semibold">The cause:</strong> <code>randomSwap</code> sets <code>d_first</code> and <code>d_last</code> before its loop over the activity's teachers (lines 15552 and 15553 of <code>generate.cpp</code>), but changes them inside it (lines 15707 to 15712). So what was done for the first teacher can switch off a check
        for the second. The correction sets them again for each teacher.
      </p>
      <Diff of={EXCERPTS.twoConsecutive} title="The two lines, at the start of the loop." />
      <DataTable
        caption="Made-up files in which every activity has two teachers, with 200 seeds each"
        head={["File", "FET 7.14.1", "With the correction"]}
        rows={[
          [<Repo path="patches/fet-7.14.1-fixes/two-consecutive-12-teachers.fet">12 teachers</Repo>, "29 crashed, 171 solved", "200 solved"],
          [<Repo path="patches/fet-7.14.1-fixes/two-consecutive-6-teachers.fet">6 teachers</Repo>, "4 crashed, 196 solved", "200 solved"],
        ]}
      />
      <p>This run crashes:</p>
      <pre tabIndex={0} aria-label="A command that makes FET crash" className="card overflow-x-auto p-4 font-mono text-xs leading-5">
        {`fet-cl --inputfile=two-consecutive-12-teachers.fet \\
  --randomseeds10=85 --randomseeds11=86 --randomseeds12=87 \\
  --randomseeds20=86 --randomseeds21=87 --randomseeds22=88`}
      </pre>
      <p>
        We tested only the command-line program on Linux. Our other patches keep the mistake, because their timetables have to stay the same as FET's. More in <Repo path="patches/fet-7.14.1-fixes/README.md">the notes with the patch</Repo>.
      </p>
    </Section>
  );
}

function FillInDates() {
  return (
    <Section id="dates" title="Filling in dates">
      <p>
        <A href="https://lalescu.ro/liviu/fet/forum/index.php?topic=6855.0">A user asked in the forum</A> how to plan a year in which no two weeks are the same. FET can already do it, with one day for each date and up to 1,000 days, but each date has to be typed in. The patch adds a button, "Fill in dates", to the window for the
        days of the week.
      </p>
      <List>
        <li>It asks for the first and the last date, the weekdays, and the days off, one date or one holiday on each line.</li>
        <li>Each day gets the date as its name, such as 2027-01-05, and as its long name the date with its weekday in FET's language.</li>
        <li>In the Mornings-Afternoons mode, each date becomes one real day with a morning and an afternoon. In the Block planning mode, where the days are teachers, the button is off.</li>
        <li>Nothing is kept until OK is pressed in the window for the days, which then checks and repairs the constraints as it always has.</li>
      </List>
      <p>
        <strong className="font-semibold">Mind:</strong> constraints stay with the place of a day, not with its name. A teacher who was not available on the first day of the week isn't available on the first date, and not on every Monday. So fill in the dates first, and the constraints after.
      </p>
      <p>
        The app itself does something else: it keeps one repeating week and shows it on the dates of the terms, without telling FET. More in <Repo path="patches/fet-7.14.1-features/README.md">the notes with the patch</Repo>.
      </p>
    </Section>
  );
}

function ShareOutTeachers() {
  return (
    <Section id="teachers" title="Sharing out teachers">
      <p>
        <A href="https://lalescu.ro/liviu/fet/forum/index.php?topic=5926.0">Users asked in the forum</A> for FET to decide which of several teachers takes an activity. Inside the search that would be a very large change. This patch does it before the search instead, in the Activity planning window, and FET then
        generates as always.
      </p>
      <List>
        <li>An activity takes part if it has no teachers and somebody is qualified for its subject. With a tick, those with one qualified teacher take part too. All components of a split activity get the same teacher.</li>
        <li>
          For each teacher and each students set, a maximum matching tells whether the activities fit in the times they are free, looking at the constraints with weight 100% for not available times, breaks, preferred times, most hours daily, most days per week and same starting time. Then come the target hours.
        </li>
        <li>The search is simulated annealing with its own random numbers, so the same data gives the same answer, and "Another solution" gives a different one.</li>
        <li>An activity that nobody has room for stays without teachers, and the window says so. Nothing changes until OK, and Undo takes it all back.</li>
      </List>
      <p>
        <strong className="font-semibold">Mind:</strong> it doesn't look at rooms, gaps, buildings, or constraints under 100%, except for the days of split activities. In our hard test, with every shared subject opened to up to six teachers and 10 seconds for FET, it found teachers that FET could make a full timetable with in 17 of 25
        examples. FET can do so in all 25 with the examples' own teachers, so there is room to improve.
      </p>
      <p>
        The app uses the same method, and when FET gets stuck it shares out again without those teachers. The patch doesn't do that. More in <Repo path="patches/fet-7.14.1-features/README.md">the notes with the patch</Repo>.
      </p>
    </Section>
  );
}

function HowTheAppUsesFet() {
  return (
    <Section id="app" title="How the app uses FET">
      <p>
        The app replaces FET's windows, not its generator. It keeps the timetable in its own database, writes a .fet file, and runs <code>fet-cl</code> on it as a separate process.
      </p>
      <FlowDiagram check={IN_THE_APP.impossibleCheck} />
      <p>
        To check the reading and writing, we compared the app with FET on 324 .fet files. For each one, the app's file is byte for byte what FET itself writes after opening it, and all 114,038 constraint descriptions match FET's.
      </p>
    </Section>
  );
}

const NINE_PLAIN = VERSIONS.patched;
const NINE = VERSIONS["patched-clang-pgo-lto"];
const times = (x: number) => x.toFixed(x < 10 ? 2 : 1).replace(/(\.\d)0$/, "$1");
const saved = (speed: number) => `${Math.round(100 * (1 - 1 / speed))}%`;
const sixty = (speed: number) => `${Math.round(60 / speed)} s`;
const seconds = (x: number) => (x < 10 ? x.toFixed(1) : Math.round(x).toLocaleString("en-GB"));
const range = (v: { low: number | null; high: number | null }) => (v.low === null || v.high === null ? "" : ` (${v.low.toFixed(2)} to ${v.high.toFixed(2)})`);

const bar = (v: { speed: number; low: number | null; high: number | null }) => ({ value: v.speed, low: v.low ?? v.speed, high: v.high ?? v.speed });

function Timing() {
  const gains = SECONDS.map((f) => f[1] / f[4]).sort((a, b) => a - b);
  const posted = SECONDS.map((f) => f[1] / f[2]).sort((a, b) => a - b);
  const total = (k: 1 | 2 | 3 | 4) => SECONDS.reduce((n, f) => n + f[k], 0);
  const row = (name: string, note: string, v: { speed: number; low: number | null; high: number | null }) => [
    <>
      {name}
      <span className="muted block font-normal">{note}</span>
    </>,
    times(v.speed) + range(v),
    sixty(v.speed),
    saved(v.speed),
  ];
  const file = ([name, a, b, c, d]: (typeof SECONDS)[number]) => [<span className="[overflow-wrap:anywhere]">{name.split("/").flatMap((part, i) => (i ? ["/", <wbr key={i} />, part] : [part]))}</span>, seconds(a), seconds(b), seconds(c), seconds(d), saved(a / d)];
  const FILE_HEAD = ["File in FET's examples", "Original", "Five patches", "Five, better build", "Nine, better build", "Time saved"];
  return (
    <Section id="timing" title="How much time it saves">
      <p>
        "Twice as fast" on this page means that the same work takes half the time: the original's time divided by the new time is 2. A speed of 1.5 turns 60 seconds into 40, which saves 33%. The program does the same search and finds the same timetable. It
        only spends less time on each step.
      </p>
      <DataTable
        caption="Every version that makes the original's timetables, on 16 of FET's examples"
        head={["Version", "Speed (95% interval)", "60 s becomes", "Time saved"]}
        rows={[
          row("Original FET", "GCC, FET's own build options", VERSIONS.stock),
          row("Better build only", "Clang, no patches", VERSIONS["clang-pgo-lto"]),
          row("Patches 1 to 5", "As posted on the FET forum, FET's build options", VERSIONS.posted),
          row("Patches 1 to 5, better build", "Faster FET in the app before patches 6 to 9", VERSIONS["posted-clang-pgo-lto"]),
          row("All nine patches", "FET's build options", VERSIONS.patched),
          row("All nine patches, better build", "Faster FET", NINE),
        ]}
      />
      <p className="muted text-sm">
        Timing the original against a copy of itself gave {VERSIONS["stock-again"].speed.toFixed(2)}, so chance plays almost no part in these averages. The interval tells how sure the average is, not how much files differ.
      </p>
      <p>
        <strong className="font-semibold">Files differ a lot.</strong> We also timed {SECONDS.length} files, all those that the original solved in our tests, that take a second or more, and that the better build doesn't learn from. With all nine patches and the better build, the speed runs from {times(gains[0])} to {times(gains[gains.length - 1])}, and half the
        files reach {times(gains[gains.length >> 1])} or more. With the five posted patches alone it runs from {times(posted[0])} to {times(posted[posted.length - 1])}, and half reach {times(posted[posted.length >> 1])}. The better build doesn't suit every file: the exam file <code>test_13_03_26</code> takes 5% longer with it than the original does, though
        the five patches alone make it 1.28 times as fast. All the files together took the
        original {seconds(total(1))} seconds, the five patches {seconds(total(2))}, and Faster FET {seconds(total(4))}.
      </p>
      <DataTable numbers caption="Seconds to find the same timetable, for the 16 files of the table above" head={FILE_HEAD} rows={SECONDS.filter((f) => f[5]).map(file)} />
      <details className="card p-4">
        <summary className="cursor-pointer font-medium">The other {SECONDS.filter((f) => !f[5]).length} files</summary>
        <div className="mt-4">
          <DataTable numbers caption="Seconds to find the same timetable" head={FILE_HEAD} rows={SECONDS.filter((f) => !f[5]).map(file)} />
        </div>
      </details>
      <Sub title="How we measured">
        <List>
          <li>An Amazon EC2 server that did nothing else (m7a.4xlarge: AMD EPYC 9R14, 16 processors), with 8 runs at a time. Ubuntu 26.04 in Docker, Qt 6.10.2, GCC 15.2 and Clang 21.1. 22 December 2026.</li>
          <li>
            Every version is <code>fet-cl</code> 7.14.1 with one thread. The clock is processor time for the whole program: reading the file, the search, and writing the timetables. It is typically within 0.2% of the time on a clock, and was never more than 9% away.
          </li>
          <li>
            The versions ran in turn on the same processor, each with the same seeds, and the original ran again every time. We timed every file with 2 sets of seeds, 3 times each. The seconds shown are for
            the first set, the middle one of its three runs. Three files count with the first set only, because the original or another version ran out of time (10 minutes) with the second.
          </li>
          <li>Speeds are geometric averages over the files, so every file counts the same, however long it takes.</li>
          <li>Every run wrote exactly the same output files as the original.</li>
          <li>The better build learns from eight of FET's examples. None of them is among the timed files.</li>
          <li>
            The gain doesn't depend on luck, but the time does: with other seeds, the same file can take the original many times as long or as short. Compare versions with the same seeds.
          </li>
        </List>
      </Sub>
    </Section>
  );
}

function SameTimetables() {
  return (
    <Section id="faster" title="Faster, with the same timetables">
      <p>
        Nine patches, almost all to <code>generate.cpp</code> and <code>generate.h</code>, make each step of the search cheaper. For the same seeds FET places the same activities, draws the same random numbers and writes the same files. We posted the first five, for
        FET 7.14.1, on <A href="https://lalescu.ro/liviu/fet/forum/index.php?topic=7061.0">the FET forum</A>.
      </p>
      <SpeedChart
        title="Speed compared with FET 7.14.1 built with its own options"
        rows={[
          { name: "Better build, no patches", ...bar(VERSIONS["clang-pgo-lto"]) },
          { name: "Patches 1 to 5", ...bar(VERSIONS.posted) },
          { name: "Patches 1 to 5, better build", ...bar(VERSIONS["posted-clang-pgo-lto"]) },
          { name: "All nine patches", ...bar(VERSIONS.patched) },
          { name: "All nine patches, better build", ...bar(NINE) },
        ]}
        note={
          <>
            Averages over 16 files, with 95% intervals. <A href="#timing">How we measured, and the seconds for each file.</A> The original used up to {VERSIONS.stock.mb} MB of memory, and Faster FET {NINE.mb} MB.
          </>
        }
      />

      <Sub id="speed-1" title="1. Check only who has each constraint">
        <p>
          <code>randomSwap</code> makes about a hundred checks per time slot. Most loop over all the activity's subgroups or teachers, only to find that none of them has that constraint. This patch works out once, before the search, which ones do. The
          order stays the same, and a check that is left out would have drawn no random number. For the basic clash check, one subgroup stands for all those with exactly the same activities.
        </p>
        <Diff of={EXCERPTS.checks} title="Students' interval max days per week, and the list it now uses." />
      </Sub>

      <Sub id="speed-2" title="2. Choose a room without a list for every room">
        <p>
          In four files we profiled, choosing rooms took between 20% and 83% of the time. <code>chooseRoom</code> stored the conflicting activities of every allowed room, then went through them again to pick out the best rooms. Now it keeps only the best
          so far, in the order found, so the final random choice is the same. An array of marks replaces <code>globalConflActivities.contains()</code>, and lists of preferred rooms that never change are sorted once.
        </p>
        <Diff of={EXCERPTS.rooms} title="Keeping only the best rooms." />
      </Sub>

      <Sub id="speed-3" title="3. Count hours and gaps only for changed days">
        <p>
          <code>tchGetNHoursGaps</code> and <code>sbgGetNHoursGaps</code> counted the whole week again each time. <code>getTchTimetable</code> and <code>getSbgTimetable</code> now note which days lost an activity, and the other days take the numbers FET
          already keeps. This relies on each pair of functions being called one right after the other, as all of FET's code does today.
        </p>
        <Diff of={EXCERPTS.days} title="The teachers' version." />
      </Sub>

      <Sub id="speed-4" title="4. Fewer allocations, lookups and sorting steps">
        <p>
          Short lists in the innermost functions live on the stack (<code>QVarLengthArray</code>), and the rows for the current level are found once. Most slots are usually impossible, so those move to the end before sorting, which leaves few to sort. The
          sort is still stable.
        </p>
        <Diff of={EXCERPTS.sorting} title="Sorting the slots." />
      </Sub>

      <Sub id="speed-5" title="5. Leave loops early">
        <p>Some loops go on after their result can no longer matter: over a day without activities, for a limit that isn't exceeded, or for an activity that was dealt with a moment before.</p>
        <Diff of={EXCERPTS.loops} title="Two of the places." />
      </Sub>

      <Sub id="speed-6" title="6. Keep each person's week as bits">
        <p>
          The basic clash check read the timetable of every teacher and subgroup, for one slot after another. Each person's week is now also kept as bits, one per slot: where they are busy, and where the activity there can't be moved. Putting those of the
          activity's people together tells, for all slots at once, which are impossible and which are free. The hours and gaps of a day are counted from one word of bits. Slots with a "not allowed" weight below 100% still take FET's own path, because
          they draw a random number.
        </p>
        <Diff of={EXCERPTS.bits} title="Skipping impossible slots, and putting the people together." />
      </Sub>

      <Sub id="speed-7" title="7. Pass by whole groups of checks">
        <p>
          Most activities have few constraints, but each slot still passed by all hundred checks. The patch divides them into eight groups and works out once which groups an activity needs. This one costs maintenance: a new check inside a group has to be
          added to its list, or it is skipped. The patch's notes say how.
        </p>
        <Diff of={EXCERPTS.parts} title="At the start of one of the groups." />
      </Sub>

      <Sub id="speed-8" title="8. Cheaper random numbers and sorting">
        <p>
          <code>MRG32k3a</code> gives the same numbers without its two divisions. From level 5 on, <code>randomSwap</code> uses only the best slot, so the patch looks for that one instead of sorting them all. If nothing after the min days check can draw a
          random number for the activity, a slot is dropped as soon as it can't be the best.
        </p>
        <Diff of={EXCERPTS.early} title="Dropping a slot." />
      </Sub>

      <Sub id="speed-9" title="9. Teachers in common">
        <p>With a limit on the activities per teacher in a room, two activities' sets of teachers are now compared as bits. Only files with that constraint gain, such as exam timetables.</p>
      </Sub>

      <Sub id="build" title="The better build">
        <p>
          The last step changes no code. Clang compiles FET with link-time optimisation, guided by a profile from eight of FET's examples, none of which is among the timed files. On nine quick files this gave {times(OPTIONS["clang-pgo-lto"].speed)} times the speed, and the same
          with GCC {times(OPTIONS["gcc-pgo-lto"].speed)}. Instructions of newer processors added nothing, other memory allocators 1% at most, and 2 MB pages 2%.
        </p>
      </Sub>

      <Sub id="checked" title="How we checked that nothing changed">
        <DataTable
          caption="Patched FET against the original"
          head={["Check", "Result"]}
          rows={[
            ["Every output file of the 262 test files that the original solves", "All identical, on ARM and x86-64"],
            ["The search step by step on FET's 267 examples: times, rooms, random-number state and number of calls", "265 identical, 2 left out"],
            ["The same on generated files with rare constraints and our own small files", "174 identical, 183 left out, mostly because they are impossible"],
            ["Changed lines that these runs reach", "509 of 535. We compared the other 26 with the original by reading"],
            ["Two bugs planted on purpose", "Both noticed"],
          ]}
        />
        <p>The table is for the first five patches and FET 7.14.0. With all nine and FET 7.14.1 we repeated the first two on x86-64, with the same results, and compared 216 generated and small files, all identical.</p>
        <p>
          The step-by-step check found a mistake in the first version of patch 8, now corrected: in one example it drew random numbers that FET doesn't draw. For patch 7 we also left out each condition in turn. The tests noticed 78 of 138, so we compared the
          whole list with FET's code as well.
        </p>
        <p>
          The two examples left out are <code>ACHILES-MANHA</code>, which FET refuses, and <code>EEBLJ-Diurno</code>, where one step didn't finish within 60 seconds. The second <A href="#eeblj">turned out to be impossible</A>.
        </p>
      </Sub>

      <Sub title="What to watch for">
        <List>
          <li>
            Some <code>assert</code>s in the innermost loops are gone, because they were slow. If one of those would have caught a bug, the original stops and the patched program goes on.
          </li>
          <li>With a time limit, the patched program gets further before it stops, so an unfinished timetable differs.</li>
          <li>
            If a new version of FET changes the condition at the top of a check's loop, <code>computeListsToCheck()</code> needs the same change. New constraints work without being added to it, except inside the groups of patch 7.
          </li>
          <li>We tested only the command-line program, on Linux.</li>
        </List>
      </Sub>
    </Section>
  );
}

const searchRow = (name: string, v: { speed: number; low: number; high: number; solved: number; runs: number; soft: number }) => [
  name,
  times(v.speed) + range(v),
  `${v.solved} of ${v.runs}`,
  v.soft === 1 ? "The same" : `${Math.abs(v.soft - 1) < 0.005 ? "Under 1" : Math.abs(Math.round(100 * (v.soft - 1)))}% ${v.soft > 1 ? "more" : "fewer"}`,
];

function ChangedSearch() {
  return (
    <Section id="search" title="A changed search, with other timetables">
      <p>
        Two further patches change which moves the search tries. FET's own code still checks every constraint, but the same seeds lead to a different timetable. {!IN_THE_APP.newSearch && "The app doesn't use them yet."}
      </p>
      <LevelsDiagram />

      <Sub id="search-1" title="1. Stop working out a slot that can't be chosen">
        <p>
          From level 5 on, <code>randomSwap</code> tries only the slot with the fewest conflicts, but it first works out every slot in full. A slot's list of conflicting activities only grows, so once it is as long as the best one found, the slot can be
          dropped. The choice between slots follows the same rule as before. Fewer random numbers are drawn, though, and that is why the timetables differ.
        </p>
        <Diff of={EXCERPTS.useless} title="The test, and one of the places that use it." />
      </Sub>

      <Sub id="search-2" title="2. Learn which activities are hard to place again">
        <p>
          FET prefers the slot that displaces the fewest activities, however hard those are to place again. Its record of failures, <code>triedRemovals</code>, guides only level 0. This patch keeps a failure rate for each activity and takes the slot with
          the lowest total cost. The hardest displaced activity goes first, so that a dead end shows early.
        </p>
        <p>
          Below level 0 it follows only the best slot, and it stops after 0.7 calls per activity instead of 2. Your comments call the values 5 and 2 "found practically", and so are ours: we tuned them on 14 files and measured on others.
        </p>
        <Diff of={EXCERPTS.learn} title="The settings, the cost, and how it learns." />
      </Sub>

      <Sub title="Results">
        <DataTable
          caption="57 files, 5 seeds each, at most 100 s: processor time per timetable found, including runs that gave up"
          head={["Version", "Speed against Faster FET (95% interval)", "Runs solved", "Soft conflicts against Faster FET"]}
          rows={[
            searchRow("Faster FET", SEARCH["patched-clang-pgo-lto"]),
            searchRow("Original FET", SEARCH.stock),
            searchRow("With search patch 1", SEARCH["search-1-clang-pgo-lto"]),
            searchRow("With both: New search", SEARCH["search-clang-pgo-lto"]),
          ]}
        />
        <p className="muted text-sm">
          The same machine as <A href="#timing">above</A>, with 12 runs at a time. All but the original have the better build. A file that a version never solves counts as half solved.
        </p>
        <p>
          Of the 50 hardest examples, New search solved {HARD["search-clang-pgo-lto"].solved} within 100 seconds, Faster FET {HARD["patched-clang-pgo-lto"].solved} and the original {HARD.stock.solved}, with one seed each. Some of the rest may have no solution.
        </p>
        <p>
          To check the timetables, a separate script looked for double-booked teachers, subgroups and rooms in 539 of them. We then gave each one back to the original FET with every time and room fixed. Both accepted all 539, and both refused every copy in
          which we planted a clash.
        </p>
      </Sub>

      <Sub title="Where it is worse">
        <List>
          <li>
            <strong className="font-semibold">Soft constraints:</strong> constraints below 100% are broken slightly more often, 3% more in total over the 57 files.
          </li>
          <li>
            <strong className="font-semibold">Some files gain nothing or lose:</strong> <code>GSSS-FET-v1</code> took 117 s per timetable, and 111 s with Faster FET. It was the only one of the 57 that was slower, and with five seeds that may be luck.
          </li>
          <li>
            <strong className="font-semibold">Patch 2 doesn't always help:</strong> on <code>GSSS-FET-v1</code>, <code>terms-example-3</code> and <code>Hama/2019/High-school</code>, search patch 1 alone was faster than both together.
          </li>
          <li>
            <strong className="font-semibold">Overlap in the test files:</strong> several of the measured files come from a school that also has a file among the 14 used for tuning.
          </li>
          <li>
            <strong className="font-semibold">Not tried:</strong> FET's window with several generations at once.
          </li>
        </List>
      </Sub>

      <Sub title="What else we tried">
        <DataTable
          caption="On the 14 tuning files, compared with patch 1 alone. Differences under about 25% mean little"
          head={["Idea", "Speedup"]}
          rows={[
            ["Prefer slots whose activities are easy to place again", "1.7 to 2.0"],
            ["One slot from level 3 instead of level 5", "1.6"],
            ["One slot from level 8", "0.6, so slower"],
            ["Hardest displaced activity first", "1.5"],
            ["Skip slots that displace more than 4 activities", "1.3"],
            ["Fewer calls: 1, 0.5 or 0.2 per activity", "1.2 to 1.35, but fewer files solved"],
            ["More calls: 5 per activity", "0.6, so slower"],
            ["Other rules for what to remove at level 0", "0.5 to 0.75. FET's own rule is the best we know"],
          ]}
        />
      </Sub>
    </Section>
  );
}

function Impossible() {
  return (
    <Section id="impossible" title="Explaining an impossible timetable">
      <p>
        FET refuses many impossible files with a clear message before its search starts, and 7.14.1 added checks of minimum against maximum hours daily. When a file passes those checks, the search can't tell "impossible" from "not found yet". A constraint solver can, so we wrote FET's constraints a second time as a
        model for <A href="https://developers.google.com/optimization">OR-Tools CP-SAT</A>.
      </p>
      <p>
        {IN_THE_APP.impossibleCheck ? "The app runs it beside FET in every generation." : <>The app doesn't have it yet: it is <Repo path="pull/15">pull request 15</Repo>.</>} It looks for a proof that no timetable exists, then narrows the file down to a
        few constraints and activities that already clash. FET keeps running unchanged. Before a reason is shown, FET gets only those constraints and activities for 3 seconds, and if it can place them the finding is dropped.
      </p>
      <DataTable
        caption="Files made impossible on purpose, from examples that FET solves"
        head={["Program", "Says that it is impossible", "No answer"]}
        rows={[
          ["FET, four runs of 20 s (23 files)", "16, at once, from the checks before its search", "7"],
          ["Solver, four processors (the same 23 files)", "23, the slowest after 4.4 s", "0"],
          ["Solver as set up for the app, one processor, 5 s (another 23 files, made the same way)", "19, each with a reason", "4"],
        ]}
      />
      <p className="muted text-sm">Several of these files also left an activity without any slot, which makes them easier than we intended. On 206 examples that FET solves, the solver never said "impossible": it found no proof for 127 and doesn't cover 79.</p>

      <Sub title="One of FET's own examples is impossible">
        <p id="eeblj" className="scroll-mt-20">
          In <code>examples/FET-5-official/Brazil/2/EEBLJ-Diurno.fet</code>, activities 772, 773 and 774 are permanently locked on the same day (Sexta), at the 2ª, 3ª and 4ª hours. They share a constraint for min days between activities (95%, not
          consecutive if on the same day), together with 771 and 775. Since version 6.4.0, <code>randomSwap</code> allows no more than two such activities on one day, whatever the weight, so the search can't finish. This is a known effect: the
          ChangeLog for 6.4.0 warns that some locked timetables may become impossible, and says to unlock them and generate again. A check before the search could tell the user so.
        </p>
      </Sub>

      <Sub title="Its limits">
        <List>
          <li>It covers about 90 constraint types, in the Official and Terms modes. It says "not supported" for the Mornings-Afternoons and Block planning modes and for about 10 other types.</li>
          <li>Finding no proof doesn't mean that a timetable exists.</li>
          <li>The model is tested, not formally proved. Our tests found two real mistakes in it, now fixed. One could have called a possible file impossible.</li>
          <li>It is a second description of FET's rules, so it has to follow every change in FET.</li>
        </List>
        <p>
          We also tried the solver as a replacement for FET's search. On 56 slow or unsolved examples it found 17 timetables, and FET found 38, both with four processors. FET had 60 seconds on every file. The solver had 60 seconds on 19 of them, and only 20 on
          the 37 that FET had solved before. The solver did solve two files that FET didn't, <code>terms-example-6</code> and <code>GSSS-FET-v1</code>, but FET had only one attempt at each, with four runs side by side. It isn't a replacement.
        </p>
      </Sub>
    </Section>
  );
}

function Rattle() {
  return (
    <Section id="rattle" title="FET's search in another language">
      <p>
        As a side project, we also rewrote FET's search in <A href="https://github.com/anthropics/rattle">Rattle</A>, a language in which the compiler proves that a program can't crash or read outside its tables. It is not something for FET to
        take over, but two results may interest you.
      </p>
      <List>
        <li>
          <strong className="font-semibold">Porting FET's search is possible, step for step.</strong> It covers all 357 constraint types and every mode, and takes the same steps as FET on 266 of its 267 examples. Both refuse the last one,{" "}
          <code>ACHILES-MANHA</code>, with the same message.
        </li>
        <li>
          <strong className="font-semibold">The gain came from the data layout, not the language.</strong> With FET's search it is level with the patched C++: 2% less time in all over 192 examples. What made its first version fast, weeks and days
          kept as bits, is now <A href="#pick-weeks">a patch for FET</A>.
        </li>
      </List>
      <p>
        The proofs don't say that a timetable is right. That rests on the comparisons with FET. The app can use this search, but it is turned off. More in <Repo path="docs/status/rattle-engine.md" /> and <Repo path="docs/status/6s.md" />.
      </p>
    </Section>
  );
}

function Reproduce() {
  return (
    <Section id="reproduce" title="Source code and how to repeat this">
      <p>Everything here is under the GNU AGPL version 3, like FET. Please use any part of it that helps you.</p>
      <DataTable
        caption="Where to find it"
        head={["What", "Where"]}
        rows={[
          ["The nine speed patches, with notes for each", <Repo path="patches/fet-7.14.1/README.md" />],
          ["The two corrections, with test files for the crash", <Repo path="patches/fet-7.14.1-fixes/README.md" />],
          ["The four small additions, with the checks of each", <Repo path="patches/fet-7.14.1-features/README.md" />],
          ["The speed and search patches that work alone", <Repo path="patches/fet-7.14.1-single/README.md" />],
          ["Checks and timings of the patches that work alone", <Repo path="docs/status/fet-single.md" />],
          ["Checks of the speed patches", <Repo path="docs/status/fet-speed.md" />],
          ["All measurements of builds", <Repo path="oracle/bench/RESULTS.md" />],
          ["The two search patches", IN_THE_APP.newSearch ? <Repo path="patches/fet-7.14.1-search/README.md" /> : <Repo path="pull/14">Pull request 14</Repo>],
          ["Measurements of the search", IN_THE_APP.newSearch ? <Repo path="docs/status/fet-search.md" /> : <Repo path="pull/14">Pull request 14</Repo>],
          ["The research on the constraint solver", <Repo path="docs/status/solver-research.md" />],
          ["The solver in the app", IN_THE_APP.impossibleCheck ? <Repo path="docs/status/impossible.md" /> : <Repo path="pull/15">Pull request 15</Repo>],
        ]}
      />
      <p>With FET's source unpacked in <code>upstream/fet-7.14.1</code>, these build the programs and repeat the checks of the speed patches:</p>
      <pre tabIndex={0} aria-label="Commands" className="card overflow-x-auto p-4 font-mono text-xs leading-5">
        {`oracle/bench/bench.sh build stock patched stock-trace patched-trace
oracle/bench/bench.sh run time --candidate patched
oracle/bench/bench.sh run check --candidate patched --timelimit 900
oracle/bench/bench.sh same --seconds 1`}
      </pre>
      <p>This measures every speed on this page again, in about two hours on 16 processors:</p>
      <pre tabIndex={0} aria-label="Command for the timings" className="card overflow-x-auto p-4 font-mono text-xs leading-5">
        oracle/bench/all_timings.sh
      </pre>
      <p>
        If something here is wrong or unfair to FET, please say so in <A href="https://lalescu.ro/liviu/fet/forum/index.php?topic=7061.0">the forum topic</A>, and we'll correct it.
      </p>
    </Section>
  );
}

function Changes() {
  return (
    <Section id="changes" title="Changelog">
      <dl className="space-y-4">
        {CHANGES.map((c) => (
          <div key={c.date}>
            <dt className="font-semibold">
              <time dateTime={c.date}>{day(c.date)}</time>
            </dt>
            <dd className="mt-1.5">
              <List>
                {c.what.map((w, i) => (
                  <li key={i}>{w.to ? <A href={`#${w.to}`}>{w.text}</A> : w.text}</li>
                ))}
              </List>
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

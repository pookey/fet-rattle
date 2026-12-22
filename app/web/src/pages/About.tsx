// /about: what this project changed in FET, for FET's developers. Visible without signing in.
// Its figures come from oracle/bench/RESULTS.md and docs/status/{fet-speed,fet-build,fet-search,solver-research,impossible}.md: change them there first.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useEffect } from "react";
import { PublicPage } from "../components/PublicPage";
import { EXCERPTS } from "./about-fet/excerpts";
import { A, DataTable, Diff, FlowDiagram, LevelsDiagram, List, Repo, Section, SpeedChart, Sub } from "./about-fet/parts";
import { IN_THE_APP } from "./about-fet/status";

const CONTENTS = [
  ["app", "How the app uses FET"],
  ["faster", "Faster, with the same timetables"],
  ["search", "A changed search, with other timetables"],
  ["impossible", "Explaining an impossible timetable"],
  ["reproduce", "Source code and how to repeat this"],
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
        <HowTheAppUsesFet />
        <SameTimetables />
        <ChangedSearch />
        <Impossible />
        <Reproduce />
      </div>
    </PublicPage>
  );
}

function Intro() {
  return (
    <div className="space-y-4">
      <p className="text-lg">
        Timetabler is a web app built on <A href="https://lalescu.ro/liviu/fet/">FET</A>, the timetabling program by Liviu Lalescu, Volker Dirr and contributors. This page is written for them. It shows what we changed in FET's generator, how we
        measured and checked it, and where it falls short.
      </p>
      <p>
        This isn't an official FET site, and FET's authors haven't endorsed it. Everything that makes the timetables work is theirs. The patches, the measurements and this page were made with an AI assistant (Claude), directed by one person. As of 22
        December 2026, nobody who knows FET's code well has reviewed them.
      </p>
      <DataTable
        caption="Three versions of fet-cl 7.14.1"
        head={["Version", "What is different", "Timetable for the same seeds", "Speed", "In the app"]}
        rows={[
          ["Original FET", "Nothing", "FET's", "1", IN_THE_APP.newSearch ? "Yes, as a choice" : "Used for tests"],
          ["Faster FET", "Five patches, and a build guided by a profile", "Identical", "2.04 times the original", IN_THE_APP.newSearch ? "Yes, by default" : "Yes"],
          ["New search", "Two more patches, which change the search", "Different, under the same constraints", "6.7 times Faster FET", IN_THE_APP.newSearch ? "Yes, as a choice" : <Repo path="pull/14">Not yet (pull request 14)</Repo>],
        ]}
      />
      <p className="muted text-sm">The two speeds come from different machines and different files, so they can't be multiplied. Both are averages, and both vary a lot from file to file. We measured them with FET 7.14.0. Its generator (<code>generate.cpp</code> and{" "}
        <code>generate.h</code>) is the same in 7.14.1.</p>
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

function SameTimetables() {
  return (
    <Section id="faster" title="Faster, with the same timetables">
      <p>
        Five patches to <code>generate.cpp</code> and <code>generate.h</code> make each step of the search cheaper. For the same seeds FET places the same activities, draws the same random numbers and writes the same files. We posted a version for FET
        7.14.1 on <A href="https://lalescu.ro/liviu/fet/forum/index.php?topic=7061.0">the FET forum</A>.
      </p>
      <SpeedChart
        title="Speed compared with FET 7.14.0 built with its own options"
        rows={[
          { name: "Original FET, measured again", value: 1, low: 1, high: 1.01 },
          { name: "Better build, no patches", value: 1.27, low: 1.26, high: 1.28 },
          { name: "Patches, FET's build options", value: 1.5, low: 1.48, high: 1.52 },
          { name: "Patches and better build", value: 2.04, low: 1.98, high: 2.1 },
        ]}
        note="CPU time of the whole program, with 95% intervals. Apple M4, Linux in Docker, 9 of FET's examples, 2 sets of seeds, 5 repeats, 22 December 2026. With patches and better build together, the gain runs from 1.35 to 2.88 times by file."
      />
      <p>
        On a cloud machine (Xeon, 2.1 GHz) the patches alone gave 1.58 times on nine quick files and 1.55 times on seven long ones. The smallest gain there was 1.23 times and the largest 2.13. Peak memory rose by about 4 MB.
      </p>

      <Sub title="1. Check only who has each constraint">
        <p>
          <code>randomSwap</code> makes about a hundred checks per time slot. Most loop over all the activity's subgroups or teachers, only to find that none of them has that constraint. This patch works out once, before the search, which ones do. The
          order stays the same, and a check that is left out would have drawn no random number. For the basic clash check, one subgroup stands for all those with exactly the same activities.
        </p>
        <Diff of={EXCERPTS.checks} title="Students' interval max days per week, and the list it now uses." />
      </Sub>

      <Sub title="2. Choose a room without a list for every room">
        <p>
          In four files we profiled, choosing rooms took between 20% and 83% of the time. <code>chooseRoom</code> stored the conflicting activities of every allowed room, then went through them again to pick out the best rooms. Now it keeps only the best
          so far, in the order found, so the final random choice is the same. An array of marks replaces <code>globalConflActivities.contains()</code>, and lists of preferred rooms that never change are sorted once.
        </p>
        <Diff of={EXCERPTS.rooms} title="Keeping only the best rooms." />
      </Sub>

      <Sub title="3. Count hours and gaps only for changed days">
        <p>
          <code>tchGetNHoursGaps</code> and <code>sbgGetNHoursGaps</code> counted the whole week again each time. <code>getTchTimetable</code> and <code>getSbgTimetable</code> now note which days lost an activity, and the other days take the numbers FET
          already keeps. This relies on each pair of functions being called one right after the other, as all of FET's code does today.
        </p>
        <Diff of={EXCERPTS.days} title="The teachers' version." />
      </Sub>

      <Sub title="4. Fewer allocations, lookups and sorting steps">
        <p>
          Short lists in the innermost functions live on the stack (<code>QVarLengthArray</code>), and the rows for the current level are found once. Most slots are usually impossible, so those move to the end before sorting, which leaves few to sort. The
          sort is still stable.
        </p>
        <Diff of={EXCERPTS.sorting} title="Sorting the slots." />
      </Sub>

      <Sub title="5. Leave loops early">
        <p>Some loops go on after their result can no longer matter: over a day without activities, for a limit that isn't exceeded, or for an activity that was dealt with a moment before.</p>
        <Diff of={EXCERPTS.loops} title="Two of the places." />
      </Sub>

      <Sub title="The better build">
        <p>
          The last step changes no code. Clang compiles FET with link-time optimisation, guided by a profile from eight of FET's examples, none of which is among the timed files. GCC does almost as well (1.25 times, against Clang's 1.27). Newer processor
          instructions, other memory allocators and 2 MB pages gave nothing we could measure.
        </p>
      </Sub>

      <Sub title="How we checked that nothing changed">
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
        <p>We made these checks with FET 7.14.0. With 7.14.1 we repeated the first two on x86-64, with the same results.</p>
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
            If a new version of FET changes the condition at the top of a check's loop, <code>computeListsToCheck()</code> needs the same change. New constraints work without being added to it.
          </li>
          <li>We tested only the command-line program, on Linux.</li>
        </List>
      </Sub>
    </Section>
  );
}

function ChangedSearch() {
  return (
    <Section id="search" title="A changed search, with other timetables">
      <p>
        Two further patches change which moves the search tries. FET's own code still checks every constraint, but the same seeds lead to a different timetable. {!IN_THE_APP.newSearch && "The app doesn't use them yet."}
      </p>
      <LevelsDiagram />

      <Sub title="1. Stop working out a slot that can't be chosen">
        <p>
          From level 5 on, <code>randomSwap</code> tries only the slot with the fewest conflicts, but it first works out every slot in full. A slot's list of conflicting activities only grows, so once it is as long as the best one found, the slot can be
          dropped. The choice between slots follows the same rule as before. Fewer random numbers are drawn, though, and that is why the timetables differ.
        </p>
        <Diff of={EXCERPTS.useless} title="The test, and one of the places that use it." />
      </Sub>

      <Sub title="2. Learn which activities are hard to place again">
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
          caption="CPU time per timetable found, including runs that gave up"
          head={["Files and limit", "Compared with", "Speedup (95% interval)", "Runs solved", "Soft conflicts"]}
          rows={[
            ["Patch 1 alone: 57 files, 5 seeds, 100 s", "Speed patches", "2.3 (2.1 to 2.7)", "263 of 281, was 225 of 282", "1% more"],
            ["Both: 57 files, 5 seeds, 100 s", "Speed patches", "7.9 (7.0 to 9.6)", "275 of 281, was 225 of 282", "4% more"],
            ["Both: 15 of those files, 4 seeds, 60 s", "Faster FET, same build", "6.7 (5.6 to 8.2)", "60 of 60, was 58 of 60", "2% more"],
          ]}
        />
        <p className="muted text-sm">
          Cloud machine with 4 virtual processors, 22 December 2026, where one run varies by 10 to 20%. We haven't repeated this on a quieter machine. The first two rows used a prototype with the same settings. The final patches gave the same timetable and
          random-number state in all 60 runs we compared.
        </p>
        <p>
          Of the 50 hardest examples, both patches solved 34 within 100 seconds, with one seed each. The original hadn't solved 43 of those 50 in 60 seconds. The other 16 stay unsolved, and some may have no solution.
        </p>
        <p>
          To check the timetables, a separate script looked for double-booked teachers, subgroups and rooms in 303 of them. We then gave each one back to the original FET with every time and room fixed. Both accepted all 303, and both refused every copy in
          which we planted a clash.
        </p>
      </Sub>

      <Sub title="Where it is worse">
        <List>
          <li>
            <strong className="font-semibold">Soft constraints:</strong> constraints below 100% are broken slightly more often, 2 to 4% more in total. Over 42 files there were more soft conflicts in 18, fewer in 12 and the same in 12.
          </li>
          <li>
            <strong className="font-semibold">Some files gain nothing or lose:</strong> <code>terms-example-3</code> took 23 s instead of 18 s with Faster FET. <code>Hama/2019/High-school</code> took 63 s with both patches and 45 s with the first alone.{" "}
            <code>GSSS-FET-v1</code> was solved in 2 of 5 runs by every version.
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

function Reproduce() {
  return (
    <Section id="reproduce" title="Source code and how to repeat this">
      <p>Everything here is under the GNU AGPL version 3, like FET. Please use any part of it that helps you.</p>
      <DataTable
        caption="Where to find it"
        head={["What", "Where"]}
        rows={[
          ["The five speed patches, with notes for each", <Repo path="patches/fet-7.14.1/README.md" />],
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
      <p>
        If something here is wrong or unfair to FET, please say so in <A href="https://lalescu.ro/liviu/fet/forum/index.php?topic=7061.0">the forum topic</A>, and we'll correct it.
      </p>
    </Section>
  );
}

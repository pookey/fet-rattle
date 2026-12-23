# Timetabler

A web app for making school timetables, which a school's staff can use together. It is built on
[FET](https://lalescu.ro/liviu/fet/), the free timetabling program, with a modern interface in place of FET's desktop windows and a faster engine underneath.

![A class's week in the app, with subjects, teachers and rooms, and buttons to lock lessons, print and publish](docs/screenshots/timetable.png)

- **It works with FET's files.** Open a `.fet` file, edit it, and download one that FET opens as it is. All four of FET's modes and all its constraints are there.
- **People work together.** Schools have owners, editors and viewers. Others' edits appear as they happen, and any earlier version can be restored.
- **Timetables are easy to adjust and share.** Drag a lesson to another time, generate again around it, then print every week or publish a read-only link.
- **It is faster than FET.** The default engine makes the same timetables about 2.4 times as fast, and another search is faster still.
- **It can say why a timetable is impossible**, where FET would go on trying.

The app's own screens are in English only. Its Features page has the full list of what it does.

## A look around

**Plan who teaches what.** Classes by subjects, and each teacher's load.

![Activity planning: a table of classes by subjects, with the hours and the teacher in each cell](docs/screenshots/planning.png)

**Generate.** Choose a time limit and an engine. It runs on the server, so you can leave the page.

![The Generate page, with a choice of time limit, engine and number of timetables](docs/screenshots/generate.png)

**Find out what clashes.** When it can prove that the rules can't all hold, it names the ones to change.

<img src="docs/screenshots/impossible.png" width="600" alt="This timetable is impossible as it stands: two teachers are only available at the same five times, and have six lessons with the same class">

The school in these pictures is made up.

## Try it

You need Docker. The first build compiles FET several times over, which takes about 25 minutes.

    git clone https://github.com/pookey/fet-rattle.git
    cd fet-rattle/app
    docker compose up --build -d

Then open http://localhost:8080, sign in with any name and email, and choose **Try an example**.

That sign-in is only for trying the app on your own machine. [app/README.md](app/README.md) covers real sign-in, backups, settings and development.

## The engines

You choose one each time you generate:

| Engine | Speed | Timetables |
|---|---|---|
| Original FET | FET 7.14.1 as published | FET's own |
| **Faster FET** (the default) | About 2.4 times as fast as the original | The same as the original's, for the same random seeds |
| New search | About 6.4 times as fast as Faster FET, and solves more of the hard ones | Different ones, under the same rules. They miss slightly more of the optional rules |

These are averages over FET's example files, and they vary a lot from file to file: [how they were measured](oracle/bench/RESULTS.md).
Both faster engines are FET's C++ with patches that you can apply yourself: [the speed patches](patches/fet-7.14.1/README.md) and
[the new search](patches/fet-7.14.1-search/README.md). The app's About page explains them for FET's developers.

### Side quest: the engine in Rattle

We are also rewriting FET's engine in [Rattle](https://github.com/anthropics/rattle), a language whose programs carry machine-checked proofs.
It handles all 357 of FET's constraint types. With FET's own search it is about as fast as Faster FET, and with the new search it took 17% less time than the C++ version.
The proofs show that it doesn't crash, not that its timetables are right: for that we compare its results with the C++ engines'.

The app can offer it as a fourth, experimental engine. It is off by default, because Rattle is a research preview that its makers advise against using in production.
The code is in [rattle/](rattle), and [PLAN.md](PLAN.md) has the design and the limits of what is proved.

## Status

The app works and is under active development. It hasn't had an outside security test, so think twice before putting real staff or pupil data in it.
Most of the work is done by AI agents (Claude), which follow [CLAUDE.md](CLAUDE.md).

## Where things are

| Folder | What |
|---|---|
| [app/](app) | The web app, in TypeScript: interface, API, worker, and the translator to and from `.fet` |
| [patches/](patches) | The changes to FET's C++ engine |
| [oracle/](oracle) | Tests and timings against the original FET, and the check for impossible timetables |
| [rattle/](rattle) | The engine in Rattle |
| [docs/](docs) | [The app's design](docs/design/webapp.md), and a status file for each piece of work |

## Credits and licence

FET is by Liviu Lalescu, Volker Dirr and contributors. This is an independent derivative work, not made or endorsed by them or by Anthropic.
It is under the [GNU Affero General Public License, version 3](LICENSE), as FET is. If you run a changed version for others, you must offer them its source.

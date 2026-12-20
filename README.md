# FET in Rattle

A port of [FET](https://lalescu.ro/liviu/fet/) 7.14.0, the school timetabling program, to
[Rattle](https://github.com/anthropics/rattle), a language whose programs carry machine-checked proofs.
The aim is a web-based timetable designer that can't return an invalid timetable: whatever the search finds has to
pass a checker that is proved to accept only timetables that meet their specification.

**Status: just started. There is nothing to use yet.** See [PLAN.md](PLAN.md) for the design, the phases and the limits of what is proved.

Rattle is an unaudited, unmaintained research preview whose authors advise against production use, so the same goes for this.
Most of the work here is done by AI agents (Claude), and [CLAUDE.md](CLAUDE.md) has their instructions.

## Credits and licence
FET is by Liviu Lalescu, Volker Dirr and contributors. This is an independent derivative work, not made or endorsed by them or by Anthropic.
It is under the [GNU Affero General Public License, version 3](LICENSE), as FET is.

## Building
The sources of FET 7.14.0 go in `upstream/fet-7.14.0` and those of Rattle, at commit `3237c149`, in `upstream/rattle`. Neither is in this repository.
Proofs need x86-64 Linux. `infra/` has the scripts that build the Rattle compiler on an AWS machine, which costs money while it runs.

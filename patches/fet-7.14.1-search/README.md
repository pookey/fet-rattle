# Search patches for FET 7.14.1

Two patches that change how FET searches. For the same seeds they give **other timetables** than stock FET, under the same constraints.
Measurements and checks: `docs/status/fet-search.md`.

They are derived from FET by Liviu Lalescu, Volker Dirr and contributors, and are AGPL-3.0 like FET. The result is not the official FET.
They touch only `generate.cpp` and `generate.h` in `src/engine/`, and go on top of the speed patches in `patches/fet-7.14.1/`:

    cd fet-7.14.1 && for p in PATH/TO/patches/fet-7.14.1/*.patch PATH/TO/patches/fet-7.14.1-search/*.patch; do patch -p1 -F0 < "$p"; done

| Patch | What FET does | What it does instead |
|---|---|---|
| 0001 | Below the first levels of its tree, FET works out all the conflicts of every slot, then uses only the best slot, or only a free one | Drops a slot as soon as it can't be the one used. The choice between slots is the same, but fewer random numbers are drawn |
| 0002 | Takes the slot that displaces the fewest activities, and tries every slot down to level 5, for up to 2 calls per activity | Counts how often each activity could not be placed again after it was displaced, and takes the slot whose activities are easiest to place again. The hardest of them goes first. Below the top level it follows only the best slot, for up to 0.7 calls per activity |

0002 needs 0001. 0001 also works alone.

Constraints are checked by FET's own code, unchanged. 0001 leaves a slot only right after one of FET's checks, with the same clean-up
as when that check finds the slot impossible.

# Single patches for FET 7.14.1

For whoever wants one change and not the whole series: each of these goes on FET 7.14.1 as it is. The exception is `search-2`, which needs `search-1`.
They are the same changes as in `patches/fet-7.14.1` (the speed patches) and `patches/fet-7.14.1-search`, without what those need from the patches before them.

They are derived from FET by Liviu Lalescu, Volker Dirr and contributors, and are AGPL-3.0 like FET. The result is not the official FET.

    cd fet-7.14.1 && patch -p1 -F0 < PATH/TO/patches/fet-7.14.1-single/NAME.patch

Checks and measured speed: `docs/status/fet-single.md`.

| Patch | Timetables | What it does |
|---|---|---|
| `random-numbers-without-division` | the same | The same random numbers with shifts and additions instead of two divisions. Part of 0008 |
| `choose-rooms-without-rebuilding-lists` | the same | 0002. `chooseRoom` keeps only the best rooms so far |
| `count-hours-and-gaps-only-for-the-days-that-changed` | the same | 0003 |
| `fewer-allocations-table-lookups-and-sorting-steps` | the same | 0004 |
| `shorter-loops` | the same | 0005, without the parts that need 0001, 0002 or 0004 |
| `teachers-in-common-as-bits` | the same | 0009. Only for files with a limit on the activities per teacher in a room |
| `search-1-stop-evaluating-a-slot-that-cannot-be-chosen` | others | 0001 of the search patches |
| `search-2-learn-which-activities-are-hard-to-place-again` | others | 0002 of the search patches |

Patch 0001 of the speed patches, `check-only-the-subgroups-and-teachers-that-have-each-constraint`, needs no others either, so it has no copy here.
Patches 0006 to 0008 build on the ones before them: use the series in `patches/fet-7.14.1` for those.

**The speed patches here can't be put on top of each other**, because they change some of the same lines. For several at once, use the series, which can be
stopped after any patch. `random-numbers-without-division` is the exception: it changes a file of its own, and goes with any of the others, or with the series up to 0007.
`search-1` also applies after most of them, but that was only tested alone and on top of the whole series.

If a patch in one of the other folders changes, change its copy here, and run the checks in `docs/status/fet-single.md` again.

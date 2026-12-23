# A dialog for FET: when a chosen group of teachers is free

`patches/fet-7.14.1-features/common-free-periods-of-teachers.patch` adds it to FET 7.14.1's graphical program. The README beside it says what it does. It is on the
About page's list. Nobody has offered it to FET's authors.

## Checks (real results)

    oracle/freeperiods/build.sh upstream/fet-7.14.1 WORK      # Qt 6.10 or later, CMake, Ninja; about 5 minutes on 4 cores
    oracle/freeperiods/check.py WORK --seconds 2 --jobs 4     # about 90 seconds

`build.sh` applies the patch to a copy of FET and adds `try.inc`, which drives the real dialog without a screen: it opens each example, generates, opens the dialog from the
menu, and selects each teacher alone and 20 random groups for 1 to 3 hours. `check.py` works out every cell again from FET's own "Teachers' Free Periods" page.

- RESULT
- Built with Qt 6.12.1 and GCC through CMake, on Linux. The patch goes on without fuzz and gives no compiler warnings in its files.
- With Qt 5.15 the new files compile, checked by themselves. FET's `.pro` files list them, but no whole build was made from those.
- A picture of the dialog was looked at, with 4 teachers of the Hopwood example: the app's page gives the same times.
- MUTANTS

## Missing

- Not tried on a real screen, on Windows or on a Mac, or in a right-to-left language.
- The messages before the dialog opens ("Please generate, firstly" and so on) are copied from the other views and weren't run.
- The texts under the table were only read in the picture.
- FET's translation files and ChangeLog are left to its authors.

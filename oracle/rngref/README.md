# MRG32k3a reference values

`vectors.txt` is printed by `driver.cpp`, built by `build_and_run.sh` against the original's own, unmodified
`timetable_defs.{h,cpp}` (FET 7.14.1) in a container. Plain text, one `name.kind: numbers` line each.

For each seed set `NAME` (six seeds in the order s10 s11 s12 s20 s21 s22):
- `NAME.seed`: the six seeds.
- `NAME.ui`: 20 successive `uiMRG32k3a()` values from a fresh generator.
- `NAME.state_after20`: the six state values after those 20 draws.
- `NAME.intK`: 12 successive `intMRG32k3a(K)` values from a fresh generator (K = 1,2,3,5,7,10,12,60,100,1000,65535,2147483647).
- `NAME.alt`: 20 values from alternating `uiMRG32k3a()` then `intMRG32k3a(6)`, ten times.
- `NAME.after1e6`: 5 `uiMRG32k3a()` values after discarding the first 1,000,000 draws.

Algorithm (timetable_defs.cpp): m1=4294967087 m2=4294944443 a12=1403580 a13n=810728 a21=527612 a23n=1370589, all in 64-bit signed
integers, C++ `%` (truncating, then add the modulus if negative).
`ui`: p1=(a12*s11-a13n*s10)%m1; s10,s11,s12=s11,s12,p1; p2=(a21*s22-a23n*s20)%m2; s20,s21,s22=s21,s22,p2; p=p1-p2, +m1 if negative.
`int(k)` = (ui*k)/m1, one draw always.

Facts found: the original forces `assert` on (`#undef NDEBUG` in timetable_defs.h), so a seed s20..s22 in [m2, m1) passes
fet-cl's range check (it tests against m1) and then aborts with "Assertion failed: _s20 < m2" (exit 139). Seen with the oracle image.

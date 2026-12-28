# Would Blood make FET faster, or let it run in the browser?

2026-12-28. An experiment with [Blood](https://github.com/anomalyco/blood) 0.0.25, a new language that calls itself early pre-alpha.

- **Faster on a server: no.** With the same data layout, Blood takes 1.19 times as long as C++, and as long as the Rattle engine.
- **In the browser: yes, it works**, and so does C++, which is faster there too.

## What was compared
The core of FET's search with its own order of random numbers: basic clashes, times not available, minimum days between activities and teachers' gaps.
The data layout is that of the first `speed_search`. `oracle/bench/blood/core.cpp` and `oracle/bench/blood/core/main.blood` are the same program, function for
function. None of FET's other constraint types are there, and no rooms.

Schools: 8 of FET's examples, and 5 made-up ones cut down to these constraints. Blood and C++ gave the same result on all 13: slots, rounds, calls, moves and random
state. On 5 of the 8 examples that is also FET's recorded result. The other 3 differ from it in both languages. The likely reason, not checked, is activities with a fixed time,
which this core has no special case for. A 14th school was stopped at a limit of rounds, with the same random state in both.

## Times
A shared cloud machine (Intel Xeon, 2.1 GHz), one core, best of 3 or 4 runs in turns. One run varies by 10 to 20%, sometimes more.

| natively, total ms | C++ (Clang 18, -O3) | Blood | Blood, unchecked arithmetic | C++, old layout |
|---|---|---|---|---|
| 8 examples | 1835 | 2184 | 2275 | 3447 |
| 5 made-up schools | 520 | 616 | 635 | 1280 |

On the 5 examples with FET's recorded result the Rattle engine took 2101 ms and Blood 2094. The Rattle engine knows all constraint types and looks for them, so
a whole engine in Blood would probably be slower than it.

| WebAssembly in Chromium 159, total ms | C++ (Emscripten) | Blood | Blood, unchecked arithmetic |
|---|---|---|---|
| 8 examples | 2203 | 4284 | 2856 |

- C++ in the browser takes 1.2 times as long as natively.
- Blood checks each sum for overflow. WebAssembly has no cheap way to do that, so it costs a third of the time there. `@overflow(wrap)` on each function turns it off.
  Blood still checks indices, which C++ doesn't.
- Three searches at once, each in its own web worker, were as fast as one alone (4 processors).
- The module is about 50 KB in both languages.

## What it means for solving in the browser
- The way to try first is the app's own engine, FET's C++ with our patches, built with Emscripten. FET's command-line program needs only Qt Core, and Qt
  supports WebAssembly officially. **Nobody has built it yet**, so its size, memory use and speed in a browser aren't known.
- Blood would need a port of all constraint types first, as Rattle did, and nothing in these times pays for that.
- Rattle can't do it: it makes programs for x86-64 only.
- The live site has one core for generating, so a visitor's own computer could do more, with several seeds at once. A result from a browser has to be checked on the server
  before others see it.

## Commands
```
clang++ -std=c++20 -O3 -march=x86-64-v3 oracle/bench/blood/core.cpp -o core_cpp
cd oracle/bench/blood/core && blood build -o core_blood
blood build core.solve --target wasm32-unknown-unknown --emit cdylib -o core.wasm
python3 oracle/bench/blood/native.py 3 cpp=./core_cpp blood=./core_blood -- FILE.dump ...
```
`worker.js` is the web worker that ran the modules. The C++ module was `core.cpp` with `main` changed into the same `solve(data, length, rounds, tries)` as in `main.blood`.

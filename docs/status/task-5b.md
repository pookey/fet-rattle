# Task 5b: precompute
Paths: `rattle/precompute*` (new crates), `oracle/trial` (more dumps if needed), `docs/status/5b.md`. VM name: `proofs`.
Port `generate_pre.cpp` (27,401 lines): from `model`'s `CheckedRules` (read with `xml_fet::read`) to the dense data that `generate` uses, and all its messages, the same text and order.
1. Start with what the trial's four constraints need, and compare its output with the dumps of 5a, byte for byte, so `generate_trial` can run from a `.fet` file.
2. Then the other constraints, family by family, most used in the 267 examples first. Each has a dump to compare with, made by the patched original.
3. A constraint not ported yet gives "not supported yet", never nothing.
Level 1 and 2 for all of it. Cite the original's function and lines at the head of each file. Plant bugs for each contract. Crates of about a thousand lines.
Write a status note after each family; a usage limit can stop you at any time. Stop and report after about eight hours of work.

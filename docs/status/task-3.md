# Task 3: model and xml
Paths: `rattle/model`, `rattle/xml`, other new crates under `rattle/` whose names start with `model_` or `xml_`, `tools/schema` (an output step for Rattle), `docs/status/3.md`. VM name: `model`.
You wrote `docs/design/model.md` and `tools/schema`. Read `docs/status/2.md` too: its advice on the language and on weak contracts comes from real proofs.

1. `model`: entities, the constraint schema as a generated table, rules with their `Writable` invariant, and numbers (weights as whole millionths).
   All levels 1 and 2. Generated code has to prove as well; split it by size, and say in its header how to make it again.
2. `xml`: a small reader and writer for XML, then reading and writing `.fet` with all legacy rules. Errors have the original's line, column and text.
3. A small command-line program (`rattle/model_cli` or similar) that reads a file, prints the messages, and writes it again, so that `tools/schema/verify.py`'s files can test it on the VM.
   Copy the files that it needs to the VM by way of `infra/vm.sh` (it doesn't send `oracle/work`).
4. Level 3, in this order, as far as it goes at a reasonable cost: escaping then unescaping text gives it back; number to text to number; the XML writer then reader; whole-file write then read for `Writable` rules.
   Prove the first two. For the others, report the cost before spending more than about four hours on them.
Acceptance: the same result as the original for all 267 examples and the made-up files, apart from the differences that `model.md` lists. Everything builds verified. Plant bugs for each contract.
Keep the working set small: write a status note after each crate, since a usage limit can stop you at any time.

#!/usr/bin/env python3
r"""Plants one bug at a time in a crate and checks that its build refuses each one. Only for a copy on the VM, which it edits:
    infra/vm.sh NAME-bugs 'cd rattle && python3 valid/plant_bugs.py rng'
The bugs are in CRATE/bugs.txt: the file, the text to replace, and the text that takes its place, with " | " between them
and \n for a line end.
"""
import pathlib, re, subprocess, sys
if sys.platform != "linux":
    sys.exit("This edits the sources, so run it only on the VM's copy.")
crate = sys.argv[1]
only = sys.argv[2:]

def build():
    run = subprocess.run(["bazel", "build", f"//{crate}:{crate}"], capture_output=True, text=True)
    return run.returncode, run.stdout + run.stderr

missed = 0
code, text = build()
print("without a bug:", "accepted" if code == 0 else "REFUSED", flush=True)
if code != 0:
    sys.exit(text[-3000:])
for number, line in enumerate(pathlib.Path(crate, "bugs.txt").read_text().splitlines(), 1):
    if not line.strip() or line.startswith("#") or (only and str(number) not in only):
        continue
    name, old, new = line.replace("\\n", "\n").split(" | ")
    path = pathlib.Path(crate, name)
    source = path.read_text()
    if source.count(old) != 1:
        print(f"{number}. the text is there {source.count(old)} times, not once: {old}"); missed += 1
        continue
    path.write_text(source.replace(old, new))
    try:
        code, text = build()
    finally:
        path.write_text(source)
    functions = sorted(set(re.findall(r"^error: `([^`]+)` has goals", text, re.M)))
    goals = sorted(set(re.findall(r"^ *goal ([^ ,]+)", text, re.M)))
    # An answer in proofs/ that no longer fits is a refusal too. Any other error means that the bug isn't even Rattle.
    answers = sorted(set(re.findall(rf"--> {crate}/proofs/(\S+)", text)))
    if code == 0:
        verdict = "ACCEPTED"
    elif goals or answers:
        verdict = "refused"
    else:
        verdict = "DOESN'T COMPILE"
        goals = [l for l in text.splitlines() if l.startswith("error")][:3]
    missed += verdict != "refused"
    print(f"{number}. {verdict}: {old.strip()!r} -> {new.strip()!r}\n     {', '.join(functions)}: {', '.join(goals + answers)}", flush=True)
print("missed:", missed)
sys.exit(missed != 0)

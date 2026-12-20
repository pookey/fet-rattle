#!/usr/bin/env python3
"""Build one of our binary crates with Rattle: tools/rattle_build.py CRATE_DIR OUTPUT [extra rattle options, e.g. -O3]

Reads path dependencies from Cargo.toml and compiles every crate, and Rattle's standard library, from source,
without proofs. Runs in an x86-64 Linux container, or directly when already on x86-64 Linux."""
import pathlib, platform, subprocess, sys, tomllib

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIB = "upstream/rattle/rattle/library"
STD = {"core": [], "os": ["core"], "access": ["core", "os"], "heap": ["core", "access", "os"], "global": ["core"],
       "alloc": ["core", "global"], "std": ["core", "access", "alloc", "global", "heap", "os"]}

def visit(folder, seen):
    """Add a crate's `name=root,deps` after those of its dependencies."""
    manifest = tomllib.loads((folder / "Cargo.toml").read_text())
    name = manifest["package"]["name"].replace("-", "_")
    if name in seen:
        return name
    deps = []
    for dep, spec in manifest.get("dependencies", {}).items():
        if not isinstance(spec, dict) or "path" not in spec:
            sys.exit(f"{folder}: dependency {dep} is not a path dependency; Rattle has no package registry")
        deps.append(visit((folder / spec["path"]).resolve(), seen))
    roots = [f for f in (folder / "src/main.rs", folder / "src/lib.rs") if f.exists()]
    if not roots:
        sys.exit(f"{folder}: no src/main.rs or src/lib.rs")
    seen[name] = f"{name}={roots[0].relative_to(ROOT)}," + ",".join(deps + ["core", "std"])
    return name

def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    seen = {}
    name = visit(pathlib.Path(sys.argv[1]).resolve(), seen)
    out = pathlib.Path(sys.argv[2]).resolve().relative_to(ROOT)
    (ROOT / out).parent.mkdir(parents=True, exist_ok=True)
    cmd = ["dist/rattle", "build", "--unproved", "--crate-name", name, "--output", str(out),
           "--library-crates", ",".join(STD), *sys.argv[3:]]
    cmd += [f"{c}={LIB}/{c}/src/lib.rt" + "".join("," + d for d in deps) for c, deps in STD.items()]
    cmd += seen.values()
    if (platform.system(), platform.machine()) != ("Linux", "x86_64"):
        cmd = ["docker", "run", "--rm", "--platform", "linux/amd64", "--network", "none", "-v", f"{ROOT}:/p", "-w", "/p",
               "alpine:latest", *cmd]
    sys.exit(subprocess.run(cmd, cwd=ROOT).returncode)

main()

#!/bin/bash
# Waits for the VM's compiler build, then copies the result to dist/ and sets the VM up for proofs. Run from anywhere.
set -uo pipefail
cd "$(dirname "$0")"; mkdir -p ../dist
while :; do
  # The remote side waits, and returns as soon as STATUS appears. A dropped connection is retried.
  out=$(./builder.sh ssh -o ServerAliveInterval=30 'timeout 3000 bash -c "until [ -f STATUS ]; do sleep 5; done"; cat STATUS 2>/dev/null' 2>/dev/null)
  [ -n "$out" ] && break
  state=$(./builder.sh status) || { echo "cannot query AWS; retrying"; sleep 60; continue; }
  case $state in *running*|*pending*) sleep 10;; *) echo "VM is not running: $state"; exit 1;; esac
done
echo "build status: $out"
./builder.sh ssh 'cat build.log' > ../dist/bootstrap.log
[ "$out" = ok ] || { tail -30 ../dist/bootstrap.log; ./builder.sh stop; exit 1; }
set -e
./builder.sh ssh 'cat rattle-src/rattle/build/rattle' > ../dist/rattle.part
want=$(./builder.sh ssh 'sha256sum rattle-src/rattle/build/rattle' | cut -d' ' -f1)
got=$(shasum -a 256 ../dist/rattle.part | cut -d' ' -f1)
[ "$want" = "$got" ] || { echo "checksum mismatch; VM left running until its own timer"; exit 1; }
mv ../dist/rattle.part ../dist/rattle; chmod +x ../dist/rattle; echo "$got  rattle" > ../dist/rattle.sha256
echo "saved dist/rattle $got"
./builder.sh ssh 'bash -s' < vm-setup.sh

#!/bin/bash
# Runs a command in your own copy of this project on the VM, where Rattle and Bazel are.
#   infra/vm.sh NAME 'bazel build //rattle/rng/...'
# NAME keeps agents' copies apart. Sends the local files first (the local copy always wins). Starts the VM if it is stopped.
set -euo pipefail
cd "$(dirname "$0")"; [ $# -ge 2 ] || { sed -n 2,5p "$0"; exit 1; }
name=$1; shift; [[ $name =~ ^[a-z0-9-]+$ ]] || { echo "bad name"; exit 1; }
state=$(./builder.sh status)
case $state in *running*) ;; *stopped*) ./builder.sh start >/dev/null;; *) echo "VM: $state"; exit 1;; esac
read -r _ _ ip _ <<< "$(./builder.sh status)"
ssh="ssh -i $HOME/.ssh/timetable-rattle-builder -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 -o ConnectionAttempts=6 -o ServerAliveInterval=30"
$ssh ubuntu@$ip "mkdir -p work/$name/upstream && ln -sfn ~/rattle-src work/$name/upstream/rattle"
rsync -a --delete -e "$ssh" --exclude /upstream --exclude /.toolchain --exclude /dist --exclude /.git --exclude /infra --exclude /oracle/work \
  --exclude target --exclude '/bazel-*' ../ ubuntu@$ip:work/$name/
exec $ssh ubuntu@$ip "cd work/$name && $*"

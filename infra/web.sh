#!/bin/bash
# Runs the web interface on the build VM and opens it on this machine at http://127.0.0.1:18080/
#   infra/web.sh            the last commit, with FET's examples to open
#   infra/web.sh FOLDER     the same, with the .fet files directly in FOLDER instead
# It builds what is committed (git HEAD), not the agents' unfinished changes. Ctrl+C stops the server and the tunnel.
# The files you save stay on the VM, in ~/web-files. The VM runs while this does, and stops by itself 30 minutes after.
set -euo pipefail
cd "$(dirname "$0")/.."
files=${1:-upstream/fet-7.14.0/examples}
[ -d "$files" ] || { echo "no folder $files"; exit 1; }
state=$(infra/builder.sh status)
case $state in *running*) ;; *stopped*) echo "Starting the VM..."; infra/builder.sh start >/dev/null;; *) echo "VM: $state"; exit 1;; esac
read -r _ _ ip _ <<< "$(infra/builder.sh status)"
ssh="ssh -i $HOME/.ssh/timetable-rattle-builder -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 -o ConnectionAttempts=6 -o ServerAliveInterval=30"
echo "Sending the last commit ($(git rev-parse --short HEAD)) and the files..."
$ssh ubuntu@$ip 'rm -rf work/web-demo && mkdir -p work/web-demo/upstream ~/web-files && ln -sfn ~/rattle-src work/web-demo/upstream/rattle'
git archive HEAD | $ssh ubuntu@$ip 'tar -x -C work/web-demo'
# The server lists only the files directly in its folder, so each file goes there flat, named after its folders.
python3 -I -c '
import os,sys,tarfile
root=sys.argv[1]
with tarfile.open(fileobj=sys.stdout.buffer,mode="w|") as t:
    for d,_,fs in os.walk(root):
        for f in sorted(fs):
            if f.endswith(".fet"):
                path=os.path.join(d,f); t.add(path,arcname=os.path.relpath(path,root).replace(os.sep,"_"))' "$files" | $ssh ubuntu@$ip 'tar -x -C ~/web-files'
echo "Building the server (a few minutes the first time)..."
$ssh ubuntu@$ip 'cd work/web-demo/rattle && flock -o -s ~/vm.lock bazel build //web_server:web_server 2>&1 | tail -1 && cp bazel-bin/web_server/web_server ~/web-server'
echo; echo "Open http://127.0.0.1:18080/ in your browser. Ctrl+C here stops it."; echo
exec $ssh -o ExitOnForwardFailure=yes -t -L 127.0.0.1:18080:127.0.0.1:8080 ubuntu@$ip 'cd work/web-demo && exec ~/web-server ~/web-files web 8080'

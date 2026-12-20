#!/bin/bash
# Runs on the VM once the compiler is built: Bazel, an idle shutdown, and a first proved program.
set -euo pipefail
sudo tee /usr/local/bin/idle-stop >/dev/null <<'S'
#!/bin/bash
# Powers off after 30 minutes with no SSH connection and no compiler or prover running, or 12 hours after boot.
f=/run/last-busy; [ -f $f ] || touch $f
if pgrep -x 'rattle|antt|rustc|cargo' >/dev/null || ss -Htn state established '( sport = :22 )' | grep -q .; then touch $f; fi
[ $(( $(date +%s) - $(stat -c %Y $f) )) -lt 1800 ] && [ "$(cut -d. -f1 /proc/uptime)" -lt 43200 ] || shutdown -h now
S
sudo chmod +x /usr/local/bin/idle-stop
echo '*/5 * * * * root /usr/local/bin/idle-stop' | sudo tee /etc/cron.d/idle-stop >/dev/null
systemctl is-active cron
sudo shutdown -c   # only now: the idle check has taken over from the build's timer
if ! command -v bazel >/dev/null; then
  curl -fsSL -o /tmp/bazelisk https://github.com/bazelbuild/bazelisk/releases/download/v1.27.0/bazelisk-linux-amd64
  file /tmp/bazelisk | grep -q ELF; sudo install /tmp/bazelisk /usr/local/bin/bazel
fi
mkdir -p ~/bazel-cache ~/work
echo "build --disk_cache=$HOME/bazel-cache" > ~/.bazelrc
cd ~/rattle-src/rattle
time bash -c 'echo hello | bazel run //tests/programs/cat'

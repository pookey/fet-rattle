#!/bin/bash
# Builds the Rattle compiler from a pinned commit. Powers the VM off when finished.
shutdown -h +600 "hard limit"
export DEBIAN_FRONTEND=noninteractive
apt-get update && apt-get install -y build-essential git curl pkg-config musl-tools python3 xz-utils unzip zip
cat > /home/ubuntu/build.sh <<'B'
#!/bin/bash
set -euo pipefail
cd ~
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
. ~/.cargo/env
git init -q rattle-src; cd rattle-src
git remote add origin https://github.com/anthropics/rattle
git fetch -q --depth 1 origin 3237c1496bb7566637d2bacf51c67d8c984d4e56
git checkout -q FETCH_HEAD
(cd antt && rustup target add x86_64-unknown-linux-musl)
cd rattle
date -u +"bootstrap start %FT%TZ"
time ./bootstrap.sh
date -u +"bootstrap end %FT%TZ"
B
chown ubuntu:ubuntu /home/ubuntu/build.sh; chmod +x /home/ubuntu/build.sh
if runuser -l ubuntu -c './build.sh > build.log 2>&1'; then echo ok > /home/ubuntu/STATUS; else echo failed > /home/ubuntu/STATUS; fi
shutdown -c; shutdown -h +45 "build finished"

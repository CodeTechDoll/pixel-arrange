#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
nohup python3 -m http.server 8000 --bind 127.0.0.1 --directory docs \
  >/tmp/pixel-arrange-http.log 2>&1 </dev/null &

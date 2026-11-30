#!/bin/sh
# Container entry point: a virtual display (Xvfb) for the headed Chromium, then
# the worker. Each step is logged so a stuck start shows where it stopped.
set -e
echo "[start] Xvfb on :99"
rm -f /tmp/.X99-lock
Xvfb :99 -screen 0 1920x1080x24 -nolisten tcp -ac >/tmp/xvfb.log 2>&1 &
export DISPLAY=:99
i=0
while [ ! -e /tmp/.X11-unix/X99 ] && [ $i -lt 50 ]; do i=$((i + 1)); sleep 0.1; done
if [ ! -e /tmp/.X11-unix/X99 ]; then echo "[start] Xvfb did not start:"; cat /tmp/xvfb.log; exit 1; fi
echo "[start] worker"
exec node node_modules/tsx/dist/cli.mjs worker/index.ts

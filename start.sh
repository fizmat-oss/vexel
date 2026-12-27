#!/usr/bin/env bash
# Starts Vexel on macOS and Linux (on Windows: start.cmd). Ctrl+C stops it.
cd "$(dirname "$0")" || exit 1
# Started at sign-in, the PATH misses Homebrew's Node.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
url="http://localhost:${PORT:-5173}/"
if curl -s -o /dev/null -m 3 "$url"; then
  echo "Vexel is already running: $url"
  if [ "$(uname)" = Darwin ]; then open "$url"; else xdg-open "$url" >/dev/null 2>&1; fi
  exit 0
fi
if ! command -v node >/dev/null; then
  echo "Node.js is missing. Install version 22 or newer from https://nodejs.org, then start Vexel again."
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "Installing for the first time..."
  npm install || exit 1
fi
node server/doctor.js
trap 'exit 0' INT TERM
echo "Starting Vexel. Your browser will open. Keep this window open while you use it."
open_page=--open
while true; do
  node server/main.js $open_page
  open_page=
  echo "Vexel stopped. Restarting in 3 seconds. Press Ctrl+C to stop it for good."
  sleep 3
done

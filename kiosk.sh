#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
browser="$(command -v chromium || command -v chromium-browser || command -v google-chrome)" || { echo "Install Chromium first"; exit 1; }
for attempt in {1..60}; do
  if curl -fsS http://127.0.0.1:4173/ >/dev/null; then
    exec "$browser" --kiosk --no-first-run --disable-session-crashed-bubble --user-data-dir="$HOME/chalkboard-profile" http://127.0.0.1:4173/
  fi
  sleep 1
done
exit 1

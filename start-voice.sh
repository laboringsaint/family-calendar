#!/bin/bash
# Runs inside the signed-in user's graphical session. Accept no browser arguments.
set -eu
command -v xdotool >/dev/null
command -v wmctrl >/dev/null

main_window() {
  # The Surface reports "chatgpt (/home/.../.config/Codex).Chatgpt".
  # Prefer the first mapped ChatGPT window, not the later voice controls.
  local windows
  windows=$(wmctrl -lx) || return 1
  printf '%s\n' "$windows" | awk '
    $1 ~ /^0x[0-9a-fA-F]+$/ && tolower($3) ~ /^chatgpt(\.chatgpt)?$/ &&
      tolower($0) ~ /\.chatgpt[[:space:]]/ { print $1; exit }'
}

window=$(main_window)
if [[ -z "$window" ]]; then
  systemd-run --user --collect --property=Type=exec -- chatgpt
  for ((i=0; i<40; i++)); do
    sleep 0.25
    window=$(main_window)
    [[ -z "$window" ]] || break
  done
  [[ -n "$window" ]] || exit 1
  sleep 1.5
fi

wmctrl -ia "$window"
sleep 0.5
# Never send the shortcut if another app has focus.
active=$(xdotool getactivewindow)
[[ "$active" == "$((window))" ]] || exit 1
xdotool key --clearmodifiers ctrl+alt+shift+v
sleep 1.5
xdotool windowminimize "$window"

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
url=http://127.0.0.1:4173/
config=$HOME/.config/family-calendar
units=$HOME/.config/systemd/user
desktop=$HOME/.config/autostart/family-board.desktop
userctl() { systemctl --user "$@"; }
fail() { echo "$*" >&2; exit 1; }

case ${1:-} in
  login)
    # Keep desktop startup independent of the tunnel, internet and microphone.
    if command -v chatgpt >/dev/null && ! wmctrl -lx | grep -i '\.chatgpt[[:space:]]' >/dev/null; then
      if systemd-run --user --collect --property=Type=exec -- "$(command -v chatgpt)"; then
        # Minimize only the newly launched main window. Never send a voice shortcut.
        for attempt in {1..20}; do
          window=$(wmctrl -lx 2>/dev/null | awk 'tolower($3) ~ /^chatgpt(\.chatgpt)?$/ { print $1; exit }') || break
          if [[ -n $window ]]; then
            xdotool windowminimize "$window" || true
            break
          fi
          sleep 0.5
        done
      fi
    fi
    browser=$(command -v chromium || command -v chromium-browser || command -v google-chrome) || fail "Install Chromium"
    for attempt in {1..90}; do
      if curl -fs --max-time 2 "$url" >/dev/null; then
        exec "$browser" --start-maximized "$url"
      fi
      sleep 1
    done
    fail "Calendar unavailable. Run bash startup.sh status"
    ;;
  status)
    loginctl show-user "$(id -un)" -p Linger
    for unit in family-board.service family-import.timer family-tunnel.service chuchote.service ollama.service; do
      echo "User $unit"
      userctl is-enabled "$unit" || true
      userctl is-active "$unit" || true
    done
    for unit in ollama.service chuchote.service; do
      echo "System $unit"
      systemctl is-enabled "$unit" || true
      systemctl is-active "$unit" || true
    done
    for endpoint in "$url" http://127.0.0.1:8080/readyz http://127.0.0.1:11434/api/tags; do
      curl -fsS --max-time 4 -o /dev/null -w "$endpoint HTTP %{http_code}\n" "$endpoint" || true
    done
    exit 0
    ;;
  install) ;;
  *) fail "Usage: bash startup.sh install|status|login" ;;
esac

[[ $(uname) == Linux && $EUID != 0 ]] || fail "Run as the Ubuntu desktop user without sudo"
[[ -f dist/index.html ]] || fail "Run npm run build first"
node=$(command -v node) || fail "Load Node 24 first"
"$node" -e 'require("node:sqlite")'
db=${DB_PATH:-$PWD/board.sqlite}
[[ -f $db ]] || fail "Existing board missing. Set DB_PATH to your board.sqlite"
[[ -z ${PORT:-} || $PORT == 4173 ]] || fail "This launcher requires port 4173"
for path in "$PWD" "$HOME" "$node" "$db"; do
  [[ $path =~ ^/[a-zA-Z0-9_./-]+$ ]] || fail "Use absolute paths without spaces or special characters"
done
userctl show-environment >/dev/null
mkdir -p "$units" "$(dirname "$desktop")" "$config"

# Preserve existing user units, including local DB_PATH settings and overrides.
write_unit() {
  if [[ -e $units/$1 ]] || userctl cat "$1" >/dev/null 2>&1; then
    echo "Keeping existing $1"
    return
  fi
  cat > "$units/$1"
}

targets=(family-board.service)
write_unit family-board.service <<UNIT
[Service]
WorkingDirectory=$PWD
Environment=DB_PATH=$db
ExecStart=$node server.mjs
Restart=always
RestartSec=5
[Install]
WantedBy=default.target
UNIT

if [[ -f $config/calendars.json ]]; then
  write_unit family-import.service <<UNIT
[Service]
Type=oneshot
WorkingDirectory=$PWD
Environment=DB_PATH=$db
ExecStart=$node sync.mjs
UNIT
  write_unit family-import.timer <<UNIT
[Timer]
OnStartupSec=2min
OnUnitInactiveSec=1h
[Install]
WantedBy=timers.target
UNIT
  targets+=(family-import.timer)
fi

if tunnel=$(command -v tunnel-client) && [[ -d $HOME/chuchote ]]; then
  [[ $tunnel =~ ^/[a-zA-Z0-9_./-]+$ ]] || fail "Unexpected tunnel-client path"
  keyfile=$config/tunnel.env
  if [[ ! -s $keyfile ]]; then
    set +x
    key=${CONTROL_PLANE_API_KEY:-}
    if [[ -z $key ]]; then
      read -rsp 'Tunnel control-plane API key (Enter to skip tunnel): ' key
      echo
    fi
    if [[ -n $key ]]; then
      [[ $key =~ ^[a-zA-Z0-9._~+/=-]+$ ]] || fail "Unsupported characters in key"
      (umask 077; printf 'CONTROL_PLANE_API_KEY=%s\n' "$key" > "$keyfile")
    fi
    unset key
  fi
  if [[ -s $keyfile ]]; then
    chmod 600 "$keyfile"
    write_unit family-tunnel.service <<UNIT
[Service]
WorkingDirectory=%h/chuchote
EnvironmentFile=$keyfile
ExecStart=$tunnel run --profile chuchote --control-plane.poll-channel=main
Restart=always
RestartSec=15
[Install]
WantedBy=default.target
UNIT
    targets+=(family-tunnel.service)
  else
    echo "Tunnel skipped. Rerun install with a key to enable it."
  fi
else
  echo "Tunnel skipped. Check tunnel-client and ~/chuchote."
fi

userctl daemon-reload
userctl enable "${targets[@]}"
for unit in ollama.service chuchote.service; do
  if userctl cat "$unit" >/dev/null 2>&1; then
    userctl enable "$unit"
  elif systemctl cat "$unit" >/dev/null 2>&1; then
    sudo systemctl enable "$unit"
  else
    echo "No $unit found. Check any separate manual launcher."
  fi
done
sudo loginctl enable-linger "$(id -un)"

if [[ -f $desktop ]] && ! grep -Fxq "Exec=/bin/bash $PWD/startup.sh login" "$desktop"; then
  cp -n "$desktop" "$desktop.before-startup"
fi
cat > "$desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=Family Chalkboard
Exec=/bin/bash $PWD/startup.sh login
ENTRY
echo "Enabled for next boot: ${targets[*]}. Desktop apps launch at GNOME login."

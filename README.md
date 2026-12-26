# Family Chalkboard

Use Node 24, npm, Chromium and curl. From this directory run `npm ci`, then `npm run dev`. Open http://127.0.0.1:4173 on the same machine. The dev command builds once and serves the compiled application. Rebuild with `npm run build` after changes. Use `npm start` for subsequent launches. All fonts and assets are local. Installation needs internet access, daily use works offline.

## Writing

In Day mode, tap anywhere on a date twice to open its writing surface. The first tap highlights the tile with “Tap to edit”. Tap it again at your own pace, or tap a different date to change the selection. Draw there, then tap **Done** to return to the calendar. Each stroke saves automatically. Single taps and drags in Day view leave the grid unchanged. Tap **Day** to draw across the entire month, then **Month** to return to individual dates. Tap any ruled sidebar line twice to edit it independently, then tap **Done**. The eraser acts on the current layer. Undo and redo follow drawing order across the session, including other months. The down arrow folds the toolbar. The lower-right button toggles fullscreen.

Use one browser window. The Node server listens on loopback only. Each completed stroke updates a local recovery queue until SQLite confirms the write. Keep the browser profile if a save warning is visible. To back up, close the browser after saves finish, stop the server, then copy board.sqlite and any matching -wal and -shm files together. The default database lives in this directory. Set DB_PATH to choose another location.

Upcoming Dates shows 20 handwritten entries at once, with ten lines in each
column. Double-tap any line to write in the enlarged editor and tap **Done**
to return to the board. Entries stay visible across months.

## Themes and stickers

Use **Theme** beside the month name to change the whole board. The browser remembers the selection across all months.

Open **Stickers** at the bottom left and choose a category. Drag a sticker directly onto the board, or tap it once and then tap its destination. The tray hides while dragging. The calendar controls and footer stay clear. In Day mode, drag a placed sticker to move it or drop it on **Drop to remove**. In Month drawing mode, ink can pass over stickers without moving them.

The board saves sticker positions separately for each displayed month in SQLite. A sticker on a sidebar line or adjacent-month date belongs to the displayed month. Changing themes leaves all placements intact. The animations respect the browser's reduced-motion setting.

## Chuchote

Tap the speech bubble beside Voice for text chat. See [Chuchote setup](ASSISTANT.md)
for household profiles, context, presence-aware display behavior, settings and diagnostics.
The calendar also works when the local Chuchote service is offline.

## ChatGPT shortcut

Tap **Voice** beside Fullscreen. On Ubuntu, install `wmctrl` and `xdotool` and set ChatGPT Desktop’s Start Voice Chat shortcut to **Ctrl + Alt + Shift + V**. Sign in and allow microphone access. The launcher uses the desktop user’s systemd session and requires XWayland access to the ChatGPT window.

The button opens ChatGPT if needed, focuses the first ChatGPT window listed by wmctrl, verifies focus, sends the shortcut and minimizes only that window. Leave the native floating controls open and use them to end the conversation. The board cannot detect whether Voice actually started. If other ChatGPT windows interfere, close the extra windows and retry. The browser fallback requires manual Voice activation. Anyone with access to the display may see your signed-in account and conversations.

## Surface startup after reboot

Use the normal Ubuntu desktop account in the existing checkout. Load Node 24
and build once. If you use a custom database, export its absolute DB_PATH
first. Check that any existing board and import units use the same database.
The launcher assumes port 4173 and installation paths without spaces.

```bash
bash startup.sh install
```

Run this without sudo. The script uses sudo for lingering and existing system
services. Lingering lets your user services run before desktop login and after
logout. Setup enables units for the next boot, leaving current processes alone.
Keep existing units up to date if you move Node or the checkout.

- The board runs locally. A configured calendars.json enables hourly imports.
- Existing ollama.service and chuchote.service units are enabled if found.
  A missing Chuchote service means any separate voice daemon needs its own
  setup. The tunnel launches its own Python MCP process through the existing
  chuchote profile. Disable any other auto-launcher for that same tunnel.
- The installer uses CONTROL_PLANE_API_KEY or prompts privately once. It saves
  the key in plaintext in ~/.config/family-calendar/tunnel.env (mode 600).
  Press Enter to skip. An existing file is reused. Keep it out of the repo.
- At GNOME login the launcher starts ChatGPT if needed, tries to minimize it,
  and opens the board in maximized Chromium with the normal profile. Voice
  stays off until requested. A previous family-board.desktop launcher is
  backed up once with the suffix .before-startup. Use the kiosk instructions
  below only if you want to replace the desktop launcher.

For unattended desktop startup, enable Automatic Login in Ubuntu Users settings
only if anyone with physical access may use the signed-in account. Disk unlock,
the login keyring or an expired app session may still require interaction.

After reboot run `bash startup.sh status`. Check the active service scope
(user or system), the board and Ollama HTTP results, and tunnel readiness.
Verify a calendar query through ChatGPT separately. For logs use
`journalctl --user -b -u family-board -u family-tunnel -u family-import`.

## Ubuntu kiosk

After building, stop any manually launched server. Run the following from the project directory in the Ubuntu desktop account, using an installation path without spaces. This creates a user service and a desktop login launcher.

```bash
mkdir -p ~/.config/systemd/user ~/.config/autostart
cat > ~/.config/systemd/user/family-board.service <<UNIT
[Unit]
Description=Family chalkboard
[Service]
WorkingDirectory=$PWD
ExecStart=$(command -v node) server.mjs
Restart=on-failure
RestartSec=3
[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now family-board.service
cat > ~/.config/autostart/family-board.desktop <<DESKTOP
[Desktop Entry]
Type=Application
Name=Family Chalkboard
Exec=$PWD/kiosk.sh
Terminal=false
DESKTOP
./kiosk.sh
```

Alt+F4 exits Chromium. For unattended startup configure desktop automatic login on a dedicated account and disable automatic suspend and screen blanking in Ubuntu Settings. Select landscape 1920×1080 or 3840×2160 at 100% scaling and map the infrared frame to that display. Verify touch alignment at all four corners.

## Tests

Run `npm run build && npm test` with Google Chrome installed. The tests use port 4198 and temporary SQLite files. They exercise both screen sizes, two touch contacts, date zoom, sidebar and overlay drawing, navigation, undo/redo and server restarts. Physical touch latency and sustained performance require testing on the actual hardware.

## Touch troubleshooting

Open http://127.0.0.1:4173/?input in Chromium and tap an Upcoming Dates line twice, then drag a finger in the enlarged editor. This writes to the actual board, so use Undo afterward. The bottom strip counts input events locally. If touchstart and touchmove increase but no ink appears, check that a chalk color is selected and report the counters. If only mouse events appear or nothing changes, test finger scrolling in another Chromium page and check Ubuntu's display mapping. Open the normal URL to hide the counters. In Day mode first double-tap a date and draw in the enlarged editor.

## Calendar integration

See the [SQLite and local API reference](CALENDAR.md) and [Google Calendar and iCloud import setup](IMPORT.md). Saved calendar events appear on the grid. Double-tap a date for the complete list beside its writing area. Offline chalkboard operation requires no accounts.

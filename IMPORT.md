# Google Calendar and iCloud imports

Run these commands in the project directory on the Ubuntu machine, as the
user running the board. Node 24 and `npm ci` are required. The importer uses
the same `DB_PATH` as the server, defaulting to `board.sqlite` in this directory.
If your service sets a custom path, export the same absolute path before importing.

No login is required to start the board. The importer contacts only selected
providers. Automatic and manual imports never publish events or handwriting. Imported events are
visible in the date tiles and available through SQLite and the local event API.
Double-tap a date to read the complete list beside its writing area. The
board refreshes after manual sync, on month changes, and every five minutes.
Timed events use the household timezone from assistant.json (default America/New_York).
All-day events keep their original calendar dates.

```bash
cd ~/family-calendar
npm ci
cfg="$HOME/.config/family-calendar"
mkdir -p "$cfg"
chmod 700 "$cfg"
umask 077
```

Keep these files private. They are stored as plaintext outside the project.
Use one account per provider and select any number of its calendars.
You can set up either provider independently.

## Google

1. In [Google Cloud](https://console.cloud.google.com/), enable the Google
   Calendar API, configure the OAuth consent screen and add your account as
   a test user if needed. Create a **Desktop app** OAuth client and download its JSON.
2. Place the download at `~/.config/family-calendar/google-client.json`.
3. Run the commands below. Open the printed sign-in URL in a browser on
   the same machine, then approve access to calendar lists and events.
   The loopback callback stores a refresh token in `google-refresh-token`.

```bash
chmod 600 "$cfg/google-client.json"
npm run google-login
npm run sync -- list google
```

The [desktop OAuth flow](https://developers.google.com/identity/protocols/oauth2/native-app)
uses PKCE and requests only [calendar.calendarlist.readonly and calendar.events.readonly](https://developers.google.com/workspace/calendar/api/auth).
If Google expires or revokes the token, run the login command again.

## Apple iCloud

With two-factor authentication enabled, generate an [Apple app-specific password](https://support.apple.com/en-us/102654).
Use a local editor to save the following JSON in `~/.config/family-calendar/apple.json`.
Use your Apple Account address and the generated password. Keep your regular
Apple password out of this file. Apple app-specific passwords are not scoped
to reads. The importer restricts its CalDAV requests to read methods. The separate Make event feature below can create a new event with explicit confirmation.

```json
{"username":"you@example.com","password":"xxxx-xxxx-xxxx-xxxx"}
```

```bash
chmod 600 "$cfg/apple.json"
npm run sync -- list apple
```

## Select and import

Copy only the desired objects from the two listing commands into a single JSON
array in `~/.config/family-calendar/calendars.json`. Use the exact IDs from
your output. Check the Apple zone for floating times and all-day events.
Google's calendar zone is used when supplied. Set `owner_id` to assign or
reassign an imported calendar; omit it to preserve the existing owner.

```json
[
  {"provider":"google","id":"you@example.com","name":"Personal","zone":"America/New_York"},
  {"provider":"apple","id":"/123/calendars/example/","name":"Family","zone":"America/New_York"}
]
```

```bash
chmod 600 "$cfg/calendars.json"
npm run sync
curl -s http://127.0.0.1:4173/api/calendar/calendars
```

Repeat `npm run sync` to refresh. The importer is a one-shot command. To
run hourly on Ubuntu after the first successful import, use this optional
user timer from the project directory.

The local board UI can also trigger a one-shot refresh with
`POST /api/calendar/sync` and the `X-Board-Action: sync` header. The server
uses the local selections and credentials; the browser never receives them.
The same-origin endpoint returns per-calendar results, uses HTTP 502 for
partial failures, and HTTP 409 if a refresh is already running.

```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/family-import.service <<UNIT
[Service]
Type=oneshot
WorkingDirectory=$PWD
Environment="DB_PATH=${DB_PATH:-$PWD/board.sqlite}"
ExecStart=$(command -v node) sync.mjs
UNIT
cat > ~/.config/systemd/user/family-import.timer <<UNIT
[Timer]
OnStartupSec=2min
OnUnitInactiveSec=1h
[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now family-import.timer
```

Review results with `journalctl --user -u family-import.service`. Stop automatic
imports with `systemctl --user disable --now family-import.timer`.

## Database behavior

- Each successful full refresh updates one dedicated calendar atomically.
  `calendar_imports` links calendar_id to provider and remote_id with synced_at
  in UTC. Event source is google or apple. External IDs are JSON arrays
  [remote calendar ID, Google event ID or iCloud UID]. Existing event IDs are
  retained on refresh. Remote deletions remove only the corresponding imported
  copies. Local calendars and ink are untouched. Removing a calendar from the
  selection stops updates and leaves its last copy in SQLite.
- A failed fetch or unsupported item fails that calendar, preserving the prior
  snapshot. Other calendars can still refresh. The command exits nonzero for
  failures. Full refreshes can be slow for large calendars.
- Series retain one RRULE and cancellation or override records. EXDATE is
  supported. RDATE, multiple rules, range overrides and mixed all-day/timed
  exceptions are unsupported. Zero-duration reminders occupy one minute
  (one day for all-day reminders). No recurrence expansion runs during import.
- Use `node --test import.test.mjs` for mocked provider tests without credentials.


## Make an Apple event from handwriting

Sync the target calendar once before use. The board uses the existing server
account and offers selected, imported Apple calendars owned by kyla or shared
(owner_id omitted, null, family or household). Confirm the account has write
access. Anyone at the board can create events in these destinations.

For an existing Apple event, double-tap the date, tap **Make event** and
draw a box around the note. Choose the existing event and tap **Link note**.
The picker lists unlinked, nonrecurring events starting on that date in
configured Apple calendars eligible for handwriting. This local link hides
the typed entry on the tile without creating or editing an Apple event.
Deleting the event removes the selected strokes after sync.

Double-tap a date and write as many notes as you like. Tap **Make event**,
drag a box around one complete note, then tap **Review note**. Draw a new
box to adjust the selection before reviewing. Already linked strokes appear
dimmed and cannot be selected again. The board
previews the handwriting and tries to transcribe it with the smallest installed
local Ollama model reporting vision capability on 127.0.0.1:11434. No model is
downloaded. Only the selected ink is rasterized temporarily for recognition.
Use **Tap to type instead** to skip waiting, or correct the draft on the touch
keyboard. The tile determines the date. Review the Apple destination, title,
all-day setting or same-day start and end in the destination's time zone.
The X discards the draft. **Done** still saves only handwriting.

**Save to Apple** records the event in SQLite before attempting CalDAV creation.
Only title and schedule plus standard calendar metadata go to Apple. By default,
deleting the event removes just its linked strokes after Apple sync confirms
the deletion. Uncheck **Remove this note when the event is deleted** to keep
the note when the event is deleted. The board still hides the typed label
on the original date while that tile has handwriting. Older events without
explicit stroke links leave all ink intact.
The event_ink table retains removed stroke IDs with a null event_id to guard
against delayed board saves. Changing or erasing ink never updates or
deletes a calendar event. Edit confirmed events in Apple Calendar and sync
them back. Multiple appointments require separate confirmations.

If Apple does not confirm, tap **Retry Apple** or reopen Make event on that
date to retry later, including after reboot. There is no automatic resend.
Identical selections, link settings, titles, times and dates in the same destination reuse a stable
UID. A conditional PUT prevents overwriting an existing Apple resource.
The handwritten_events table records the tile date, stroke revision digest
and delivery state (pending, sent, synced). Imported snapshots preserve these
events until the provider returns their UID, then normal reconciliation applies.

## Edit an imported Apple event

In a selected day's agenda, tap an eligible event to edit its title or schedule.
Only one-off events imported from the selected Apple Family calendar are
editable; recurring events remain read-only. Edits are saved to SQLite first,
then sent to the existing Apple resource using its ETag with `If-Match`. This
preserves the resource UID and other iCalendar properties, and refuses to
overwrite an event that changed remotely.

If Apple is unavailable, the board keeps the edit pending and offers **Retry
Apple**. A later sync acknowledges an edit Apple accepted, preserves pending
local changes, or marks a divergent remote version as a conflict. Choose **Use
Apple version** to discard the local edit, or **Keep my edit** to apply it on
top of the displayed Apple version. No edits are sent automatically on sync.

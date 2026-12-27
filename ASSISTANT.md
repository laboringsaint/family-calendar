# Chuchote on the chalkboard

Run the calendar as the signed-in desktop user. Node 24, Chromium and the
existing ical.js dependency are sufficient for simulated sleep and the HTTP
integration. Chuchote's **HTTP service** must run separately. The existing
stdio MCP tunnel alone does not provide this API. Voice still uses ChatGPT.

After updating the Surface checkout, run `npm run build`, then
`systemctl --user restart family-board.service` and reload the board.
Open [diagnostics](http://127.0.0.1:4173/?assistant) to see the stream, last
health snapshot, recognized people, presence, last message and display state.
Remove the query string to hide diagnostics. A missing service leaves the
calendar available and disables automatic sleep until presence is known.

## Local settings

Create `~/.config/family-calendar/assistant.json` alongside the import settings
(or set ASSISTANT_CONFIG to an absolute file path). Restart the calendar server
and reload after edits. Missing fields use defaults. Invalid configuration
disables the integration and logs a warning. Settings are readable locally,
so keep credentials out of this file.

Example with an optional birthday, chalk color and additional calendar link
(replace 7 with an actual calendar ID or omit calendar_ids):

```json
{
  "address": "http://127.0.0.1:8765",
  "timezone": "America/New_York",
  "standby": false,
  "people": {
    "kyla": {
      "display_name": "Kyla",
      "birthday": "06-15",
      "chalk_color": "#f2abc7",
      "calendar_ids": [7],
      "greetings": true
    }
  }
}
```

| Setting | Default | Meaning |
| --- | --- | --- |
| enabled | true | Enable the integration including context |
| address | http://127.0.0.1:8765 | HTTP loopback origin only |
| timezone | America/New_York | IANA zone for the context date window |
| chat | true | Show the speech icon beside Voice and enable chat |
| soundVolume | 45 | Ubuntu notification playback volume, 0 (mute) to 100 |
| ambient | true | Allow temporary messages |
| reminders | true | Allow proactive reminders when ambient is on |
| position | bottom | bottom, center or top |
| durationMs | 6000 | Visible duration without an upstream duration |
| minMs, maxMs | 1000, 30000 | Clamp visible duration |
| fadeInMs, fadeOutMs | 300, 1500 | Animation times |
| greetingAgeMs | 30000 | Drop older greetings. Other messages expire after five minutes |
| queueLimit | 5 | Maximum waiting messages, 1–30. Reminders go first |
| display | true | Enable presence management and browser screen wake lock |
| timeoutMs | 120000 | Absence period after the last contact |
| standby | false | Keep the board visible when nobody is present. Set true to enable the blackout and try GNOME display power management |
| wakeMs | 1500 | Allow the display to settle after a confirmed power-on |

Use milliseconds up to one day. Keep the Surface clock synchronized.
The board remembers the last 512 message IDs in memory and defers messages
during drawing. Personal information can appear on a shared screen.
Chat is in memory only. Closing preserves the current conversation. New or
a change of identity clears the thread. Guest omits person_id. Tap Listen to dictate a
message to Kiesha. Tap the keyboard icon to type or correct a transcript
before sending. Hiding the keyboard preserves the draft.

## Bubble sounds

Each visible greeting, reminder or announcement plays the desktop’s existing
Freedesktop message sound once. Chat replies stay silent. The board uses
`paplay` in the signed-in user’s audio session, so no browser gesture is required.
If missing on Ubuntu, install with `sudo apt install pulseaudio-utils sound-theme-freedesktop`.
Test as the board user with
`paplay --volume=29491 /usr/share/sounds/freedesktop/stereo/message.oga`.
Playback failures leave the visual message intact.

## HTTP contract

The calendar listens on loopback (default port 4173). The browser uses
same-origin routes under `/api/v1/`. The calendar proxies only GET health,
GET presence, GET events (SSE), and POST chat to the same paths on Chuchote.
Chat expects JSON with conversation_id, message and optional person_id, and
returns conversation_id, message_id and text. Browser POSTs require the same
Origin and `X-Board-Action: assistant`. Settings and display control stay local.

The stream accepts presence.changed, person.arrived and person.departed with
a full presence snapshot (present, people with person_id, unknown_count)
or a change notification that triggers a snapshot fetch. Chuchote must only
put confidently identified people in people. The client reconnects with backoff
and restores presence from GET presence. Send message.created with unique id,
type (greeting, reminder or announcement), text, ISO created_at with offset,
optional person_ids and duration_ms. Only Chuchote creates message content.

```sh
curl 'http://127.0.0.1:4173/api/v1/assistant/context?person_id=kyla&days=30'
```

This GET reads a consistent, read-only SQLite snapshot in a worker. It returns
timezone, generated_at, a revision hash of the returned profiles and events,
people and events. Omit person_id for everyone. The range starts at household
midnight today and spans 1–366 calendar days (default 30). Timed events include
the event zone and numeric offsets. All-day events use dates with exclusive
ends. Recurrence expands in local time using ical.js, with cancellations and
moved or edited instances keyed by original start. The existing storage
limitations for ambiguous or nonexistent DST wall times still apply.
Context work is limited to two concurrent requests and eight seconds per
request. The existing /api/calendar range API still returns unexpanded series.

Profiles default to isaac, kyla, kaylyn, kami and amelia. The people object
can override these and add IDs. Use MM-DD or YYYY-MM-DD birthdays. Configured
birthdays generate annual all-day context entries only. No handwriting is read.
Events from all sources, including provider imports, use calendar owner_id
and explicit profile calendar_ids. Unassigned calendars with null, household
or family owners are shared. Unrecognized owners remain household-wide only
unless mapped. Event category is null when absent. The API does not infer
holidays or classify titles. A profile with greetings false suppresses
greetings addressed to it.

## Wayland and hardware checks

The backend uses busctl on the desktop user's bus to read, set and verify
[GNOME Mutter PowerSaveMode](https://raw.githubusercontent.com/GNOME/mutter/main/data/dbus-interfaces/org.gnome.Mutter.DisplayConfig.xml).
Mode 1 requests standby across the session's displays and 0 requests wake.
Unsupported (-1) is left alone. A confirmed compositor state cannot guarantee
that the TV cut power. Standby is disabled by default: the board stays visible
and does not request display sleep. Set standby true to enable the browser
blackout and GNOME power-management requests. Blackout covers only the browser
viewport; use Fullscreen to cover GNOME and browser chrome. No OS suspend or TV
power-off command is sent. Configure Ubuntu's own idle lock and automatic
suspend appropriately for a continuously running device. Keep one calendar tab
visible.

1. On the Surface check diagnostics for connected SSE, current health and
   people. Check a personal and shared event via curl.
2. With standby false, leave camera view and verify the board remains visible.
   If testing standby true, temporarily set timeoutMs to 10000 and check the TV
   power indicator and diagnostics, then approach again and verify the complete
   greeting is visible. Test touch wake and a long multi-finger stroke.
3. Check guest and multiple identities in chat, Voice, and reconnect after
   restarting Chuchote. Restore the usual timeout.

## Development

```sh
NODE_ENV=development CHUCHOTE_SIMULATOR=1 npm run dev
```

Open http://127.0.0.1:4173/?simulate for arrival, departure, family, guest,
greeting, reminder and offline buttons. The simulator replaces SSE and skips
hardware power commands. Tap the black screen to wake it. Chat still uses the
configured service. Use a temporary DB_PATH for drawing experiments.
Run `npm run build && npm test` to exercise the real proxy with an isolated
HTTP/SSE fixture, temporary databases, Chrome and the existing board tests.

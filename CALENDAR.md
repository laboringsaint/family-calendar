# Shared calendar database

Run the family-calendar server first. It initializes [calendar.sql](calendar.sql)
on the same connection as the ink store. No default calendars or events are inserted.
Use the same absolute `DB_PATH` for both processes. The server default is
`board.sqlite` relative to its working directory. For a Python reader, open
the resolved file URI with `?mode=ro` and `uri=True`. Read the live database
with its SQLite WAL files available. Keep transactions short and bind query
parameters. The server and the optional [read-only provider importer](IMPORT.md) write to SQLite. Chuchote reads only.

## Local HTTP API

All routes below start with `http://127.0.0.1:4173/api/calendar` by default.
Send JSON objects with `Content-Type: application/json` (64 KiB maximum).
IDs are SQLite integers assigned on insert.

| Method and path | Result |
| --- | --- |
| POST /calendars | Create a calendar with required name and time_zone and optional opaque owner_id. |
| GET /calendars | List calendars in ID order. |
| POST /events | Create one event or recurring series. |
| GET /events?from=2026-03-01&to=2026-04-01&calendar_id=1 | Return overlapping events and candidate series. Both dates are required. Omit calendar_id for all calendars. |
| GET /events/1 | Return one event, including Apple edit state when applicable. |
| PATCH /events/1 | Change only the fields supplied. Returns the updated event. |

For example, create a calendar and use its returned ID in the next request.

```json
{"name":"Family","owner_id":"household","time_zone":"America/New_York"}
```

```json
{"calendar_id":1,"title":"Piano","starts_at":"2026-03-07T09:00:00","ends_at":"2026-03-07T10:00:00","rrule":"FREQ=WEEKLY;COUNT=6"}
```

```json
{"calendar_id":1,"title":"School break","all_day":true,"starts_at":"2026-04-06","ends_at":"2026-04-11"}
```

POST returns 201. GET and PATCH return 200. Client errors include an
`error` message. Duplicate external identities and changes that would
invalidate exception keys return 409. A missing PATCH target returns 404.

## Storage and range semantics

- Join `events.calendar_id = calendars.id` for ownership. An event requires
  calendar_id, title, starts_at and ends_at. Its time_zone defaults to a copy
  of the calendar's IANA zone on creation. Moving an event preserves this zone
  unless explicitly changed. Description, external_id and rrule default to NULL.
  Source defaults to `local`. A non-null (source, external_id) pair is unique
  across calendars.
- All intervals are half-open. For all_day true (SQLite 1), both values are
  YYYY-MM-DD. The school break above includes April 6 through 10. Timed
  events (default, SQLite 0) use YYYY-MM-DDTHH:mm:ss local wall times without
  offsets. Local end must follow local start. Times are civil values, so the
  API cannot distinguish repeated hours or validate a zone's DST gaps.
- Range dates refer to midnight in **each event's own zone**. For ordinary
  events the equivalent SQLite predicate is
  `starts_at < :to AND ends_at > (:from || 'T00:00:00')`, binding date-only
  strings. The mixed lengths intentionally exclude all-day events ending on
  the first day and timed events ending exactly at midnight.
- A series is one events row. Its first interval defines the local start
  and wall-clock duration. The supported RFC 5545 RRULE subset is uppercase
  `FREQ=DAILY|WEEKLY|MONTHLY|YEARLY` (choose one), followed by optional
  semicolon-separated INTERVAL and COUNT positive integers, each at most
  once. No RRULE prefix. INTERVAL defaults to 1. COUNT includes the first
  occurrence and omission means unbounded. Expand in local calendar time
  before applying the IANA zone so 09:00 remains 09:00 across DST.
- The range API returns **candidate series**, including those that started
  before the exclusive upper bound and those with an override moved into
  range. It can include expired series or series without a match. Chuchote
  will expand, apply exceptions and filter actual occurrences. No expansion or
  natural-language processing runs in the API. The separate importer preserves provider RRULE fields such as BYDAY and UNTIL beyond the local API subset.
- Each returned event has an exceptions array. In SQLite,
  `recurrence_exceptions(event_id, original_start)` identifies the original
  occurrence using the series' local format and zone, even when moved.
  A cancelled value of 1 suppresses it. Otherwise non-null title, description
  and paired starts_at/ends_at override the occurrence. Other values inherit
  from the series. Include moved-in occurrences and suppress moved-out ones.
  The API reads exceptions but does not author them. With exceptions present,
  the series start, zone and rule cannot be changed through PATCH.

Run `node --test calendar.test.mjs` for the isolated API tests on port 4199.

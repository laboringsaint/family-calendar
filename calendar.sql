PRAGMA foreign_keys = ON;
BEGIN;
CREATE TABLE IF NOT EXISTS calendars (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  owner_id TEXT CHECK (length(trim(owner_id)) > 0),
  time_zone TEXT NOT NULL CHECK (length(trim(time_zone)) > 0)
) STRICT;

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES calendars(id),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT,
  source TEXT NOT NULL DEFAULT 'local' CHECK (length(trim(source)) > 0),
  external_id TEXT CHECK (length(trim(external_id)) > 0),
  time_zone TEXT NOT NULL CHECK (length(trim(time_zone)) > 0),
  all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0,1)),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL CHECK (ends_at > starts_at),
  rrule TEXT CHECK (rrule GLOB 'FREQ=?*'),
  CHECK (CASE all_day WHEN 1 THEN
    date(starts_at,'+0 days') IS starts_at AND date(ends_at,'+0 days') IS ends_at
  ELSE
    strftime('%Y-%m-%dT%H:%M:%S',starts_at,'+0 seconds') IS starts_at AND
    strftime('%Y-%m-%dT%H:%M:%S',ends_at,'+0 seconds') IS ends_at
  END)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS events_external ON events(source, external_id)
  WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS events_calendar_range ON events(calendar_id, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS events_range ON events(starts_at, ends_at);

CREATE TABLE IF NOT EXISTS recurrence_exceptions (
  event_id INTEGER NOT NULL REFERENCES events(id),
  original_start TEXT NOT NULL,
  cancelled INTEGER NOT NULL CHECK (cancelled IN (0,1)),
  starts_at TEXT,
  ends_at TEXT,
  title TEXT CHECK (length(trim(title)) > 0),
  description TEXT,
  PRIMARY KEY (event_id, original_start),
  CHECK (date(original_start,'+0 days') IS original_start OR
    strftime('%Y-%m-%dT%H:%M:%S',original_start,'+0 seconds') IS original_start),
  CHECK ((starts_at IS NULL AND ends_at IS NULL) OR
    (starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at AND
      CASE length(original_start) WHEN 10 THEN
        date(starts_at,'+0 days') IS starts_at AND date(ends_at,'+0 days') IS ends_at
      ELSE
        strftime('%Y-%m-%dT%H:%M:%S',starts_at,'+0 seconds') IS starts_at AND
        strftime('%Y-%m-%dT%H:%M:%S',ends_at,'+0 seconds') IS ends_at
      END)),
  CHECK ((cancelled = 1 AND starts_at IS NULL AND title IS NULL AND description IS NULL)
      OR (cancelled = 0 AND coalesce(starts_at,title,description) IS NOT NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS exceptions_range ON recurrence_exceptions(starts_at, ends_at)
  WHERE starts_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS calendar_imports (
  calendar_id INTEGER PRIMARY KEY REFERENCES calendars(id),
  provider TEXT NOT NULL CHECK(provider IN ('google','apple')),
  remote_id TEXT NOT NULL,
  synced_at TEXT NOT NULL,
  UNIQUE(provider,remote_id)
) STRICT;
CREATE TABLE IF NOT EXISTS handwritten_events (
  event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  tile_date TEXT NOT NULL,
  ink_revision TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending','sent','synced'))
) STRICT;
CREATE TABLE IF NOT EXISTS apple_event_edits (
  event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  base_json TEXT NOT NULL,
  desired_json TEXT NOT NULL,
  remote_json TEXT,
  state TEXT NOT NULL CHECK (state IN ('pending','sent','conflict')),
  error TEXT,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS layers(id TEXT PRIMARY KEY, strokes TEXT NOT NULL);
-- Retain deleted stroke IDs so an offline board cannot restore removed ink.
CREATE TABLE IF NOT EXISTS event_ink (
  tile_date TEXT NOT NULL,
  stroke_id TEXT NOT NULL,
  event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  PRIMARY KEY(tile_date, stroke_id)
) STRICT;
CREATE INDEX IF NOT EXISTS ink_event ON event_ink(event_id);
CREATE TRIGGER IF NOT EXISTS remove_event_ink BEFORE DELETE ON events
WHEN EXISTS (SELECT 1 FROM event_ink WHERE event_id=OLD.id)
BEGIN
  UPDATE layers SET strokes=(
    SELECT json_group_array(json(j.value)) FROM json_each(layers.strokes) j
    WHERE NOT EXISTS (SELECT 1 FROM event_ink i WHERE i.tile_date=layers.id
      AND i.stroke_id=json_extract(j.value,'$.id') AND i.event_id=OLD.id)
  ) WHERE id IN (SELECT tile_date FROM event_ink WHERE event_id=OLD.id);
END;
CREATE TRIGGER IF NOT EXISTS discard_stale_ink AFTER INSERT ON layers
WHEN EXISTS (SELECT 1 FROM event_ink WHERE tile_date=NEW.id AND event_id IS NULL)
BEGIN
  UPDATE layers SET strokes=(
    SELECT json_group_array(json(j.value)) FROM json_each(NEW.strokes) j
    WHERE NOT EXISTS (SELECT 1 FROM event_ink i WHERE i.tile_date=NEW.id
      AND i.stroke_id=json_extract(j.value,'$.id') AND i.event_id IS NULL)
  ) WHERE id=NEW.id;
END;
COMMIT;

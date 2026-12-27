import { createHash } from "node:crypto";
import { workerData, parentPort } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import ICAL from "ical.js";

const day = 86400000;
const civil = (ms) => new Date(ms).toISOString().slice(0, 19);
const date = (ms) => civil(ms).slice(0, 10);
const wall = (s) => Date.parse(s.length === 10 ? s : s + "Z");
const formats = new Map();
function local(ms, zone) {
  if (!formats.has(zone))
    formats.set(
      zone,
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone,
        dateStyle: "short",
        timeStyle: "medium",
        hourCycle: "h23",
      }),
    );
  return formats.get(zone).format(ms).replace(" ", "T");
}
// Resolve each wall time separately, including both ends of DST-crossing intervals.
export function stamp(s, zone) {
  const naive = wall(s);
  let instant = naive;
  for (let i = 0; i < 3; i++) {
    const delta = naive - wall(local(instant, zone));
    if (!delta) break;
    instant += delta;
  }
  const minutes = (naive - instant) / 60000;
  return (
    s +
    (minutes < 0 ? "-" : "+") +
    new Date(Math.abs(minutes) * 60000).toISOString().slice(11, 16)
  );
}
function* occurrences(row, exceptions, limit) {
  const { starts_at: start, ends_at: end, time_zone: zone } = row;
  if (!row.rrule) {
    yield [start, end, start, row.title];
    return;
  }
  const changed = new Set();
  for (const x of exceptions.all(row.id)) {
    changed.add(x.original_start);
    if (!x.cancelled)
      yield [
        x.starts_at ?? x.original_start,
        x.ends_at ?? finish(x.original_start),
        x.original_start,
        x.title ?? row.title,
      ];
  }
  function finish(s) {
    return civil(wall(s) + wall(end) - wall(start)).slice(0, start.length);
  }
  // ICAL floating iteration keeps the original local time through DST.
  const rule = ICAL.Recur.fromString(row.rrule);
  if (rule.until?.zone.tzid === "UTC")
    rule.until = ICAL.Time.fromString(local(rule.until.toJSDate(), zone));
  const it = rule.iterator(ICAL.Time.fromString(start));
  for (let next = it.next(); next; next = it.next()) {
    const key = next.toString();
    if (key >= limit) break;
    if (!changed.has(key)) yield [key, finish(key), key, row.title];
  }
}

export function context(
  db,
  { people, timezone, person, days, boardStart },
  now = Date.now(),
) {
  const today = boardStart ?? local(now, timezone).slice(0, 10);
  const last = date(wall(today) + days * day);
  const from = Date.parse(stamp(today + "T00:00:00", timezone)),
    to = Date.parse(stamp(last + "T00:00:00", timezone));
  const events = [];
  const profiles = people.filter((p) => !person || p.id === person);
  for (const p of profiles) {
    if (!p.birthday) continue;
    for (
      let year = Number(today.slice(0, 4));
      year <= Number(last.slice(0, 4));
      year++
    ) {
      const start = year + "-" + p.birthday.slice(-5);
      if (start >= today && start < last && date(wall(start)) === start)
        events.push({
          id: "birthday:" + p.id + ":" + year,
          title: p.display_name + "’s birthday",
          start,
          end: date(wall(start) + day),
          all_day: true,
          time_zone: timezone,
          person_ids: [p.id],
          scope: "personal",
          category: "birthday",
        });
    }
  }
  const exceptions = db.prepare(
    "SELECT * FROM recurrence_exceptions WHERE event_id=? ORDER BY original_start",
  );
  const rows =
    db.prepare(`SELECT e.*,c.owner_id,
 EXISTS(SELECT 1 FROM calendar_imports i WHERE i.calendar_id=c.id AND i.provider='apple') AS apple_imported
 FROM events e JOIN calendars c ON e.calendar_id=c.id
 WHERE (e.starts_at < ? AND (e.ends_at > ? OR e.rrule IS NOT NULL))
 OR e.id IN (SELECT event_id FROM recurrence_exceptions WHERE starts_at < ? AND ends_at > ?) ORDER BY e.id`);
  const upper = date(to + 2 * day),
    lower = date(from - 2 * day);
  for (const row of rows.iterate(upper, lower, upper, lower)) {
    const ids = people
      .filter(
        (p) =>
          p.id === row.owner_id || p.calendar_ids.includes(row.calendar_id),
      )
      .map((p) => p.id);
    const shared =
      !ids.length &&
      (!row.owner_id || ["family", "household"].includes(row.owner_id));
    if (person && !shared && !ids.includes(person)) continue;
    if (!shared && !ids.length) ids.push(row.owner_id);
    for (const [s, e, original, title] of occurrences(row, exceptions, upper)) {
      if (s >= upper || e <= lower) continue;
      const all_day = !!row.all_day,
        time_zone = row.time_zone;
      const start = all_day ? s : stamp(s, time_zone),
        end = all_day ? e : stamp(e, time_zone);
      if (
        all_day
          ? s >= last || e <= today
          : Date.parse(start) >= to || Date.parse(end) <= from
      )
        continue;
      events.push({
        id: row.rrule ? row.id + ":" + original : String(row.id),
        event_id: Number(row.id),
        editable:
          row.source === "apple" &&
          !!row.external_id &&
          !!row.apple_imported &&
          !row.rrule,
        calendar_id: row.calendar_id,
        title,
        start,
        end,
        time_zone,
        all_day,
        person_ids: ids,
        scope: shared ? "family" : "personal",
        category: null,
      });
    }
  }
  events.sort(
    (a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id),
  );
  if (boardStart) {
    // A handwriting draft can be saved without linking strokes for deletion.
    // Keep its date association for display while the tile still has ink.
    const linked = db.prepare(
      `SELECT 1 FROM event_ink WHERE event_id=$id AND tile_date=$date
       UNION ALL
       SELECT 1 FROM handwritten_events h JOIN layers l ON l.id=h.tile_date
       WHERE h.event_id=$id AND h.tile_date=$date
         AND EXISTS (SELECT 1 FROM json_each(l.strokes) s
                     WHERE json_extract(s.value,'$.color') <> '')
       LIMIT 1`,
    );
    // Group in the board zone. Midnight ends and all-day end dates are exclusive.
    const byDate = {};
    for (const { title, start, end, all_day, event_id, editable } of events) {
      const first = all_day ? start : local(Date.parse(start), timezone);
      const final = all_day
        ? date(wall(end) - day)
        : local(Date.parse(end) - 1, timezone).slice(0, 10);
      for (
        let d = Math.max(wall(today), wall(first.slice(0, 10)));
        d < wall(last) && date(d) <= final;
        d += day
      ) {
        const key = date(d);
        if (event_id && linked.get({ $id: event_id, $date: key })) continue;
        const time = all_day
          ? ""
          : first.startsWith(key)
            ? first.slice(11, 16)
            : "ongoing";
        (byDate[key] ??= []).push({
          title,
          time,
          ...(editable ? { event_id } : {}),
        });
      }
    }
    for (const entries of Object.values(byDate))
      entries.sort((a, b) => a.time.localeCompare(b.time));
    return byDate;
  }
  const result = { timezone, people: profiles, events };
  return {
    ...result,
    generated_at: new Date(now).toISOString(),
    revision: createHash("sha256").update(JSON.stringify(result)).digest("hex"),
  };
}

// Isolate recurrence work from the server's drawing and save requests.
if (parentPort && workerData?.context) {
  const db = new DatabaseSync(workerData.path, { readOnly: true });
  try {
    db.exec("BEGIN");
    parentPort.postMessage(context(db, workerData.context));
  } finally {
    db.close();
  }
}

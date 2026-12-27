import { appleEventValues, sameAppleEventValues } from "./providers.mjs";

// The network read and parsing finish before the short write transaction.
export function saveSnapshot(db, provider, calendar, rows) {
  const hasOwnerId = Object.hasOwn(calendar, "owner_id");
  const { name, id, zone, owner_id = null } = calendar;
  if (!id || !name || !zone) throw Error("Missing calendar metadata");
  new Intl.DateTimeFormat("en", { timeZone: zone });
  db.exec("BEGIN IMMEDIATE");
  try {
    const link = db
      .prepare(
        "SELECT calendar_id FROM calendar_imports WHERE provider=? AND remote_id=?",
      )
      .get(provider, id);
    const calendarId =
      link?.calendar_id ??
      db
        .prepare(
          "INSERT INTO calendars(name,time_zone,owner_id) VALUES(?,?,?) RETURNING id",
        )
        .get(name, zone, owner_id).id;
    if (link) {
      if (hasOwnerId)
        db.prepare(
          "UPDATE calendars SET name=?, time_zone=?, owner_id=? WHERE id=?",
        ).run(name, zone, owner_id, calendarId);
      else
        db.prepare("UPDATE calendars SET name=?, time_zone=? WHERE id=?").run(
          name,
          zone,
          calendarId,
        );
    }
    db.prepare(
      `INSERT INTO calendar_imports(calendar_id,provider,remote_id,synced_at) VALUES(?,?,?,?)
    ON CONFLICT(calendar_id) DO UPDATE SET synced_at=excluded.synced_at`,
    ).run(calendarId, provider, id, new Date().toISOString());
    const previous = new Map(
      db
        .prepare(
          `SELECT external_id,id FROM events WHERE calendar_id=? AND source=?
           AND id NOT IN (SELECT event_id FROM handwritten_events WHERE state != 'synced')
           AND id NOT IN (SELECT event_id FROM apple_event_edits)`,
        )
        .all(calendarId, provider)
        .map((e) => [e.external_id, e.id]),
    );
    const upsert =
      db.prepare(`INSERT INTO events(calendar_id,source,external_id,title,description,time_zone,all_day,starts_at,ends_at,rrule)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(source,external_id) WHERE external_id IS NOT NULL DO UPDATE SET
    title=excluded.title,description=excluded.description,time_zone=excluded.time_zone,
    all_day=excluded.all_day,starts_at=excluded.starts_at,ends_at=excluded.ends_at,rrule=excluded.rrule
    WHERE events.calendar_id=excluded.calendar_id RETURNING id`);
    const clear = db.prepare(
      "DELETE FROM recurrence_exceptions WHERE event_id=?",
    );
    const add = db.prepare(
      "INSERT INTO recurrence_exceptions(event_id,original_start,cancelled,starts_at,ends_at,title,description) VALUES(?,?,?,?,?,?,?)",
    );
    // Only allow snapshot deletion after iCloud has returned this UID at least once.
    const acknowledge = db.prepare(
      "UPDATE handwritten_events SET state='synced' WHERE event_id=? AND state!='synced'",
    );
    const edits = new Map(
      provider === "apple"
        ? db
            .prepare(
              `SELECT e.external_id,a.event_id,a.base_json,a.desired_json,a.state
               FROM apple_event_edits a JOIN events e ON e.id=a.event_id
               WHERE e.calendar_id=?`,
            )
            .all(calendarId)
            .map((edit) => [edit.external_id, edit])
        : [],
    );
    const seenEdits = new Set();
    const updateEdit = db.prepare(
      "UPDATE apple_event_edits SET state=?,remote_json=?,error=?,updated_at=? WHERE event_id=?",
    );
    const clearEdit = db.prepare(
      "DELETE FROM apple_event_edits WHERE event_id=?",
    );
    const seen = new Set();
    for (const row of rows) {
      const external = JSON.stringify([id, row.id]);
      if (!row.id || seen.has(external))
        throw Error("Missing or duplicate event ID");
      seen.add(external);
      const edit = edits.get(external);
      if (edit) {
        seenEdits.add(edit.event_id);
        const remote = appleEventValues({
          title: row.title,
          description: row.description,
          time_zone: row.zone,
          all_day: row.allDay,
          starts_at: row.start,
          ends_at: row.end,
          rrule: row.rule,
        });
        const remoteJson = JSON.stringify(remote);
        if (sameAppleEventValues(remote, JSON.parse(edit.desired_json))) {
          clearEdit.run(edit.event_id);
        } else {
          const matchesBase = sameAppleEventValues(
            remote,
            JSON.parse(edit.base_json),
          );
          if (edit.state === "conflict" || !matchesBase) {
            updateEdit.run(
              "conflict",
              remoteJson,
              "Apple Calendar has a different version of this event.",
              new Date().toISOString(),
              edit.event_id,
            );
          }
          previous.delete(external);
          continue;
        }
      }
      const event = upsert.get(
        calendarId,
        provider,
        external,
        row.title,
        row.description,
        row.zone,
        Number(row.allDay),
        row.start,
        row.end,
        row.rule,
      );
      if (!event) throw Error("External identity belongs to another calendar");
      previous.delete(external);
      if (provider === "apple") acknowledge.run(event.id);
      clear.run(event.id);
      for (const x of row.exceptions.values()) {
        if (
          !row.rule ||
          x.original.length !== row.start.length ||
          (x.start && x.start.length !== row.start.length)
        )
          throw Error("Inconsistent recurrence exception");
        add.run(
          event.id,
          x.original,
          x.cancelled,
          x.start,
          x.end,
          x.title,
          x.description,
        );
      }
    }
    for (const edit of edits.values()) {
      if (!seenEdits.has(edit.event_id)) {
        updateEdit.run(
          "conflict",
          null,
          "This event is no longer present in Apple Calendar.",
          new Date().toISOString(),
          edit.event_id,
        );
      }
    }
    // Only reconcile rows owned by this provider's dedicated calendar.
    const remove = db.prepare(
      "DELETE FROM events WHERE id=? AND calendar_id=? AND source=?",
    );
    for (const eventId of previous.values()) {
      clear.run(eventId);
      remove.run(eventId, calendarId, provider);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

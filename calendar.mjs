import { readFileSync } from "node:fs";

class ClientError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function requireValue(ok, message, status) {
  if (!ok) throw new ClientError(message, status);
}
function text(value, field) {
  requireValue(
    typeof value === "string" && value.trim() && !value.includes("\0"),
    field + " must be nonempty text",
  );
  return value;
}
function zone(value) {
  text(value, "time_zone");
  try {
    if (/^[+-]/.test(value)) throw new RangeError();
    new Intl.DateTimeFormat("en", { timeZone: value });
  } catch {
    throw new ClientError("Invalid IANA time_zone");
  }
  return value;
}
function civil(value, allDay, field) {
  const format = allDay ? "YYYY-MM-DD" : "YYYY-MM-DDTHH:mm:ss";
  requireValue(typeof value === "string", field + " must be a valid " + format);
  const iso = value + (allDay ? "T00:00:00" : "") + ".000Z";
  const date = new Date(iso);
  requireValue(
    value.length === format.length &&
      !value.startsWith("0000") &&
      Number.isFinite(date.valueOf()) &&
      date.toISOString() === iso,
    field + " must be a valid " + format,
  );
  return value;
}
function rule(value) {
  if (value === null) return;
  const [freq, ...parts] = text(value, "rrule").split(";");
  const seen = new Set();
  requireValue(
    /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)$/.test(freq),
    "Unsupported RRULE frequency",
  );
  for (const part of parts) {
    const match = /^(INTERVAL|COUNT)=([1-9]\d{0,9})$/.exec(part);
    requireValue(
      match && Number(match[2]) <= 2147483647 && !seen.has(match[1]),
      "Invalid or unsupported RRULE part",
    );
    seen.add(match[1]);
  }
}
async function body(req, fields) {
  requireValue(
    req.headers["content-type"]?.split(";")[0].trim().toLowerCase() ===
      "application/json",
    "Expected application/json",
    415,
  );
  const chunks = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    requireValue(size <= 65536, "Body exceeds 64 KiB", 413);
    chunks.push(part);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new ClientError("Invalid JSON");
  }
  requireValue(
    data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      Object.keys(data).length,
    "Expected a nonempty JSON object",
  );
  for (const key of Object.keys(data))
    requireValue(fields.includes(key), "Unknown field: " + key);
  return data;
}
const eventFields = [
  "calendar_id",
  "title",
  "description",
  "source",
  "external_id",
  "time_zone",
  "all_day",
  "starts_at",
  "ends_at",
  "rrule",
];
export function calendarApi(db) {
  db.exec(readFileSync(new URL("./calendar.sql", import.meta.url), "utf8"));
  const calendars = db.prepare("SELECT * FROM calendars ORDER BY id");
  const calendar = db.prepare("SELECT * FROM calendars WHERE id=?");
  const addCalendar = db.prepare(
    "INSERT INTO calendars(name,owner_id,time_zone) VALUES(?,?,?) RETURNING *",
  );
  const imported = db.prepare(
    "SELECT 1 FROM calendar_imports WHERE calendar_id=?",
  );
  const event = db.prepare("SELECT * FROM events WHERE id=?");
  const eventEdit = db.prepare(
    "SELECT state,error,remote_json FROM apple_event_edits WHERE event_id=?",
  );
  const insert =
    db.prepare(`INSERT INTO events(calendar_id,title,description,source,external_id,time_zone,all_day,starts_at,ends_at,rrule)
    VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING *`);
  const update = db.prepare(
    `UPDATE events SET calendar_id=?, title=?, description=?, source=?, external_id=?, time_zone=?, all_day=?, starts_at=?, ends_at=?, rrule=? WHERE id=? RETURNING *`,
  );
  const exceptions = db.prepare(
    "SELECT * FROM recurrence_exceptions WHERE event_id=? ORDER BY original_start",
  );
  const overlap = `SELECT * FROM events WHERE
    ((starts_at < $to AND (ends_at > $midnight OR rrule IS NOT NULL))
     OR id IN (SELECT event_id FROM recurrence_exceptions
                 WHERE starts_at < $to AND ends_at > $midnight))`;
  const all = db.prepare(overlap + " ORDER BY starts_at,id");
  const filtered = db.prepare(
    overlap + " AND calendar_id=$calendar ORDER BY starts_at,id",
  );
  function serialize(row) {
    return {
      ...row,
      all_day: !!row.all_day,
      exceptions: row.rrule ? exceptions.all(row.id) : [],
    };
  }
  return async function handle(req, res) {
    function send(status, value) {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    }
    try {
      const { pathname, searchParams: q } = new URL(
        req.url,
        "http://localhost",
      );
      if (pathname === "/api/calendar/calendars") {
        if (req.method === "GET") return send(200, calendars.all());
        requireValue(req.method === "POST", "Use GET or POST", 405);
        const c = await body(req, ["name", "owner_id", "time_zone"]);
        if (c.owner_id != null) text(c.owner_id, "owner_id");
        return send(
          201,
          addCalendar.get(
            text(c.name, "name"),
            c.owner_id ?? null,
            zone(c.time_zone),
          ),
        );
      }
      const match = /^\/api\/calendar\/events(?:\/([1-9]\d*))?$/.exec(pathname);
      requireValue(match, "Unknown calendar route", 404);
      const id = match[1] && Number(match[1]);
      requireValue(
        id === undefined || Number.isSafeInteger(id),
        "Invalid event ID",
      );
      if (!id && req.method === "GET") {
        const from = civil(q.get("from"), true, "from"),
          to = civil(q.get("to"), true, "to");
        requireValue(from < to, "to must be after from");
        const params = { to, midnight: from + "T00:00:00" };
        const cal = q.get("calendar_id");
        if (cal !== null)
          requireValue(
            /^[1-9]\d*$/.test(cal) && Number.isSafeInteger(Number(cal)),
            "Invalid calendar_id",
          );
        return send(
          200,
          (cal === null
            ? all.all(params)
            : filtered.all({ ...params, calendar: Number(cal) })
          ).map(serialize),
        );
      }
      if (id && req.method === "GET") {
        const found = event.get(id);
        requireValue(found, "Event not found", 404);
        const edit = eventEdit.get(id);
        return send(200, {
          ...serialize(found),
          apple_edit: edit
            ? {
                state: edit.state,
                error: edit.error,
                remote: edit.remote_json ? JSON.parse(edit.remote_json) : null,
              }
            : null,
        });
      }
      requireValue(
        id ? req.method === "PATCH" : req.method === "POST",
        id ? "Use PATCH" : "Use GET or POST",
        405,
      );
      const data = await body(req, eventFields);
      const old = id && event.get(id);
      requireValue(!id || old, "Event not found", 404);
      const e = {
        description: null,
        source: "local",
        external_id: null,
        rrule: null,
        ...old,
        all_day: !!old?.all_day,
        ...data,
      };
      requireValue(
        Number.isSafeInteger(e.calendar_id) && e.calendar_id > 0,
        "Invalid calendar_id",
      );
      const parent = calendar.get(e.calendar_id);
      requireValue(parent, "Unknown calendar_id");
      requireValue(
        !imported.get(e.calendar_id) && !(old && imported.get(old.calendar_id)),
        "Imported calendars are read-only",
        403,
      );
      if (e.time_zone === undefined) e.time_zone = parent.time_zone;
      zone(e.time_zone);
      text(e.title, "title");
      text(e.source, "source");
      if (e.external_id !== null) text(e.external_id, "external_id");
      requireValue(
        e.description === null || typeof e.description === "string",
        "Invalid description",
      );
      requireValue(typeof e.all_day === "boolean", "all_day must be boolean");
      civil(e.starts_at, e.all_day, "starts_at");
      civil(e.ends_at, e.all_day, "ends_at");
      requireValue(e.ends_at > e.starts_at, "ends_at must be after starts_at");
      rule(e.rrule);
      if (old && exceptions.get(id)) {
        requireValue(
          ["starts_at", "time_zone", "rrule"].every((k) => old[k] === e[k]),
          "Cannot rekey a series with exceptions",
          409,
        );
      }
      const values = eventFields.map((k) =>
        k === "all_day" ? Number(e[k]) : e[k],
      );
      const saved = id ? update.get(...values, id) : insert.get(...values);
      send(id ? 200 : 201, serialize(saved));
    } catch (err) {
      if (err instanceof ClientError)
        return send(err.status, { error: err.message });
      if (err.errcode === 2067)
        return send(409, { error: "External identity already exists" });
      throw err;
    }
  };
}

import { config } from "./sync.mjs";
import {
  AppleEventConflictError,
  appleEventValues,
  sameAppleEventValues,
  updateAppleEvent,
} from "./providers.mjs";

const fields = [
  "title",
  "description",
  "time_zone",
  "all_day",
  "starts_at",
  "ends_at",
  "rrule",
];
const active = new Set();

function jsonValues(value) {
  return JSON.stringify(value);
}
function date(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(value) ||
    value.startsWith("0000") ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw Error("Enter a valid event date.");
  return value;
}
function validate(event, body) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title || title.length > 160 || /[\x00-\x1f]/.test(title))
    throw Error("Enter a title of 1 to 160 characters.");
  let starts_at, ends_at;
  if (event.all_day) {
    starts_at = date(body.starts_at);
    ends_at = date(body.ends_at);
  } else {
    const pattern = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
    if (
      typeof body.starts_at !== "string" ||
      typeof body.ends_at !== "string" ||
      !pattern.test(body.starts_at) ||
      !pattern.test(body.ends_at) ||
      !date(body.starts_at.slice(0, 10)) ||
      !date(body.ends_at.slice(0, 10))
    )
      throw Error("Enter valid start and end times.");
    starts_at = body.starts_at;
    ends_at = body.ends_at;
  }
  if (ends_at <= starts_at) throw Error("The event end must be after its start.");
  return {
    ...appleEventValues(event),
    title,
    starts_at,
    ends_at,
  };
}
function getDestination(event, read) {
  const [remoteId, uid] = JSON.parse(event.external_id);
  if (typeof remoteId !== "string" || typeof uid !== "string")
    throw Error("This event has no valid Apple identity.");
  const selections = read("calendars.json");
  const selected = selections.find(
    (choice) =>
      choice.provider === "apple" &&
      choice.id === remoteId &&
      (!choice.owner_id ||
        ["kyla", "family", "household"].includes(choice.owner_id)),
  );
  if (!selected)
    throw Error("Sync Kyla’s Apple calendar before editing this event.");
  return { remoteId, uid, credentials: read("apple.json") };
}

export function appleEventEdits(
  db,
  { read = config, write = updateAppleEvent } = {},
) {
  const load = db.prepare(
    `SELECT e.*,i.provider,i.remote_id
       FROM events e
       JOIN calendar_imports i ON i.calendar_id=e.calendar_id
      WHERE e.id=?`,
  );
  const exceptions = db.prepare(
    "SELECT count(*) AS count FROM recurrence_exceptions WHERE event_id=?",
  );
  const updateEvent = db.prepare(
    `UPDATE events SET title=?,description=?,time_zone=?,all_day=?,starts_at=?,ends_at=?,rrule=?
      WHERE id=?`,
  );
  const setEdit = db.prepare(
    `INSERT INTO apple_event_edits(event_id,base_json,desired_json,remote_json,state,error,updated_at)
     VALUES(?,?,?,NULL,'pending',NULL,?)
     ON CONFLICT(event_id) DO UPDATE SET base_json=excluded.base_json,
       desired_json=excluded.desired_json,remote_json=NULL,state='pending',
       error=NULL,updated_at=excluded.updated_at`,
  );
  const edit = db.prepare("SELECT * FROM apple_event_edits WHERE event_id=?");
  const updateEdit = db.prepare(
    `UPDATE apple_event_edits SET state=?,remote_json=?,error=?,updated_at=?
      WHERE event_id=?`,
  );
  const deleteEdit = db.prepare("DELETE FROM apple_event_edits WHERE event_id=?");

  async function push(event, queued) {
    if (active.has(event.id))
      return {
        status: 409,
        body: { error: "An Apple update is already running." },
      };
    active.add(event.id);
    try {
      const { remoteId, uid, credentials } = getDestination(event, read);
      await write(
        credentials,
        remoteId,
        uid,
        JSON.parse(queued.base_json),
        JSON.parse(queued.desired_json),
      );
      updateEdit.run(
        "sent",
        null,
        null,
        new Date().toISOString(),
        event.id,
      );
      return {
        status: 200,
        body: { id: event.id, state: "sent" },
      };
    } catch (error) {
      const conflict = error instanceof AppleEventConflictError;
      const remote =
        error instanceof AppleEventConflictError ? error.remote : null;
      updateEdit.run(
        conflict ? "conflict" : "pending",
        remote ? jsonValues(remote) : null,
        error instanceof Error ? error.message : String(error),
        new Date().toISOString(),
        event.id,
      );
      return {
        status: conflict ? 409 : 202,
        body: {
          id: event.id,
          state: conflict ? "conflict" : "pending",
          remote,
          error:
            error instanceof Error
              ? error.message
              : "Apple Calendar did not confirm the update.",
        },
      };
    } finally {
      active.delete(event.id);
    }
  }

  return async function handle(req, res) {
    const send = (status, body) =>
      res
        .writeHead(status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        })
        .end(JSON.stringify(body));
    const host = req.headers.host;
    const port = req.socket.localPort;
    if (
      !["localhost:" + port, "127.0.0.1:" + port].includes(host) ||
      req.headers.origin !== "http://" + host ||
      req.headers["x-board-action"] !== "apple-edit"
    )
      return send(403, { error: "Forbidden" });
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json"
    )
      return send(405, { error: "Use JSON POST" });
    const match = /^\/api\/calendar\/apple-events\/([1-9]\d*)$/.exec(
      new URL(req.url, "http://" + host).pathname,
    );
    if (!match || !Number.isSafeInteger(Number(match[1])))
      return send(404, { error: "Unknown event" });
    const id = Number(match[1]);
    let body;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) return send(413, { error: "Body exceeds 16 KiB" });
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      return send(400, { error: "Invalid JSON" });
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      return send(400, { error: "Expected an object" });

    const event = load.get(id);
    if (!event) return send(404, { error: "Event not found." });
    if (event.provider !== "apple" || event.source !== "apple")
      return send(403, {
        error: "Only imported Apple events can be edited here.",
      });
    if (event.rrule || exceptions.get(id).count)
      return send(409, { error: "Recurring events are not editable yet." });
    if (active.has(id))
      return send(409, { error: "An Apple update is already running." });

    if (body.action === "save") {
      if (
        Object.keys(body).some(
          (key) =>
            !["action", "title", "starts_at", "ends_at"].includes(key),
        )
      )
        return send(400, { error: "Unknown edit field." });
      let desired;
      try {
        desired = validate(event, body);
      } catch (error) {
        return send(400, {
          error:
            error instanceof Error
              ? error.message
              : "Invalid event details.",
        });
      }
      const currentEdit = edit.get(id);
      if (currentEdit?.state === "conflict")
        return send(409, {
          id,
          state: "conflict",
          error: "Resolve the Apple Calendar conflict before editing again.",
        });
      const base =
        currentEdit?.state === "pending"
          ? JSON.parse(currentEdit.base_json)
          : currentEdit?.state === "sent"
            ? JSON.parse(currentEdit.desired_json)
            : appleEventValues(event);
      db.exec("BEGIN IMMEDIATE");
      try {
        updateEvent.run(
          desired.title,
          desired.description,
          desired.time_zone,
          desired.all_day,
          desired.starts_at,
          desired.ends_at,
          desired.rrule,
          id,
        );
        setEdit.run(
          id,
          jsonValues(base),
          jsonValues(desired),
          new Date().toISOString(),
        );
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return send(
        ...(await push(event, edit.get(id)).then(({ status, body: result }) => [
          status,
          result,
        ])),
      );
    }

    const queued = edit.get(id);
    if (!queued) return send(409, { error: "There is no queued Apple edit." });
    if (body.action === "retry") {
      if (queued.state === "conflict")
        return send(409, { id, state: "conflict", error: queued.error });
      return send(
        ...(await push(event, queued).then(({ status, body: result }) => [
          status,
          result,
        ])),
      );
    }
    if (body.action === "use-apple") {
      if (queued.state !== "conflict")
        return send(409, {
          id,
          state: "conflict",
          error: "There is no Apple conflict to resolve.",
        });
      if (!queued.remote_json) {
        if (
          ![
            "This event is no longer present in Apple Calendar.",
            "Apple event no longer exists",
          ].includes(queued.error)
        )
          return send(409, {
            id,
            state: "conflict",
            error: "Sync the latest Apple event before resolving.",
          });
        db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare("DELETE FROM events WHERE id=?").run(id);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
        return send(200, { id, state: "discarded" });
      }
      const remote = JSON.parse(queued.remote_json);
      db.exec("BEGIN IMMEDIATE");
      try {
        updateEvent.run(
          ...fields.map((field) => remote[field]),
          id,
        );
        deleteEdit.run(id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return send(200, { id, state: "discarded" });
    }
    if (body.action === "keep-mine") {
      if (queued.state !== "conflict" || !queued.remote_json)
        return send(409, {
          id,
          state: "conflict",
          error: queued.error || "Sync the latest Apple event before resolving.",
        });
      db.exec("BEGIN IMMEDIATE");
      try {
        updateEdit.run(
          "pending",
          null,
          null,
          new Date().toISOString(),
          id,
        );
        db.prepare(
          "UPDATE apple_event_edits SET base_json=? WHERE event_id=?",
        ).run(queued.remote_json, id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return send(
        ...await push(event, edit.get(id)).then(({ status, body: result }) => [
          status,
          result,
        ]),
      );
    }
    return send(400, { error: "Unknown action." });
  };
}

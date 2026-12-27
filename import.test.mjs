import { context } from "./assistant-context.mjs";
import { handwritingApi, recognize } from "./handwriting.mjs";
import { createServer } from "node:http";
import { once } from "node:events";

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { calendarApi } from "./calendar.mjs";
import {
  google,
  apple,
  createAppleEvent,
  appleEvents,
  appleTimeZone,
  googleEvents,
  updateAppleEvent,
} from "./providers.mjs";
import { saveSnapshot } from "./import-store.mjs";
import { syncSelectedCalendars } from "./sync.mjs";
import { appleEventEdits } from "./apple-event-edits.mjs";
import { AppleEventConflictError } from "./providers.mjs";

const zone = "America/New_York";
const calendar = { id: "family", name: "Family", zone };
const meeting = {
  id: "same",
  summary: "Lesson",
  start: { dateTime: "2026-03-01T14:00:00Z", timeZone: zone },
  end: { dateTime: "2026-03-01T15:00:00Z" },
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU"],
};
const holiday = {
  id: "day",
  summary: "Away",
  start: { date: "2026-04-04" },
  end: { date: "2026-04-06" },
};
const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:same
SUMMARY:Practice
DTSTART;TZID=America/New_York:20260301T090000
DTEND;TZID=America/New_York:20260301T100000
RRULE:FREQ=WEEKLY;BYDAY=SU
EXDATE;TZID=America/New_York:20260308T090000
END:VEVENT
BEGIN:VEVENT
UID:same
RECURRENCE-ID;TZID=America/New_York:20260315T090000
DTSTART;TZID=America/New_York:20260315T110000
DTEND;TZID=America/New_York:20260315T120000
SUMMARY:Moved
END:VEVENT
END:VCALENDAR`.replaceAll("\n", "\r\n");
test("Google refresh, read-only pagination, local times, all-day and cancellation", async () => {
  const pages = [
    { access_token: "fixture" },
    { items: [{ id: "a@b", summary: "Family", timeZone: zone }] },
    { items: [meeting], nextPageToken: "next" },
    {
      items: [
        holiday,
        {
          recurringEventId: "same",
          originalStartTime: { dateTime: "2026-03-08T13:00:00Z" },
          status: "cancelled",
        },
      ],
    },
  ];
  const [cal] = await google(
    { client_id: "a", client_secret: "b" },
    "token",
    async (url, opts) => {
      if (pages.length === 4)
        assert.equal(url, "https://oauth2.googleapis.com/token");
      else {
        assert.equal(opts.method ?? "GET", "GET");
        assert.equal(opts.headers.Authorization, "Bearer fixture");
        if (pages.length === 1)
          assert.equal(url.searchParams.get("pageToken"), "next");
      }
      return Response.json(pages.shift());
    },
  );
  const [lesson, day] = await cal.load();
  assert.equal(lesson.start, "2026-03-01T09:00:00");
  assert.equal(lesson.exceptions.get("2026-03-08T09:00:00").cancelled, 1);
  assert.equal(day.end, "2026-04-06");
  assert.equal(day.allDay, true);
});
const mock = async (url, options) => {
  const method = options.method;
  assert.ok(["PROPFIND", "REPORT", "GET"].includes(method));
  const body = String(options.body);
  let href = url.pathname,
    props = "";
  if (url.pathname.includes(".well-known"))
    return new Response(null, {
      status: 301,
      headers: { location: "https://caldav.icloud.com/" },
    });
  if (body.includes("current-user-principal"))
    props =
      "<d:current-user-principal><d:href>/me/</d:href></d:current-user-principal>";
  else if (body.includes("calendar-home-set"))
    props =
      "<c:calendar-home-set><d:href>/home/</d:href></c:calendar-home-set>";
  else if (method === "REPORT") {
    if (body.includes("calendar-multiget")) {
      assert.ok(body.includes("/home/family/event.ics"));
      assert.ok(!body.includes("/home/family/</d:href>"));
      return new Response(
        `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/home/family/event.ics</d:href><d:propstat><d:prop><d:getetag>"a"</d:getetag><c:calendar-data><![CDATA[${ics}]]></c:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
        { status: 207, headers: { "Content-Type": "application/xml" } },
      );
    } else {
      assert.ok(body.includes("calendar-query"));
      assert.ok(!body.includes("calendar-data"));
      return new Response(
        `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/home/family/</d:href><d:propstat><d:prop><d:getetag>"collection"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response><d:response><d:href>/home/family/event.ics</d:href><d:propstat><d:prop><d:getetag>"a"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
        { status: 207, headers: { "Content-Type": "application/xml" } },
      );
    }
  } else if (body.includes("supported-report-set"))
    props = "<d:supported-report-set/>";
  else {
    href = "/home/family/";
    props =
      '<d:displayname>Family</d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>';
  }
  return new Response(
    `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
    { status: 207, headers: { "Content-Type": "application/xml" } },
  );
};
test("iCloud CalDAV discovery and event REPORT only issue reads", async () => {
  const [cal] = await apple({ username: "demo", password: "test" }, mock);
  assert.equal(cal.name, "Family");
  const [event] = await cal.load(zone);
  assert.equal(event.zone, zone);
  assert.equal(event.exceptions.get("2026-03-08T09:00:00").cancelled, 1);
  assert.equal(
    event.exceptions.get("2026-03-15T09:00:00").start,
    "2026-03-15T11:00:00",
  );
});
test("iCloud event edits use ETags and refuse a precondition failure", async () => {
  const eventData = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:single
SUMMARY:Lesson
DESCRIPTION:Bring book
DTSTART;TZID=America/New_York:20260301T090000
DTEND;TZID=America/New_York:20260301T100000
END:VEVENT
END:VCALENDAR`.replaceAll("\n", "\r\n");
  const credentials = { username: "demo", password: "test" };
  const base = {
    title: "Lesson",
    description: "Bring book",
    time_zone: zone,
    all_day: 0,
    starts_at: "2026-03-01T09:00:00",
    ends_at: "2026-03-01T10:00:00",
    rrule: null,
  };
  const desired = { ...base, title: "Piano lesson" };
  let rejectWrite = false;
  let put;
  const request = async (url, options) => {
    if (options.method === "PUT") {
      put = options;
      return new Response(null, { status: rejectWrite ? 412 : 204 });
    }
    if (
      options.method === "REPORT" &&
      String(options.body).includes("calendar-multiget")
    )
      return new Response(
        `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/home/family/event.ics</d:href><d:propstat><d:prop><d:getetag>"v1"</d:getetag><c:calendar-data><![CDATA[${eventData}]]></c:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
        { status: 207, headers: { "Content-Type": "application/xml" } },
      );
    return mock(url, options);
  };
  await updateAppleEvent(
    credentials,
    "/home/family/",
    "single",
    base,
    desired,
    request,
  );
  assert.equal(put.headers["If-Match"], '"v1"');
  assert.match(put.body, /SUMMARY:Piano lesson/);
  assert.match(put.body, /DESCRIPTION:Bring book/);
  assert.match(put.body, /UID:single/);

  rejectWrite = true;
  await assert.rejects(
    updateAppleEvent(
      credentials,
      "/home/family/",
      "single",
      base,
      desired,
      request,
    ),
    AppleEventConflictError,
  );
});
test("iCloud uses the configured zone when the server reports an invalid zone", () => {
  assert.equal(
    appleTimeZone("GMT-0400", "America/New_York"),
    "America/New_York",
  );
  assert.equal(
    appleTimeZone("America/Los_Angeles", "America/New_York"),
    "America/Los_Angeles",
  );
  assert.throws(() => appleTimeZone("GMT-0400", "GMT-0400"), /IANA/);
});
test("iCloud converts events with a fixed-offset TZID into the configured zone", () => {
  const fixedOffsetEvent = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VTIMEZONE
TZID:GMT-0400
BEGIN:STANDARD
DTSTART:19700101T000000
TZOFFSETFROM:-0400
TZOFFSETTO:-0400
TZNAME:GMT-0400
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:fixed-offset
SUMMARY:Offset event
DTSTART;TZID=GMT-0400:20260101T090000
DTEND;TZID=GMT-0400:20260101T100000
END:VEVENT
END:VCALENDAR`.replaceAll("\n", "\r\n");
  const [event] = appleEvents([{ data: fixedOffsetEvent }], zone);
  assert.equal(event.zone, zone);
  assert.equal(event.start, "2026-01-01T08:00:00");
  assert.equal(event.end, "2026-01-01T09:00:00");
});
test("import refresh updates explicit owners and preserves omitted owners", () => {
  const db = new DatabaseSync(":memory:");
  calendarApi(db);
  const rows = appleEvents([{ data: ics }], zone);
  const getOwner = () =>
    db.prepare("SELECT owner_id FROM calendars WHERE name='Family'").get()
      .owner_id;

  saveSnapshot(db, "apple", calendar, rows);
  assert.equal(getOwner(), null);
  saveSnapshot(db, "apple", { ...calendar, owner_id: "kyla" }, rows);
  assert.equal(getOwner(), "kyla");
  saveSnapshot(db, "apple", calendar, rows);
  assert.equal(getOwner(), "kyla");
  saveSnapshot(db, "apple", { ...calendar, owner_id: null }, rows);
  assert.equal(getOwner(), null);
  db.close();
});
test("Apple refresh removes events deleted from the remote calendar", () => {
  const db = new DatabaseSync(":memory:");
  calendarApi(db);
  const removedEvent = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:removed
SUMMARY:Removed event
DTSTART;TZID=America/New_York:20260302T090000
DTEND;TZID=America/New_York:20260302T100000
END:VEVENT
END:VCALENDAR`.replaceAll("\n", "\r\n");
  saveSnapshot(
    db,
    "apple",
    calendar,
    appleEvents([{ data: ics }, { data: removedEvent }], zone),
  );
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM events").get().count,
    2,
  );

  saveSnapshot(db, "apple", calendar, appleEvents([{ data: ics }], zone));

  assert.deepEqual(
    db
      .prepare("SELECT title FROM events ORDER BY title")
      .all()
      .map((row) => row.title),
    ["Practice"],
  );
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM recurrence_exceptions").get()
      .count,
    2,
  );
  db.close();
});

test("Apple event edit outbox survives refresh and clears after remote acknowledgement", async (t) => {
  const db = new DatabaseSync(":memory:");
  calendarApi(db);
  const choice = { ...calendar, provider: "apple", owner_id: "kyla" };
  const event = {
    id: "editable",
    title: "Lesson",
    description: null,
    zone,
    allDay: false,
    start: "2026-03-01T09:00:00",
    end: "2026-03-01T10:00:00",
    rule: null,
    exceptions: new Map(),
  };
  saveSnapshot(db, "apple", choice, [event]);
  const id = db.prepare("SELECT id FROM events").get().id;
  let online = false;
  const writes = [];
  const editHandler = appleEventEdits(db, {
    read: (file) =>
      file === "apple.json"
        ? { username: "kyla@example.test", password: "not-a-real-secret" }
        : [choice],
    write: async (_credentials, remote, uid, base, desired) => {
      writes.push({ remote, uid, base, desired });
      if (!online) throw Error("offline");
    },
  });
  const calendarHandler = calendarApi(db);
  const server = createServer((req, res) =>
    req.url.startsWith("/api/calendar/apple-events/")
      ? editHandler(req, res)
      : calendarHandler(req, res),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  async function post(body, status) {
    const response = await fetch(`${origin}/api/calendar/apple-events/${id}`, {
      method: "POST",
      headers: {
        Origin: origin,
        "X-Board-Action": "apple-edit",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status);
    return response.json();
  }

  await post(
    {
      action: "save",
      title: "Invalid date",
      starts_at: "2026-02-31T11:00:00",
      ends_at: "2026-02-31T12:00:00",
    },
    400,
  );
  assert.equal(writes.length, 0);
  const pending = await post(
    {
      action: "save",
      title: "Piano lesson",
      starts_at: "2026-03-01T11:00:00",
      ends_at: "2026-03-01T12:00:00",
    },
    202,
  );
  assert.equal(pending.state, "pending");
  assert.equal(writes[0].base.title, "Lesson");
  assert.equal(writes[0].desired.title, "Piano lesson");
  const eventResponse = await fetch(`${origin}/api/calendar/events/${id}`);
  const localEvent = await eventResponse.json();
  assert.equal(localEvent.title, "Piano lesson");
  assert.equal(localEvent.apple_edit.state, "pending");
  assert.equal("base_json" in localEvent, false);

  saveSnapshot(db, "apple", choice, [event]);
  assert.equal(
    db.prepare("SELECT title FROM events WHERE id=?").get(id).title,
    "Piano lesson",
  );
  online = true;
  assert.equal((await post({ action: "retry" }, 200)).state, "sent");
  saveSnapshot(db, "apple", choice, [
    {
      ...event,
      title: "Piano lesson",
      start: "2026-03-01T11:00:00",
      end: "2026-03-01T12:00:00",
    },
  ]);
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM apple_event_edits").get().count,
    0,
  );
});

test("Apple event edit conflicts offer the remote version and recurring events stay read-only", async (t) => {
  const db = new DatabaseSync(":memory:");
  calendarApi(db);
  const choice = { ...calendar, provider: "apple", owner_id: "kyla" };
  const event = {
    id: "conflicting",
    title: "Lesson",
    description: null,
    zone,
    allDay: false,
    start: "2026-03-01T09:00:00",
    end: "2026-03-01T10:00:00",
    rule: null,
    exceptions: new Map(),
  };
  const recurring = {
    ...event,
    id: "series",
    title: "Weekly lesson",
    rule: "FREQ=WEEKLY",
  };
  const removed = { ...event, id: "missing", title: "Removed lesson" };
  saveSnapshot(db, "apple", choice, [event, recurring, removed]);
  const ids = Object.fromEntries(
    db
      .prepare("SELECT external_id,id FROM events")
      .all()
      .map((row) => [JSON.parse(row.external_id)[1], row.id]),
  );
  const remote = {
    title: "Changed in Apple",
    description: null,
    time_zone: zone,
    all_day: 0,
    starts_at: "2026-03-01T09:00:00",
    ends_at: "2026-03-01T10:00:00",
    rrule: null,
  };
  let attempts = 0;
  const editHandler = appleEventEdits(db, {
    read: (file) =>
      file === "apple.json"
        ? { username: "kyla@example.test", password: "not-a-real-secret" }
        : [choice],
    write: async (_credentials, _remoteId, uid) => {
      if (attempts++ === 0)
        throw new AppleEventConflictError("Changed in Apple", remote);
      if (uid === "missing")
        throw new AppleEventConflictError("Apple event no longer exists");
    },
  });
  const server = createServer(editHandler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  async function post(id, body) {
    return fetch(`${origin}/api/calendar/apple-events/${id}`, {
      method: "POST",
      headers: {
        Origin: origin,
        "X-Board-Action": "apple-edit",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }
  const conflictResponse = await post(ids.conflicting, {
    action: "save",
    title: "My edit",
    starts_at: "2026-03-01T11:00:00",
    ends_at: "2026-03-01T12:00:00",
  });
  assert.equal(conflictResponse.status, 409);
  const conflict = await conflictResponse.json();
  assert.equal(conflict.state, "conflict");
  assert.deepEqual(conflict.remote, remote);
  assert.equal(
    (await post(ids.conflicting, { action: "keep-mine" })).status,
    200,
  );
  assert.equal(attempts, 2);

  const recurringResponse = await post(ids.series, {
    action: "save",
    title: "Changed series",
    starts_at: "2026-03-01T11:00:00",
    ends_at: "2026-03-01T12:00:00",
  });
  assert.equal(recurringResponse.status, 409);
  assert.match((await recurringResponse.json()).error, /Recurring/);
  assert.equal(attempts, 2);

  const missingResponse = await post(ids.missing, {
    action: "save",
    title: "Edit deleted event",
    starts_at: "2026-03-01T11:00:00",
    ends_at: "2026-03-01T12:00:00",
  });
  assert.equal(missingResponse.status, 409);
  assert.equal((await missingResponse.json()).remote, null);
  assert.equal((await post(ids.missing, { action: "use-apple" })).status, 200);
  assert.equal(
    db
      .prepare("SELECT count(*) AS count FROM events WHERE id=?")
      .get(ids.missing).count,
    0,
  );
  assert.equal(attempts, 3);
});

test("sync runner reports per-calendar results and imports successes", async (t) => {
  const configDir = mkdtempSync(join(tmpdir(), "family-calendar-sync-"));
  t.after(() => rmSync(configDir, { recursive: true, force: true }));
  writeFileSync(
    join(configDir, "calendars.json"),
    JSON.stringify([
      {
        provider: "apple",
        id: "ready",
        name: "Ready",
        zone,
        owner_id: "kyla",
      },
      {
        provider: "apple",
        id: "broken",
        name: "Broken",
        zone,
      },
    ]),
    { mode: 0o600 },
  );
  const db = new DatabaseSync(":memory:");
  calendarApi(db);
  const report = await syncSelectedCalendars(db, {
    configDir,
    discoverProvider: async () => [
      {
        id: "ready",
        name: "Ready",
        load: async () => [
          {
            id: "event-1",
            title: "Lesson",
            description: null,
            zone,
            allDay: true,
            start: "2026-03-01",
            end: "2026-03-02",
            rule: null,
            exceptions: new Map(),
          },
        ],
      },
      {
        id: "broken",
        name: "Broken",
        load: async () => {
          throw Error("Provider unavailable");
        },
      },
    ],
  });
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.results.map(({ name, ok }) => ({ name, ok })),
    [
      { name: "Ready", ok: true },
      { name: "Broken", ok: false },
    ],
  );
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM events").get().count,
    1,
  );
  db.close();
});
test("atomic provider refresh preserves IDs, local data and other calendars", () => {
  const db = new DatabaseSync(":memory:");
  calendarApi(db);
  db.exec(
    "INSERT INTO calendars(name,time_zone) VALUES('Local','UTC'); INSERT INTO events(calendar_id,title,time_zone,starts_at,ends_at,all_day) VALUES(1,'Local','UTC','2026-01-01','2026-01-02',1)",
  );
  const sync = (items) =>
    saveSnapshot(db, "google", calendar, googleEvents(items, zone));
  sync([meeting, holiday]);
  saveSnapshot(db, "apple", calendar, appleEvents([{ data: ics }], zone));
  const id = db.prepare("SELECT id FROM events WHERE title='Lesson'").get().id;
  sync([{ ...meeting, summary: "New" }]);
  assert.equal(
    db.prepare("SELECT title FROM events WHERE id=?").get(id).title,
    "New",
  );
  const [row] = googleEvents([meeting], zone);
  assert.throws(
    () => saveSnapshot(db, "google", calendar, [row, row]),
    /duplicate/,
  );
  assert.deepEqual(
    db
      .prepare("SELECT title FROM events ORDER BY id")
      .all()
      .map((r) => r.title),
    ["Local", "New", "Practice"],
  );
  assert.equal(
    db.prepare("SELECT count(*) n FROM recurrence_exceptions").get().n,
    2,
  );
  db.close();
});

test("handwriting uses a local vision model and never handles Apple credentials", async () => {
  const draft = await recognize("sample", async (url, options) => {
    assert.ok(url.startsWith("http://127.0.0.1:11434/"));
    if (url.endsWith("tags"))
      return Response.json({
        models: [{ name: "remote-cloud" }, { name: "small" }],
      });
    const body = JSON.parse(options.body);
    assert.equal(body.model, "small");
    if (url.endsWith("show"))
      return Response.json({ capabilities: ["vision"] });
    assert.deepEqual(body.images, ["sample"]);
    return Response.json({
      response: JSON.stringify({
        title: "Piano",
        start: "12:00",
        end: "25:77",
      }),
    });
  });
  assert.deepEqual(draft, { title: "Piano", start: "12:00", end: "" });
});

test("confirmed ink survives offline, retries with create-only CalDAV and reconciles on import", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "handwriting-"));
  const file = join(dir, "board.sqlite");
  let db = new DatabaseSync(file);
  calendarApi(db);
  db.exec(
    `INSERT INTO layers VALUES ('2026-12-27','[{"color":"white","id":"a"},{"color":"pink","id":"b"},{"color":"yellow","id":"c"}]')`,
  );
  const choice = {
    provider: "apple",
    id: "/home/family/",
    name: "Family",
    zone,
    owner_id: "kyla",
  };
  saveSnapshot(db, "apple", choice, []);
  const writes = [];
  let offline = true;
  const options = {
    read: (key) =>
      key === "apple.json"
        ? { username: "demo", password: "test-secret" }
        : [choice],
    write: (credentials, remote, uid, body) =>
      createAppleEvent(credentials, remote, uid, body, async (target, opts) => {
        if (opts.method !== "PUT") return mock(target, opts);
        assert.equal(
          target.href,
          "https://caldav.icloud.com/home/family/" + uid + ".ics",
        );
        assert.equal(opts.headers["If-None-Match"], "*");
        writes.push({ body, uid });
        if (offline) throw Error("offline");
        return new Response(null, { status: 201 });
      }),
  };
  let handler = handwritingApi(db, options);
  const server = createServer((req, res) => handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const date = "2026-12-27";
  async function post(fields, status = 200, from = origin) {
    const res = await fetch(origin + "/api/calendar/handwriting", {
      method: "POST",
      headers: {
        Origin: from,
        "X-Board-Action": "handwriting",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ date, ...fields }),
    });
    assert.equal(res.status, status);
    const data = await res.json();
    assert.doesNotMatch(JSON.stringify(data), /test-secret/);
    return data;
  }
  const event = {
    action: "save",
    stroke_ids: ["a"],
    link: true,
    title: "Piano, class",
    calendar_id: 1,
    start: "09:00",
    end: "10:00",
  };
  await post(event, 403, "https://elsewhere.example");
  await post({ ...event, end: "07:00" }, 400);
  await post({ ...event, calendar_id: 2 }, 400);
  assert.equal(writes.length, 0);
  const result = await post(event, 202);
  assert.equal(result.sent, false);
  saveSnapshot(db, "apple", choice, []);
  db.close();
  db = new DatabaseSync(file);
  calendarApi(db);
  handler = handwritingApi(db, options);
  const { pending } = await post({ action: "options" });
  assert.equal(pending[0].id, result.id);
  offline = false;
  const retry = await post({ action: "retry", id: result.id, calendar_id: 1 });
  assert.ok(retry.sent);
  assert.equal(writes[0].uid, writes[1].uid);
  assert.match(writes[1].body, /DTSTART:20261227T140000Z/);
  assert.equal((await post(event)).id, result.id);
  assert.equal(writes.length, 2);
  saveSnapshot(db, "apple", choice, []);
  const rows = appleEvents([{ data: writes[1].body }], zone);
  saveSnapshot(db, "apple", choice, rows);
  assert.equal(db.prepare("SELECT count(*) n FROM events").get().n, 1);
  assert.equal(
    db.prepare("SELECT state FROM handwritten_events").get().state,
    "synced",
  );
  await post({ ...event, title: "Duplicate link" }, 409);
  await post({ ...event, stroke_ids: ["missing"] }, 409);
  await post({ ...event, stroke_ids: [] }, 400);
  await post({
    ...event,
    stroke_ids: ["b"],
    start: "",
    end: "",
    title: "Day off",
  });
  await post({
    ...event,
    stroke_ids: ["c"],
    title: "Independent",
    link: false,
  });
  const ink = () => db.prepare("SELECT strokes FROM layers").get().strokes;
  const original = ink();
  const remaining = () => JSON.parse(ink()).map((s) => s.id);
  saveSnapshot(db, "apple", choice, []);
  assert.deepEqual(remaining(), ["b", "c"]);
  db.prepare("INSERT OR REPLACE INTO layers VALUES(?,?)").run(
    "2026-12-27",
    original,
  );
  assert.deepEqual(remaining(), ["b", "c"]);
  db.exec("DELETE FROM events");
  assert.deepEqual(remaining(), ["c"]);
  db.exec(`INSERT INTO events(calendar_id,title,source,external_id,time_zone,all_day,starts_at,ends_at)
    VALUES(1,'Day off','apple','existing','UTC',1,'2026-12-27','2026-12-28')`);
  const board = () =>
    context(db, { people: [], timezone: "UTC", days: 1, boardStart: date });
  assert.equal(board()[date][0].title, "Day off");
  const { existing } = await post({ action: "options" });
  const link = { action: "link", ...existing[0], stroke_ids: ["c"] };
  const count = writes.length;
  await post({ ...link, date: "2026-12-28" }, 409);
  await post({ ...link, title: "Changed" }, 409);
  await post(link);
  await post(link, 409);
  assert.equal(writes.length, count);
  assert.deepEqual(board(), {});
  assert.deepEqual(remaining(), ["c"]);
  assert.equal(db.prepare("SELECT count(*) n FROM events").get().n, 1);
  db.exec("DELETE FROM events");
  assert.deepEqual(remaining(), []);
  assert.match(writes[2].body, /DTEND;VALUE=DATE:20261228/);
  assert.equal(db.prepare("SELECT count(*) n FROM layers").get().n, 1);
});

test("a lost iCloud response is confirmed only for a matching UID", async () => {
  const uid = "board-" + "a".repeat(64);
  const credentials = { username: "demo", password: "test" };
  function send(existing) {
    return createAppleEvent(
      credentials,
      "/home/family/",
      uid,
      "fixture",
      async (url, opts) => {
        if (opts.method === "PUT") return new Response(null, { status: 412 });
        if (opts.method === "GET" && url.pathname.endsWith(".ics"))
          return new Response(ics.replaceAll("UID:same", "UID:" + existing));
        return mock(url, opts);
      },
    );
  }
  await send(uid);
  await assert.rejects(send("unrelated"));
});

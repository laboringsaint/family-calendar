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
  appleEvents,
  appleTimeZone,
  googleEvents,
} from "./providers.mjs";
import { saveSnapshot } from "./import-store.mjs";
import { syncSelectedCalendars } from "./sync.mjs";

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
test("iCloud CalDAV discovery and event REPORT only issue reads", async () => {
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
  assert.equal(db.prepare("SELECT count(*) AS count FROM events").get().count, 2);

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

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = "http://127.0.0.1:4199/api";
async function request(path, status = 200, data, method = "POST") {
  const response = await fetch(
    base + "/calendar/" + path,
    data === undefined
      ? {}
      : {
          method,
          headers: { "Content-Type": "application/json" },
          body: typeof data === "string" ? data : JSON.stringify(data),
        },
  );
  const content = await response.text();
  assert.equal(response.status, status, content);
  const value = JSON.parse(content);
  if (status >= 400) assert.ok(value.error);
  return value;
}
async function fixture(t, existing = false) {
  const dir = mkdtempSync(join(tmpdir(), "family-events-"));
  const file = join(dir, "board.sqlite");
  const ink = '[ { "color": "mint", "points": [[0,1]] } ]';
  if (existing) {
    const seed = new DatabaseSync(file);
    seed.exec(
      "CREATE TABLE layers(id TEXT PRIMARY KEY, strokes TEXT NOT NULL)",
    );
    seed.prepare("INSERT INTO layers VALUES (?,?)").run("upcoming", ink);
    seed.close();
  }
  let child;
  async function start() {
    child = spawn(process.execPath, ["server.mjs"], {
      env: { ...process.env, DB_PATH: file, PORT: "4199" },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const [chunk] = await once(child.stdout, "data", {
      signal: AbortSignal.timeout(5000),
    });
    assert.match(chunk.toString(), /Chalkboard ready/);
  }
  async function stop() {
    if (child?.exitCode === null && !child.signalCode) {
      child.kill();
      await once(child, "exit");
    }
  }
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  });
  await start();
  function inspect(sql, ...params) {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return db.prepare(sql).all(...params);
    } finally {
      db.close();
    }
  }
  function checkInk() {
    assert.equal(
      inspect("SELECT strokes FROM layers WHERE id=?", "upcoming")[0].strokes,
      ink,
    );
  }
  return {
    file,
    inspect,
    checkInk,
    restart: async () => {
      await stop();
      await start();
    },
  };
}
const family = {
  name: "Family",
  time_zone: "America/New_York",
  owner_id: "person-1",
};
const timed = {
  calendar_id: 1,
  title: "Kyla's lesson",
  starts_at: "2026-03-07T09:00:00",
  ends_at: "2026-03-07T10:00:00",
};
const range = "events?from=2026-03-07&to=2026-03-08";
test("new database, calendar ownership, local date boundaries and external identities", async (t) => {
  const { inspect } = await fixture(t);
  assert.deepEqual(await request("calendars"), []);
  assert.deepEqual(await request("calendars", 201, family), {
    id: 1,
    ...family,
  });
  await request("calendars", 201, { name: "School", time_zone: "UTC" });
  const a = await request("events", 201, timed);
  assert.equal(a.time_zone, family.time_zone);
  assert.equal(a.source, "local");
  assert.equal(a.external_id, null);
  await request("events", 201, {
    ...timed,
    starts_at: "2026-03-06T23:00:00",
    ends_at: "2026-03-07T00:00:00",
  });
  const b = await request("events", 201, {
    calendar_id: 2,
    title: "Trip",
    all_day: true,
    starts_at: "2026-03-06",
    ends_at: "2026-03-08",
  });
  assert.equal(b.time_zone, "UTC");
  assert.deepEqual(await request(range), [b, a]);
  assert.deepEqual(await request(range + "&calendar_id=1"), [a]);
  assert.deepEqual(await request("events?from=2026-03-08&to=2026-03-09"), []);
  const updated = await request(
    "events/" + a.id,
    200,
    { title: "Practice", description: "Bring chalk", external_id: "a" },
    "PATCH",
  );
  assert.deepEqual(await request(range + "&calendar_id=1"), [updated]);
  await request("events", 409, { ...timed, external_id: "a", calendar_id: 2 });
  await request("events", 201, { ...timed, external_id: "a", source: "other" });
  assert.deepEqual(inspect("PRAGMA foreign_key_check"), []);
});
test("existing ink, recurrence candidates, exceptions and restart", async (t) => {
  const { checkInk, file, restart, inspect } = await fixture(t, true);
  checkInk();
  const layers = async () => (await fetch(base)).json();
  const old = await layers();
  await request("calendars", 201, family);
  const series = await request("events", 201, {
    ...timed,
    rrule: "FREQ=WEEKLY;INTERVAL=1;COUNT=5",
  });
  const db = new DatabaseSync(file);
  try {
    const exception = db.prepare(
      "INSERT INTO recurrence_exceptions(event_id,original_start,cancelled,starts_at,ends_at) VALUES (?,?,?,?,?)",
    );
    exception.run(series.id, "2026-03-14T09:00:00", 1, null, null);
    assert.throws(
      () => exception.run(series.id, "2026-03-14T09:00:00", 1, null, null),
      /UNIQUE/,
    );
    exception.run(
      series.id,
      "2026-03-21T09:00:00",
      0,
      "2026-03-01T11:00:00",
      "2026-03-01T12:00:00",
    );
  } finally {
    db.close();
  }
  const later = "events?from=2026-03-14&to=2026-03-15";
  const result = await request(later);
  assert.equal(result[0].exceptions.length, 2);
  assert.equal(result[0].starts_at, timed.starts_at);
  assert.deepEqual(
    await request("events?from=2026-03-01&to=2026-03-02"),
    result,
  );
  await request("events/" + series.id, 409, { rrule: null }, "PATCH");
  await request("events/" + series.id, 200, { title: "Class" }, "PATCH");
  assert.equal(inspect("SELECT count(*) AS n FROM events")[0].n, 1);
  await restart();
  assert.deepEqual(await request(later), [{ ...result[0], title: "Class" }]);
  assert.deepEqual(await layers(), old);
  checkInk();
});
test("invalid requests do not write events", async (t) => {
  await fixture(t);
  await request("calendars", 400, { ...family, time_zone: "Unknown/Zone" });
  await request("calendars", 201, family);
  for (const bad of [
    { calendar_id: 99 },
    { title: " " },
    { ends_at: timed.starts_at },
    { starts_at: "2026-02-30T09:00:00" },
    { all_day: true },
    { time_zone: "+03:00" },
    { source: "" },
    { rrule: "FREQ=DAILY;COUNT=0" },
    { rrule: "FREQ=INVALID" },
    { extra: 1 },
  ]) {
    await request("events", 400, { ...timed, ...bad });
  }
  await request("events", 400, "{");
  await request("events/999", 404, { title: "Missing" }, "PATCH");
  await request("events?from=2026-03-07&to=2026-03-07", 400);
  await request(range + "&calendar_id=1%20OR%201", 400);
  assert.deepEqual(await request(range), []);
});

test("provider calendars cannot be modified using local event routes", async (t) => {
  const { file } = await fixture(t);
  await request("calendars", 201, family);
  const item = await request("events", 201, timed);
  const db = new DatabaseSync(file);
  try {
    db.prepare("INSERT INTO calendar_imports VALUES(?,?,?,?)").run(
      1,
      "google",
      "test",
      new Date().toISOString(),
    );
  } finally {
    db.close();
  }
  await request("events", 403, timed);
  await request("events/" + item.id, 403, { title: "Edit" }, "PATCH");
  assert.deepEqual(await request(range), [item]);
});

test("calendar sync endpoint requires POST and a same-origin action header", async (t) => {
  await fixture(t);
  const url = "http://127.0.0.1:4199/api/calendar/sync";
  const method = await fetch(url);
  assert.equal(method.status, 405);
  assert.deepEqual(await method.json(), { error: "Use POST" });

  const denied = await fetch(url, {
    method: "POST",
    headers: {
      Origin: "https://example.com",
      "x-board-action": "sync",
    },
  });
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: "Forbidden" });
});

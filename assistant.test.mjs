import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { context } from "./assistant-context.mjs";

function seed(file) {
  const db = new DatabaseSync(file);
  db.exec(readFileSync("calendar.sql", "utf8"));
  db.exec(`INSERT INTO calendars VALUES(1,'Family',NULL,'America/New_York'),(2,'Kyla','kyla','America/New_York'),(3,'Other','isaac','UTC');
 INSERT INTO events(calendar_id,title,time_zone,all_day,starts_at,ends_at,rrule) VALUES
 (1,'Break','America/New_York',1,'2026-03-05','2026-03-09',NULL),
 (2,'Piano','America/New_York',0,'2026-03-01T09:00:00','2026-03-01T10:00:00','FREQ=WEEKLY;COUNT=4'),
 (3,'Trip','UTC',0,'2026-03-08T09:00:00','2026-03-08T10:00:00',NULL),
 (1,'Call','UTC',0,'2026-03-09T01:30:00','2026-03-09T02:00:00',NULL);
 INSERT INTO recurrence_exceptions(event_id,original_start,cancelled) VALUES(2,'2026-03-15T09:00:00',1);
 INSERT INTO recurrence_exceptions(event_id,original_start,cancelled,title,starts_at,ends_at) VALUES(2,'2026-03-22T09:00:00',0,'Moved','2026-03-06T13:00:00','2026-03-06T14:00:00');`);
  return db;
}

test("board hides only the event linked to a note on that tile", () => {
  const db = seed(":memory:");
  db.exec(`INSERT INTO event_ink VALUES('2026-03-08','stroke-a',1);
    INSERT INTO handwritten_events VALUES(4,'2026-03-08','unlinked','sent');`);
  const options = { people: [], timezone: "America/New_York", days: 10 };
  const board = context(db, { ...options, boardStart: "2026-03-01" });
  assert.deepEqual(board["2026-03-05"].map(e => e.title), ["Break"]);
  assert.ok(board["2026-03-08"].some(e => e.title === "Call"));
  assert.ok(!board["2026-03-08"].some(e => e.title === "Break"));
  const assistant = context(db, options, Date.parse("2026-03-08T12:00:00Z"));
  assert.ok(assistant.events.some(e => e.title === "Break"));
  db.close();
});

test("context filters owners, applies exceptions, preserves local time and stable revisions", () => {
  const db = seed(":memory:");
  const options = {
    people: [
      { id: "kyla", calendar_ids: [] },
      { id: "isaac", calendar_ids: [] },
    ],
    timezone: "America/New_York",
    person: "kyla",
    days: 30,
  };
  const now = Date.parse("2026-03-01T12:00:00Z");
  const result = context(db, options, now);
  assert.deepEqual(
    result.events.map((e) => e.start),
    [
      "2026-03-01T09:00:00-05:00",
      "2026-03-05",
      "2026-03-06T13:00:00-05:00",
      "2026-03-08T09:00:00-04:00",
      "2026-03-09T01:30:00+00:00",
    ],
  );
  assert.equal(result.events[1].end, "2026-03-09");
  assert.equal(result.events[2].title, "Moved");
  assert.equal(result.revision, context(db, options, now + 1000).revision);
  assert.equal(context(db, { ...options, person: null }, now).events.length, 6);
  assert.equal(context(db, { ...options, days: 8 }, now).events.length, 5);
  db.exec("UPDATE events SET title='Holiday' WHERE id=1");
  assert.notEqual(result.revision, context(db, options, now).revision);
  db.close();
});

test("local proxy, SSE recovery, always-on display, passive queue and chat", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chuchote-"));
  const file = join(dir, "test.sqlite"),
    config = join(dir, "assistant.json");
  seed(file).close();
  let stream,
    chat,
    transcriptionBytes,
    polls = 0;
  const kyla = {
    present: true,
    people: [{ person_id: "kyla" }],
    unknown_count: 0,
  };
  const absent = { present: false, people: [], unknown_count: 0 };
  const mock = createServer(async (req, res) => {
    if (req.url === "/api/v1/events") {
      stream = res;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(": ready\n\n");
    } else if (req.url === "/api/v1/presence") {
      polls++;
      res.end(JSON.stringify(kyla));
    } else if (req.url === "/api/v1/chat") {
      let body = "";
      for await (const part of req) body += part;
      chat = JSON.parse(body);
      res.end(
        JSON.stringify({
          conversation_id: chat.conversation_id,
          text: "<em>Two events</em>",
        }),
      );
    } else if (req.url === "/api/v1/transcribe") {
      const parts = [];
      for await (const part of req) parts.push(part);
      transcriptionBytes = Buffer.concat(parts);
      res.end(JSON.stringify({ text: "Tomorrow?" }));
    } else res.end('{"status":"ok","camera_available":true}');
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  writeFileSync(
    config,
    JSON.stringify({
      address: "http://127.0.0.1:" + mock.address().port,
      timeoutMs: 600,
      durationMs: 550,
      minMs: 100,
      fadeInMs: 10,
      fadeOutMs: 50,
    }),
  );
  const sounds = join(dir, "played");
  writeFileSync(join(dir, "paplay"), '#!/bin/sh\necho "$*" >> "$PLAY_LOG"\n', {
    mode: 0o700,
  });
  const server = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      PATH: dir + ":" + process.env.PATH,
      PLAY_LOG: sounds,
      DB_PATH: file,
      PORT: "4196",
      ASSISTANT_CONFIG: config,
      NODE_ENV: "development",
      CHUCHOTE_SIMULATOR: "1",
    },
  });
  let browser;
  t.after(async () => {
    await browser?.close();
    server.kill();
    stream?.end();
    mock.closeAllConnections();
    mock.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await once(server.stdout, "data");
  const url = "http://127.0.0.1:4196/";
  const path = url + "api/v1/assistant/context";
  assert.equal(
    (await (await fetch(url + "api/v1/assistant/settings")).json()).standby,
    false,
  );
  assert.equal(
    (await fetch(url + "api/v1/assistant/sound", { method: "POST" })).status,
    403,
  );
  assert.equal((await fetch(path + "?days=-1")).status, 400);
  assert.equal((await fetch(path, { method: "POST" })).status, 405);
  assert.equal(
    (await (await fetch(path + "?person_id=kyla")).json()).people[0].id,
    "kyla",
  );
  assert.equal(
    (await fetch(url + "api/v1/assistant/display", { method: "POST" })).status,
    403,
  );
  browser = await chromium.launch(
    process.env.CHROME_EXECUTABLE
      ? { executablePath: process.env.CHROME_EXECUTABLE }
      : { channel: "chrome" },
  );
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    hasTouch: true,
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
      },
    });
    class FakeMediaRecorder {
      static isTypeSupported(type) {
        return type === "audio/webm;codecs=opus";
      }
      state = "inactive";
      mimeType;
      ondataavailable;
      onerror;
      onstop;
      constructor(_stream, options) {
        this.mimeType = options.mimeType;
      }
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({
          data: new Blob(["fake audio"], { type: this.mimeType }),
        });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: FakeMediaRecorder,
    });
  });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url + "?assistant");
  const debug = page.locator(".assistant-debug");
  await debug.filter({ hasText: "Kyla" }).waitFor();
  function event(name, data) {
    stream.write("event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n");
  }
  function notice(id, type = "greeting", age = 0) {
    event("message.created", {
      id,
      type,
      text: id,
      created_at: new Date(Date.now() - age).toISOString(),
    });
  }
  stream.write("event: message.created\ndata: bad\n\n");
  notice("old", "greeting", 80000);
  notice("hello");
  notice("hello");
  notice("last");
  notice("urgent", "reminder");
  const bubble = page.locator(".greeting");
  await bubble.filter({ hasText: "hello" }).waitFor();
  assert.equal(
    await bubble.evaluate((e) => getComputedStyle(e).pointerEvents),
    "none",
  );
  await bubble.filter({ hasText: "urgent" }).waitFor();
  await bubble.filter({ hasText: "last" }).waitFor();
  await bubble.waitFor({ state: "detached" });
  const played = () => readFileSync(sounds, "utf8").trim().split("\n");
  assert.deepEqual(
    played(),
    Array(3).fill(
      "--volume=29491 /usr/share/sounds/freedesktop/stereo/message.oga",
    ),
  );
  const tap = (name) => page.getByRole("button", { name, exact: true }).tap();
  await tap("Chat with Kiesha");
  assert.equal(await page.locator(".chat-compose input").count(), 0);
  await tap("Listen for dictation");
  await tap("Stop listening");
  await page.getByText("Tomorrow?", { exact: true }).waitFor();
  assert.equal(transcriptionBytes.toString(), "fake audio");
  await tap("Show keyboard");
  assert.equal(
    await page.getByLabel("Message Kiesha").inputValue(),
    "Tomorrow?",
  );
  await tap("Hide keyboard");
  await tap("Send message");
  await page.getByText("<em>Two events</em>").waitFor();
  assert.equal(await page.locator(".conversation em").count(), 0);
  assert.equal(chat.message, "Tomorrow?");
  assert.equal(chat.person_id, "kyla");
  await tap("New conversation");
  await tap("Show keyboard");
  for (const key of [
    "Shift",
    "H",
    "i",
    "Space",
    "123",
    "2",
    "3",
    "Backspace",
    "?",
  ])
    await tap(key);
  assert.equal(await page.getByLabel("Message Kiesha").inputValue(), "Hi 2?");
  await tap("Close Kiesha");
  event("presence.changed", absent);
  await debug.filter({ hasText: '"present": false' }).waitFor();
  await page.mouse.move(1000, 1030);
  await page.mouse.down();
  const mask = page.locator(".blackout");
  await page.waitForTimeout(850);
  assert.equal(await mask.count(), 0);
  await page.mouse.up();
  await page.touchscreen.tap(900, 600);
  await page.waitForTimeout(850);
  assert.equal(await mask.count(), 0);
  notice("welcome");
  await page.waitForTimeout(100);
  assert.equal(played().length, 4);
  event("person.arrived", kyla);
  await bubble.filter({ hasText: "welcome" }).waitFor();
  assert.equal(await mask.count(), 0);
  stream.end();
  await debug.filter({ hasText: "offline" }).waitFor();
  await debug.filter({ hasText: "Kyla" }).waitFor();
  assert.ok(polls >= 2);
  notice("welcome");
  await page.waitForTimeout(200);
  assert.equal(await bubble.count(), 0);
  assert.equal(played().length, 4);
  await page.setViewportSize({ width: 3840, height: 2160 });
  await page.goto(url + "?simulate");
  await tap("Family");
  await tap("Chat with Kiesha");
  assert.equal(await page.getByLabel("Speaking as").inputValue(), "");
  await tap("Show keyboard");
  for (const key of ["a", "n", "y", "o", "n", "e", "?"]) await tap(key);
  await tap("Hide keyboard");
  await tap("Send message");
  await page.getByText("<em>Two events</em>").waitFor();
  assert.equal(chat.person_id, undefined);
  assert.equal(chat.message, "anyone?");
  await page.getByLabel("Speaking as").selectOption("isaac");
  await tap("Listen for dictation");
  await tap("Stop listening");
  await page.getByText("Tomorrow?", { exact: true }).waitFor();
  await tap("Send message");
  await page.getByText("<em>Two events</em>").waitFor();
  assert.equal(chat.person_id, "isaac");
  await tap("Close Kiesha");
  await tap("Guest");
  await tap("Greeting");
  await bubble.filter({ hasText: "Good morning" }).waitFor();
  await tap("Offline");
  await debug.filter({ hasText: "offline" }).waitFor();
  assert.deepEqual(errors, []);
});

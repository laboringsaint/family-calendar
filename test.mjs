import { checkStickers } from "./sticker-check.mjs";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:4198",
  env = {
    ...process.env,
    PORT: "4198",
    DB_PATH: mkdtempSync(tmpdir() + "/chalk-") + "/test.sqlite",
  };
// Stand in for the Ubuntu desktop without opening a real account in tests.
const mockDir = env.DB_PATH.slice(0, env.DB_PATH.lastIndexOf("/"));
writeFileSync(
  mockDir + "/systemd-run",
  '#!/bin/sh\nprintf "%s\\n" "$@" > "$DB_PATH.launch"\n',
  { mode: 0o700 },
);
// Keep regression tests independent of the user's local service and monitor.
// Exercise the actual sync route without accessing a real Apple account.
env.HOME = mockDir;
const configDir = mockDir + "/.config/family-calendar";
mkdirSync(configDir, { recursive: true });
writeFileSync(
  configDir + "/calendars.json",
  JSON.stringify([{ provider: "apple", name: "Test iCloud", id: "/fixture/" }]),
  { mode: 0o600 },
);
env.ASSISTANT_CONFIG = mockDir + "/assistant.json";
writeFileSync(
  env.ASSISTANT_CONFIG,
  JSON.stringify({ address: "http://127.0.0.1:1", standby: false }),
);
env.PATH = mockDir + ":" + env.PATH;
let server, browser;
async function start() {
  server = spawn(process.execPath, ["server.mjs"], { env });
  await once(server.stdout, "data");
}
try {
  await start();
  const database = new DatabaseSync(env.DB_PATH);
  database.exec(`INSERT INTO calendars VALUES(1,'Home','kyla','America/New_York');
    INSERT INTO calendar_imports VALUES(1,'apple','/fixture/',datetime('now'));
    INSERT INTO events(calendar_id,title,source,time_zone,all_day,starts_at,ends_at,rrule) VALUES
    (1,'School break','apple','America/New_York',1,'2026-12-20','2026-12-22',NULL),
    (1,'Piano','apple','America/New_York',0,'2026-11-30T10:00:00','2026-11-30T11:00:00','FREQ=WEEKLY;COUNT=4'),
    (1,'Dental appointment with Dr. Freeman','apple','America/New_York',0,'2026-12-23T14:15:00','2026-12-23T15:00:00',NULL),
    (1,'Morning rehearsal at the community center','apple','America/New_York',0,'2026-12-24T08:00:00','2026-12-24T09:00:00',NULL),
    (1,'Lunch with Grandma and Grandpa downtown','apple','America/New_York',0,'2026-12-24T12:30:00','2026-12-24T14:00:00',NULL),
    (1,'Evening concert at school','apple','America/New_York',0,'2026-12-24T19:30:00','2026-12-24T21:00:00',NULL),
    (1,'Dinner','apple','UTC',0,'2026-12-22T00:00:00','2026-12-22T05:00:00',NULL);`);
  // A note created without automatic deletion has a date association only.
  database.exec(`INSERT INTO events(id,calendar_id,title,source,time_zone,all_day,starts_at,ends_at) VALUES
    (315,1,'Kyla Day Off','apple','America/New_York',1,'2027-01-15','2027-01-16'),
    (316,1,'Dentist','apple','America/New_York',1,'2027-01-15','2027-01-16');
    INSERT INTO handwritten_events VALUES(315,'2027-01-15','legacy','synced');
    INSERT INTO layers VALUES('2027-01-15','[{"color":"white","width":0.02,"points":[[0.2,0.6],[0.8,0.6]]}]');`);
  database.close();
  const legacy = [
    {
      color: "#fff",
      width: 0.008,
      points: [
        [0.4, 0.04],
        [0.4, 0.2],
      ],
    },
  ];
  await fetch(url + "/api/upcoming", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(legacy),
  });
  browser = await chromium.launch({ channel: "chrome" });
  for (const width of [1920, 3840]) {
    const page = await browser.newPage({
      viewport: { width, height: (width * 9) / 16 },
      hasTouch: true,
    });
    page.setDefaultTimeout(4000);
    await page.clock.install({ time: new Date(2026, 11, 21) });
    await page.goto(url + "?input");
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.waitForSelector(".now");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "/tmp/board" + width + ".png" });
    const board = page.locator(".board");
    assert.equal(await board.getAttribute("data-theme"), "Classic");
    for (const theme of ["Spring", "Summer", "Autumn", "Winter"]) {
      await page.getByRole("button", { name: "Choose theme" }).tap();
      if (theme === "Spring" && width === 1920)
        await page.screenshot({ path: "/tmp/theme-picker.png" });
      await page.getByRole("button", { name: theme, exact: true }).tap();
      assert.equal(await board.getAttribute("data-theme"), theme);
    }
    await click("Next month");
    assert.equal(await board.getAttribute("data-theme"), "Winter");
    await page.reload();
    await page.waitForSelector(".now");
    assert.equal(await board.getAttribute("data-theme"), "Winter");
    if (width === 1920)
      await page.screenshot({ path: "/tmp/winter-board.png" });
    await click("Choose theme");
    await click("Christmas");
    if (width === 1920) await page.screenshot({ path: "/tmp/xmas.png" });
    await click("Choose theme");
    await click("Kyla’s Bash");
    for (let i = 0; i < 6; i++) await click("Next month");
    assert.match(await page.locator("h1").innerText(), /June 2027/);
    assert.equal(await page.locator(".birthday").innerText(), "15");
    if (width === 1920) await page.screenshot({ path: "/tmp/june.png" });
    await click("Today");
    assert.equal(await page.locator(".birthday").count(), 0);
    await click("Choose theme");
    await click("Classic");
    assert.equal(await board.getAttribute("data-theme"), "Classic");
    assert.equal(await page.locator(".tile").count(), 35);
    assert.equal(await page.locator(".tile button").first().innerText(), "29");
    await checkCalendarSync(page);
    const launchUrl = url + "/api/desktop/chatgpt";
    assert.equal(
      (
        await fetch(launchUrl, {
          method: "POST",
          headers: {
            Origin: "https://example.org",
            "X-Board-Action": "launch",
          },
        })
      ).status,
      403,
    );
    const chat = page.getByRole("button", { name: "Start ChatGPT Voice" });
    const result = page.waitForResponse(launchUrl);
    await chat.tap();
    assert.equal((await result).status(), 204);
    assert.deepEqual(
      readFileSync(env.DB_PATH + ".launch", "utf8")
        .trim()
        .split("\n"),
      [
        "--user",
        "--collect",
        "--pipe",
        "--wait",
        "--property=RuntimeMaxSec=18s",
        "--",
        "/bin/bash",
        process.cwd() + "/start-voice.sh",
      ],
    );
    await click("Hide tools");
    await page.route(launchUrl, (route) => route.fulfill({ status: 503 }));
    await chat.tap();
    await page
      .getByRole("dialog", { name: "ChatGPT launch options" })
      .waitFor();
    assert.equal(
      await page.locator(".chat-help a").getAttribute("href"),
      "https://chatgpt.com/",
    );
    await click("Cancel");
    await page.unroute(launchUrl);
    await click("Show tools");
    await checkStickers(page, width);
    const id = "2026-12-21";
    const draw = async (selector) => {
      const {
        x,
        y,
        width: w,
        height: h,
      } = await page.locator(selector).boundingBox();
      await page.mouse.move(x + w * 0.2, y + h * 0.4);
      await page.mouse.down();
      await page.mouse.move(x + w * 0.7, y + h * 0.7, { steps: 6 });
      await page.mouse.up();
    };
    const data = async () => await (await fetch(url + "/api")).json();
    const count = (await data())[id]?.length || 0;
    const tile = page.getByRole("button", { name: "Edit " + id });
    // Click-only devices and changing selection without opening another date.
    const clickOnly = (button) => button.dispatchEvent("click", { detail: 1 });
    await tile.getByText("7:00pm").waitFor();
    assert.match(await tile.innerText(), /All day/);
    assert.match(await tile.innerText(), /10:00am/);
    const longTile = page.getByRole("button", { name: "Edit 2026-12-23" });
    await longTile.getByText("2:15pm").waitFor();
    assert.match(
      await longTile.innerText(),
      /Dental appointment with Dr. Freeman/,
    );
    assert.ok(
      await longTile
        .locator(".tile-content")
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight &&
            el.querySelector(".day-events > span").clientHeight >
              2 *
                parseFloat(
                  getComputedStyle(el.querySelector(".day-events")).lineHeight,
                ),
        ),
    );
    await longTile.screenshot({ path: "/tmp/typed-tile-" + width + ".png" });
    const busy = page.getByRole("button", { name: "Edit 2026-12-24" });
    const area = await busy.boundingBox();
    const swipe = await page.context().newCDPSession(page);
    for (const fraction of [0.92, 0.68, 0.42, 0.08, 0]) {
      await swipe.send("Input.dispatchTouchEvent", {
        type: !fraction
          ? "touchEnd"
          : fraction === 0.92
            ? "touchStart"
            : "touchMove",
        touchPoints: fraction
          ? [
              {
                x: area.x + area.width / 2,
                y: area.y + area.height * fraction,
                id: 1,
              },
            ]
          : [],
      });
    }
    await swipe.detach();
    await page.waitForFunction(() => {
      const list = document.querySelector(
        '[aria-label="Edit 2026-12-24"] .tile-content',
      );
      return (
        list.scrollTop > 0 &&
        list.scrollTop + list.clientHeight >= list.scrollHeight - 1
      );
    });
    assert.match(await busy.innerText(), /Evening concert at school/);
    assert.equal(await busy.getAttribute("aria-pressed"), "false");
    assert.equal(await page.locator(".detail").count(), 0);
    assert.match(await tile.innerText(), /School break/);
    assert.match(await tile.innerText(), /Piano/);
    assert.equal(
      await page.locator('[aria-label="Edit 2026-12-22"] .day-events').count(),
      0,
    );
    await clickOnly(tile);
    await tile.getByText("Tap to edit").waitFor();
    await clickOnly(page.getByRole("button", { name: "Edit 2026-12-22" }));
    assert.equal(await tile.getAttribute("aria-pressed"), "false");
    await clickOnly(tile);
    await clickOnly(tile);
    await page.locator(".day-agenda").getByText("7:00pm").waitFor();
    assert.match(await page.locator(".day-agenda").innerText(), /Dinner/);
    await click("Done");
    // Native touch events alone, with finger drift and a slower second tap.
    const fingerTap = async (distance) =>
      tile.evaluate((button, dx) => {
        const r = button.getBoundingClientRect();
        for (const type of ["touchstart", "touchmove", "touchend"]) {
          const point = new Touch({
            identifier: 9,
            target: button,
            clientX: r.left + 40 + (type === "touchstart" ? 0 : dx),
            clientY: r.top + 48,
          });
          button.dispatchEvent(
            new TouchEvent(type, {
              bubbles: true,
              touches: type === "touchend" ? [] : [point],
              changedTouches: [point],
            }),
          );
        }
      }, distance);
    await fingerTap(90);
    assert.equal(await tile.getAttribute("aria-pressed"), "false");
    await fingerTap(17);
    assert.equal(await page.locator(".detail").count(), 0);
    await page.waitForTimeout(900);
    await fingerTap(12);
    await click("Done");
    await draw(".tile:has(.now)");
    await tile.tap();
    await tile.getByText("Tap to edit").waitFor();
    assert.equal(await page.locator(".detail").count(), 0);
    await tile.tap();
    await page.waitForSelector(".detail");
    const marker = page.locator(".detail .day-number.now");
    assert.equal(await marker.innerText(), "21");
    const relativeBox = async (parent) => {
      const area = await parent.locator("canvas").boundingBox();
      const number = await parent.locator(".day-number").boundingBox();
      return [
        (number.x - area.x) / area.width,
        (number.y - area.y) / area.height,
        number.width / area.width,
        number.height / area.height,
      ];
    };
    const preview = await relativeBox(page.locator(".tile:has(.now)"));
    const enlarged = await relativeBox(page.locator(".detail"));
    preview.forEach((v, i) => assert.ok(Math.abs(v - enlarged[i]) < 0.01));
    assert.ok(
      await marker.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) ===
          el.parentElement.querySelector("canvas")
        );
      }),
    );
    assert.equal((await data())[id]?.length || 0, count);
    // A browser can expose Touch Events but only send touch pointers.
    await page.locator(".detail canvas").evaluate((c) => {
      const r = c.getBoundingClientRect();
      for (const [index, type] of [
        "pointerdown",
        "pointermove",
        "pointerup",
      ].entries()) {
        c.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 72,
            pointerType: "touch",
            clientX: r.left + 90,
            clientY: r.top + 50 + index * 20,
          }),
        );
      }
    });
    await page.waitForFunction(
      () => !Object.keys(localStorage).some((k) => k.startsWith("pending:")),
    );
    assert.equal((await data())[id].at(-1).points.length, 2);
    const endpoint = url + "/api/calendar/handwriting";
    let saves = 0;
    await page.route(endpoint, async (route) => {
      const body = route.request().postDataJSON();
      if (body.action === "options") return route.continue();
      if (body.action === "read") {
        assert.match(body.image, /^iVBOR/);
        return route.fulfill({
          json: { title: "Dentist", start: "14:00", end: "15:00" },
        });
      }
      assert.equal(body.action, "save");
      assert.ok(body.link && body.stroke_ids.length);
      assert.equal(body.title, "Dentist!");
      assert.equal(body.start, "14:15");
      assert.equal(body.date, id);
      assert.equal(body.calendar_id, 1);
      saves++;
      return route.fulfill({ json: { id: 42, sent: true } });
    });
    await click("Make event");
    const picker = page.locator(".note-picker canvas");
    const region = await picker.boundingBox();
    await page.mouse.move(region.x + 1, region.y + 1);
    await page.mouse.down();
    await page.mouse.move(
      region.x + region.width * 0.25,
      region.y + region.height * 0.25,
    );
    await page.mouse.up();
    await click("Review note");
    await page.locator(".review input[value=Dentist]").waitFor();
    assert.equal(saves, 0);
    await click("123");
    await click("!");
    await page.getByLabel("Start minutes").selectOption("15");
    await page.getByRole("button", { name: "Save to Apple" }).tap();
    await page.getByText("Saved to the board and Apple Calendar.").waitFor();
    assert.equal(saves, 1);
    await click("Back to handwriting");
    await page.unroute(endpoint);
    await draw(".detail canvas");
    await click("Done");
    assert.ok(
      await page.locator(".tile:has(.now) canvas").evaluate((c) =>
        c
          .getContext("2d")
          .getImageData(0, 0, c.width, c.height)
          .data.some((v) => v),
      ),
    );
    await click("Undo");
    await click("Redo");
    await click("Month overlay");
    await draw(".grid>canvas");
    await click("Month overlay");
    const hasInk = async (selector) =>
      page.locator(selector).evaluate((c) =>
        c
          .getContext("2d")
          .getImageData(0, 0, c.width, c.height)
          .data.some((v) => v),
      );
    for (const row of [0, 1])
      assert.ok(await hasInk("[data-layer=upcoming-" + row + "]"));
    for (const [panel, rows] of [
      ["upcoming", 20],
      ["emergency", 4],
    ]) {
      const lines = page
        .locator(".line")
        .filter({ has: page.locator("[data-layer^=" + panel + "]") });
      assert.equal(await lines.count(), rows);
      const target = lines.last().locator("button");
      await draw("[data-layer=" + panel + "-" + (rows - 1) + "]");
      await target.tap();
      assert.equal(await page.locator(".detail").count(), 0);
      await target.tap();
      await page.waitForSelector(".line-editor canvas");
      const box = await page.locator(".line-editor canvas").boundingBox();
      const row = await target.boundingBox();
      assert.ok(
        Math.abs(box.width / box.height - row.width / row.height) < 0.15,
      );
      await draw(".line-editor canvas");
      await click("Done");
      assert.ok(await hasInk("[data-layer=" + panel + "-" + (rows - 1) + "]"));
      assert.ok(
        !(await hasInk("[data-layer=" + panel + "-" + (rows - 2) + "]")),
      );
    }
    const rows = await page
      .locator("article:first-child .line")
      .evaluateAll((lines) =>
        lines.map((line) => line.getBoundingClientRect().toJSON()),
      );
    const paper = await page
      .locator("article:first-child .paper")
      .boundingBox();
    assert.equal(rows.length, 20);
    for (const row of rows) {
      assert.ok(row.height >= 44);
      assert.ok(
        row.top >= paper.y - 1 && row.bottom <= paper.y + paper.height + 1,
      );
      assert.ok(
        row.left >= paper.x - 1 && row.right <= paper.x + paper.width + 1,
      );
    }
    assert.equal(rows[0].top, rows[10].top);
    assert.ok(rows[9].right < rows[19].left);
    const session = await page.context().newCDPSession(page);
    await tile.dblclick();
    const { x, y } = await page.locator(".detail canvas").boundingBox();
    // Stationary taps can repeat for minutes on the infrared frame.
    for (let i = 0; i < 3; i++) {
      await page.clock.fastForward(59_000);
      await page.touchscreen.tap(x + 80, y + 80);
    }
    await page.clock.fastForward(4_000);
    await page.locator(".detail").waitFor({ state: "detached" });
    await tile.tap();
    await tile.tap();
    assert.equal(await page.locator(".detail").count(), 0);
    await page.clock.fastForward(2_100);
    await tile.tap();
    await page.clock.fastForward(2_000);
    await tile.tap();
    assert.equal(await page.locator(".detail").count(), 0);
    await tile.tap();
    await page.locator(".detail").waitFor();
    await page.clock.fastForward(120_000);
    for (const type of ["touchStart", "touchMove", "touchEnd"]) {
      await session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd"
            ? []
            : [1, 2].map((i) => ({
                x: x + i * 36,
                y: y + (type === "touchStart" ? 32 : 78),
                id: i,
              })),
      });
    }
    assert.match(await page.locator("output").innerText(), /touchmove/);
    await page.clock.fastForward(175_000);
    assert.equal(await page.locator(".detail").count(), 1);
    await page.mouse.move(x + 100, y + 100);
    await page.clock.fastForward(6_000);
    await page.locator(".detail").waitFor({ state: "detached" });
    await click("Next month");
    assert.match(await page.locator("h1").innerText(), /January/);
    const january = page.getByRole("button", { name: "Edit 2027-01-15" });
    await january.getByText("Dentist").waitFor();
    assert.doesNotMatch(await january.innerText(), /Kyla Day Off/);
    await january.dblclick();
    const agenda = page.locator(".day-agenda");
    await agenda.getByText("Dentist", { exact: false }).waitFor();
    assert.doesNotMatch(await agenda.innerText(), /Kyla Day Off/);
    assert.ok(await page.locator(".detail canvas").evaluate((canvas) =>
      canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height * 0.6, 1, 1).data[3] > 0
    ));
    await click("Done");
    await click("Today");
    await page.waitForFunction(
      () => !Object.keys(localStorage).some((k) => k.startsWith("pending:")),
    );
    const before = await data();
    assert.equal(before[id].length, count + 7);
    for (const stroke of before[id].slice(-2)) {
      assert.ok(stroke.points.length >= 2);
      assert.ok(stroke.points.at(-1)[1] > stroke.points[0][1]);
    }
    for (const k of ["month-2026-12", "upcoming-19", "emergency-3"])
      assert.ok(before[k].length);
    assert.deepEqual(before.upcoming, legacy);
    assert.equal(before["upcoming-19"].length, width === 1920 ? 1 : 2);
    assert.equal(before["emergency-3"].length, width === 1920 ? 1 : 2);
    await page.close();
    server.kill();
    await once(server, "exit");
    await start();
    assert.deepEqual(await data(), before);
    console.log(width, "passed");
  }
} finally {
  server?.kill();
  await browser?.close();
}

async function checkCalendarSync(page) {
  const path = "**/api/calendar/sync";
  const button = page.getByRole("button", { name: "Sync calendars" });
  const panel = page.locator(".sync-feedback");
  const status = panel.getByRole("status");
  const success = { provider: "Apple", name: "Home", ok: true, events: 1 };
  const failure = {
    provider: "Google",
    name: "School",
    ok: false,
    stage: "import",
    error: "Unavailable",
  };
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const requests = [];
  let reply = {
    status: 200,
    json: {
      ok: true,
      results: [success, { ...success, name: "Holidays", events: 0 }],
    },
  };
  await page.route(path, async (route) => {
    requests.push(route.request());
    await gate;
    if (!reply) return route.abort();
    await route.fulfill(reply);
  });
  await button.tap();
  await status.getByText("Syncing calendars…").waitFor({ state: "attached" });
  assert.ok(await button.isDisabled());
  assert.match(await button.innerText(), /Syncing/);
  release();
  await status.getByText("2 of 2 calendars synced").waitFor();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method(), "POST");
  assert.equal(requests[0].headers()["x-board-action"], "sync");
  assert.equal(requests[0].postData(), null);
  assert.match(await status.innerText(), /1 event imported/);
  assert.match(await status.innerText(), /0 events imported/);
  async function dismiss() {
    assert.ok(await button.isEnabled());
    await panel.getByRole("button", { name: "Dismiss sync results" }).tap();
    await panel.locator(".sync-title").waitFor({ state: "detached" });
  }
  await dismiss();
  reply = {
    status: 502,
    json: {
      ok: false,
      results: [
        success,
        failure,
        { ...failure, name: "Trips", stage: "discovery" },
      ],
    },
  };
  await button.tap();
  await status.getByText("1 of 3 calendars synced").waitFor();
  const summary = await status.innerText();
  for (const text of [
    "Apple · Home",
    "1 event imported",
    "Google · School",
    "Import failed — Unavailable",
    "Discovery failed — Unavailable",
  ])
    assert.ok(summary.includes(text));
  await dismiss();
  for (const [response, expected] of [
    [{ status: 409 }, "already running"],
    [{ status: 403 }, "Sync denied"],
    [{ status: 500, json: { error: "Missing settings" } }, "Missing settings"],
    [{ status: 503, body: "Unavailable" }, "HTTP 503"],
    [{ status: 200, json: { ok: false } }, "Couldn't confirm"],
    [null, "Check the connection"],
  ]) {
    reply = response;
    await button.tap();
    await status.getByText(expected).waitFor();
    await dismiss();
  }
  await page.unroute(path);
  const response = page.waitForResponse(url + "/api/calendar/sync");
  await button.tap();
  assert.equal((await response).status(), 502);
  await status.getByText("apple · Test iCloud").waitFor();
  assert.match(await status.innerText(), /Discovery failed/);
  await dismiss();
}

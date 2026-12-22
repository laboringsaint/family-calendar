import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:4198",
  env = {
    ...process.env,
    PORT: "4198",
    DB_PATH: mkdtempSync(tmpdir() + "/chalk-") + "/test.sqlite",
  };
let server, browser;
async function start() {
  server = spawn(process.execPath, ["server.mjs"], { env });
  await once(server.stdout, "data");
}
try {
  await start();
  browser = await chromium.launch({ channel: "chrome" });
  for (const width of [1920, 3840]) {
    const page = await browser.newPage({
      viewport: { width, height: (width * 9) / 16 },
      hasTouch: true,
    });
    page.setDefaultTimeout(4000);
    await page.clock.setFixedTime(new Date(2026, 11, 21));
    await page.goto(url + "?input");
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.waitForSelector(".now");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "/tmp/board" + width + ".png" });
    assert.equal(await page.locator(".tile").count(), 35);
    assert.equal(await page.locator(".tile button").first().innerText(), "29");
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
    await clickOnly(tile);
    await tile.getByText("Tap to edit").waitFor();
    await clickOnly(page.getByRole("button", { name: "Edit 2026-12-22" }));
    assert.equal(await tile.getAttribute("aria-pressed"), "false");
    await clickOnly(tile);
    await clickOnly(tile);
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
    await draw("[data-layer=upcoming]");
    await draw("[data-layer=emergency]");
    const session = await page.context().newCDPSession(page);
    await tile.dblclick();
    const { x, y } = await page.locator(".detail canvas").boundingBox();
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
    await click("Done");
    await click("Next month");
    assert.match(await page.locator("h1").innerText(), /January/);
    await click("Today");
    await page.waitForFunction(
      () => !Object.keys(localStorage).some((k) => k.startsWith("pending:")),
    );
    const before = await data();
    assert.equal(before[id].length, count + 4);
    for (const stroke of before[id].slice(-2)) {
      assert.ok(stroke.points.length >= 2);
      assert.ok(stroke.points.at(-1)[1] > stroke.points[0][1]);
    }
    for (const k of ["month-2026-12", "upcoming", "emergency"])
      assert.ok(before[k].length);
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

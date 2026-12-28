import assert from "node:assert/strict";
export async function checkStickers(page, width) {
  const height = (width * 9) / 16;
  const button = (name) => page.getByRole("button", { name, exact: true });
  const tap = async (name) => button(name).tap();
  const client = await page.context().newCDPSession(page);
  const drag = async (name, x, y) => {
    const rect = await button(name).boundingBox();
    const touch = (type, x, y) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
      });
    await touch(
      "touchStart",
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
    );
    await touch("touchMove", x * width, y * height);
    await touch("touchEnd");
  };
  const count = async (n) =>
    page.waitForFunction(
      (n) => document.querySelectorAll(".stamp:not(.ghost)").length === n,
      n,
    );
  await tap("Sticker basket");
  for (const name of [
    "Favorites",
    "Family",
    "Big days",
    "Holidays",
    "Everyday",
    "Trips & plans",
  ]) {
    await tap(name);
    if (name === "Family") {
      for (const person of [
        "Kyla",
        "Isaac",
        "Kaylyn",
        "Kami",
        "Amelia",
        "Gia",
        "Angel",
      ])
        assert.equal(
          await button("Place " + person)
            .locator("svg")
            .count(),
          1,
        );
      if (width === 1920)
        await page
          .locator(".basket")
          .screenshot({ path: "/tmp/family-basket.png" });
    }
    if (width === 1920)
      await page.screenshot({
        path: "/tmp/basket-" + name.split(" ")[0] + ".png",
      });
  }
  await drag("Place Flight", 0.3, 0.28);
  await count(1);
  await drag("Move Flight", 0.06, 0.06);
  assert.ok((await button("Move Flight").boundingBox()).x > width * 0.2);
  await drag("Move Flight", 0.84, 0.34);
  assert.ok((await button("Move Flight").boundingBox()).x > width * 0.8);
  await tap("Sticker basket");
  await tap("Place Disney vacation");
  await page.touchscreen.tap(width * 0.51, height * 0.46);
  await count(2);
  await tap("Sticker basket");
  await drag("Place Doctor", 0.5, 0.95);
  await count(2);
  await tap("Close basket");
  await tap("Next month");
  await count(0);
  await tap("Today");
  await count(2);
  await page.waitForFunction(() => !localStorage.getItem("stickers:2026-12"));
  await page.reload();
  await count(2);
  await drag("Move Flight", 0.5, 0.955);
  await count(1);
  await drag("Move Disney vacation", 0.5, 0.955);
  await count(0);
  await page.waitForFunction(() => !localStorage.getItem("stickers:2026-12"));
  await tap("Sticker basket");
  await tap("Family");
  await drag("Place Angel", 0.35, 0.4);
  await count(1);
  await drag("Move Angel", 0.5, 0.955);
  await count(0);
  await page.waitForFunction(() => !localStorage.getItem("stickers:2026-12"));
  await client.detach();
}

import { expect, test } from "@playwright/test";

const years = [2026, 2027, 2030, 2035, 2045];
for (const [width, height] of [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 390],
]) {
  test("Карта и безопасные области " + width, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const side = width > height ? 40 : 10;
    await page.addInitScript((margin) => {
      document.addEventListener("DOMContentLoaded", () => {
        const root = document.documentElement.style;
        root.setProperty("--inset-top", "32px");
        root.setProperty("--safe", "24px");
        root.setProperty("--inset-left", margin + "px");
        root.setProperty("--inset-right", margin + "px");
      });
    }, side);
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const top = await page.locator("header a").first().boundingBox();
    expect(top!.y).toBeGreaterThanOrEqual(32);
    expect(top!.x).toBeGreaterThanOrEqual(side);
    const map = page.getByRole("group", {
      name: "Пример визуализации жизненных траекторий",
    });
    const note = page.getByText("Первый анализ бесплатно");
    for (const branch of ["Смена профессии", "Своё дело"]) {
      await map.getByRole("button", { name: branch }).click();
      for (const year of years) {
        const node = map.getByRole("button", {
          name: new RegExp(String(year)),
        });
        await node.click();
        await expect(node).toHaveAttribute("aria-pressed", "true");
        const box = await node.boundingBox();
        expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
        const label = await node.locator("span").boundingBox();
        const above = await note.boundingBox();
        expect(label!.y).toBeGreaterThan(above!.y + above!.height);
        expect(label!.x).toBeGreaterThanOrEqual(side);
        expect(label!.x + label!.width).toBeLessThanOrEqual(width - side);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
      }
    }
    for (const path of ["/research", "/legal/privacy"]) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const first = await page
        .getByRole("link", { name: "ALTER by bostoncrew" })
        .boundingBox();
      expect(first!.y).toBeGreaterThanOrEqual(32);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (path === "/research") {
        const next = await page
          .getByRole("link", { name: "В приложение" })
          .boundingBox();
        expect(
          next!.x >= first!.x + first!.width + 10 ||
            next!.y >= first!.y + first!.height + 10,
        ).toBe(true);
      }
    }
    await page.route("**/api/v1/me", (r) =>
      r.fulfill({
        json: {
          analysis: "test",
          consent: true,
          channel: "web",
          purchases: [],
        },
      }),
    );
    await page.route("**/api/v1/analyses/test", (r) =>
      r.fulfill({ json: { status: "working", stage: "goals", result: null } }),
    );
    await page.goto("/app");
    const nav = page.getByRole("navigation", { name: "Личный кабинет" });
    await expect(nav).toBeVisible();
    for (const button of await nav.getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(height - 24);
      expect(box!.x).toBeGreaterThanOrEqual(side);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width - side);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

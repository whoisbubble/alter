import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";

const folder = resolve("../../.local/campaign/2027");
test.beforeAll(() => {
  execFileSync(process.execPath, ["../../infra/build-campaign.mjs"]);
});

test("Публичная страница считает время и сохраняет PNG без передачи ответов", async ({
  page,
}, info) => {
  const root = "https://bostoncrew.ru/2027/";
  const bad: string[] = [];
  const files = [
    "index.html",
    "style.css",
    "app.js",
    "logo.png",
    "Manrope.woff2",
    "ManropeCyr.woff2",
  ];
  await page.route("**/*", (route) => {
    const url = route.request().url();
    const file = url.slice(root.length) || "index.html";
    if (
      !url.startsWith(root) ||
      !files.includes(file) ||
      route.request().method() !== "GET"
    ) {
      bad.push(url);
      return route.abort();
    }
    return route.fulfill({ path: join(folder, file) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root);
  await expect(page.locator("#download")).toBeEnabled();
  await expect(
    page.getByRole("link", { name: /Получить свой разбор/ }),
  ).toHaveAttribute("href", "/app?start=1");
  await expect(page.locator("#hours")).toHaveText("104 ч");
  await page.screenshot({
    path: info.outputPath("campaign.png"),
    fullPage: true,
  });
  for (const width of [320, 360, 390, 430, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  const step = await page.locator("#first-step").innerText();
  await page.locator('[data-goal="art"]').click();
  await expect(page.locator("#first-step")).not.toHaveText(step);
  await page.locator("#pause").selectOption("4");
  await expect(page.locator("#hours")).toHaveText("96 ч");
  await page.locator('[data-minutes="30"]').click();
  await expect(page.locator("#hours")).toHaveText("24 ч");
  const download = page.waitForEvent("download");
  await page.locator("#download").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("alter-2027.png");
  const path = info.outputPath("campaign-share.png");
  await file.saveAs(path);
  const bytes = await readFile(path);
  const meta = await sharp(bytes).metadata();
  expect(meta).toMatchObject({ width: 1080, height: 1920, format: "png" });
  await sharp(bytes).resize(350).png().toFile(info.outputPath("proof.png"));
  expect(bad).toEqual([]);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
});

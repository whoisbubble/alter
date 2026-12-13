import { test, expect, type Page } from "@playwright/test";
import { resolve } from "node:path";
import sharp from "sharp";
import { describe } from "../lib/appearance";

const file = resolve("public/art/portrait.webp");

async function open(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/v1/me", (route) =>
    route.fulfill({
      json: {
        analysis: "photo-preview",
        consent: true,
        channel: "web",
        purchases: [],
      },
    }),
  );
  await page.route("**/api/v1/analyses/photo-preview", (route) =>
    route.fulfill({
      json: { status: "working", stage: "profile", result: null },
    }),
  );
  await page.goto("/app");
  await page.getByRole("button", { name: "Профиль", exact: true }).click();
  await page.getByText("Подобрать оформление по фото", { exact: true }).click();
  const panel = page.getByRole("region", { name: "Разбор внешности" });
  const input = panel.locator("input[type=file]");
  const analyse = panel.getByRole("button", { name: "Разобрать моё фото" });
  return { panel, input, analyse };
}

test("Локальная примерка требует отдельного действия и не передаёт снимок", async ({
  page,
}, info) => {
  const requests: string[] = [];
  const unexpected: string[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/appearance/")) requests.push(url.pathname);
    if (
      url.protocol.startsWith("http") &&
      ((url.origin !== new URL(page.url()).origin &&
        page.url() !== "about:blank") ||
        (r.method() !== "GET" && !url.pathname.startsWith("/__nextjs")))
    )
      unexpected.push(r.method() + " " + url.origin + url.pathname);
  });
  const { panel, input, analyse } = await open(page);
  await expect(panel.getByRole("img")).toHaveCount(0);
  await input.setInputFiles(file);
  await expect(analyse).toBeVisible();
  expect(requests).toEqual([]);
  await analyse.click();
  const ready = panel.getByRole("heading", { name: "Что видно на фото" });
  await expect(ready).toBeVisible({ timeout: 30000 });
  expect(requests).toContain("/appearance/face_landmarker.task");
  expect(requests).toContain("/appearance/runtime/vision_wasm_internal.wasm");
  expect(unexpected).toEqual([]);
  await expect(panel.getByRole("status")).toContainText("скул");
  await expect(panel.getByRole("status")).toContainText("бров");
  await expect(panel.locator("canvas:visible")).toHaveCount(1);
  for (const width of [320, 360, 375, 390, 430, 768, 1024]) {
    await page.setViewportSize({ width, height: width === 768 ? 375 : 844 });
    expect(
      await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBe(true);
    if (width === 390)
      await panel.screenshot({ path: info.outputPath("appearance.png") });
  }
  await panel.getByRole("button", { name: "Без очков" }).click();
  await expect(panel.locator("canvas:visible")).toHaveCount(0);
  await panel.getByRole("button", { name: "Прямоугольник" }).click();
  await expect(panel.locator("canvas:visible")).toHaveCount(1);
  await panel.getByRole("button", { name: "Убрать снимок" }).click();
  await expect(ready).toHaveCount(0);
  await expect(panel.getByRole("img")).toHaveCount(0);
});

test("Отказ при недоступной модели, отсутствии лица и на парном снимке", async ({
  page,
}) => {
  const { panel, input, analyse } = await open(page);
  await page.route(
    "**/appearance/face_landmarker.task",
    (route) => route.abort(),
    { times: 1 },
  );
  await input.setInputFiles(file);
  await analyse.click();
  await expect(panel.getByRole("alert")).toContainText("Разбор не загрузился");
  const blank = await sharp({
    create: { width: 400, height: 420, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  await input.setInputFiles({
    name: "blank.png",
    mimeType: "image/png",
    buffer: blank,
  });
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await analyse.click();
  await expect(panel.getByRole("alert")).toContainText("Лицо не видно");
  const portrait = await sharp(file).resize(370, 470).png().toBuffer();
  const pair = await sharp({
    create: { width: 740, height: 470, channels: 3, background: "white" },
  })
    .composite([
      { input: portrait, left: 0, top: 0 },
      { input: portrait, left: 370, top: 0 },
    ])
    .png()
    .toBuffer();
  await input.setInputFiles({
    name: "pair.png",
    mimeType: "image/png",
    buffer: pair,
  });
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await analyse.click();
  await expect(panel.getByRole("alert")).toContainText("несколько лиц");
  await expect(panel.locator("canvas:visible")).toHaveCount(0);
});

test("Различия контура и бровей меняют разбор и выбор оправы", () => {
  const points = Array.from({ length: 478 }, () => ({ x: 100, y: 100, z: 0 }));
  points[454].x = 300;
  points[397].x = 252;
  points[152].y = 390;
  points[70].x = points[300].x = 200;
  points[105].x = points[334].x = 150;
  const shape = { width: 400, height: 500, points };
  const straight = describe(shape);
  expect(straight).toMatchObject({ frame: "square" });
  points[105].y = points[334].y = 75;
  points[397].x = 288;
  points[152].y = 316;
  const curved = describe(shape);
  expect(curved).toMatchObject({ frame: "oval" });
  if (typeof straight === "string" || typeof curved === "string") throw Error();
  expect(curved.contour).not.toEqual(straight.contour);
  expect(curved.hairstyle).not.toEqual(straight.hairstyle);
});

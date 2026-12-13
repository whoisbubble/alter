import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
for (const width of [320, 390]) {
  test(
    "Карта, свободный рассказ и личная карточка " + width,
    async ({ page }, info) => {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      const click = (name: string) =>
        page.getByRole("button", { name, exact: true }).click();
      const capture = async (name: string) => {
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        await page.screenshot({ path: info.outputPath(name + ".png") });
      };
      const requests: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "POST" || r.method() === "PUT")
          requests.push(new URL(r.url()).pathname);
      });

      await page.goto("/");
      const map = page.getByRole("group", {
        name: "Пример визуализации жизненных траекторий",
      });
      await map.getByRole("button", { name: /2035/ }).focus();
      await page.keyboard.press("Enter");
      await expect(map.getByText(/собрать команду/)).toBeVisible();
      await map.getByRole("button", { name: "Своё дело" }).click();
      await expect(map.getByText(/постоянных клиентов/)).toBeVisible();
      await expect(map.getByRole("button", { name: /2035/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.locator("input[type=file]")).toHaveCount(0);
      await page.getByText("Исследовать своё будущее").click();
      const story = page.locator("textarea[name=life]");
      await story.fill(
        "Работаю в продажах. Год назад переехала. Хочу перейти в аналитику. Могу выделить два часа в неделю.",
      );
      await capture("quick");
      await click("Начать анализ");
      expect(requests.filter((x) => x.startsWith("/api/"))).toEqual([]);
      for (const check of await page.getByRole("checkbox").all())
        await check.check();
      await click("Начать анализ");
      await expect(
        page.getByRole("heading", { level: 1, name: /перейти в аналитику/i }),
      ).toBeVisible();
      await expect(
        page.getByText(/Год назад переехала/i, { exact: true }).first(),
      ).toBeVisible();
      expect(requests.filter((x) => x.endsWith("/analyses"))).toHaveLength(1);
      expect(requests.filter((x) => x.endsWith("/structure"))).toHaveLength(1);
      await click("Следующий период");
      await expect(page.getByRole("heading", { name: "Весна" })).toBeVisible();
      await click("Следующий период");
      await expect(
        page.getByRole("heading", { name: "Декабрь" }),
      ).toBeVisible();
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
      await capture("short");
      if (width === 390) {
        await click("Профиль");
        await page.getByText("Подобрать оформление по фото").click();
        await page
          .getByLabel("Фото для разбора внешности")
          .setInputFiles(resolve("public/art/portrait.webp"));
        await expect(
          page.getByRole("button", { name: "Разобрать моё фото" }),
        ).toBeVisible();
        await click("Мой путь");
        const renders: string[] = [];
        page.on("request", (r) => {
          if (new URL(r.url()).pathname === "/card")
            renders.push(r.postData() ?? "");
        });
        await click("Создать карточку");
        const preview = page.getByAltText("Итоговая карточка ALTER");
        await expect(preview).toBeVisible();
        expect(JSON.parse(renders.at(-1)!)).toMatchObject({
          photo: false,
          name: "",
          text: "",
          horizon: 9,
        });
        await click("Добавить выбранное фото");
        await expect(preview).toBeVisible();
        expect(JSON.parse(renders.at(-1)!)).toMatchObject({
          photo: true,
          name: "",
          text: "",
        });
        const count = renders.length;
        // A slow local decode must not toggle the server layer off and on.
        await page.evaluate(() => {
          const decode = window.createImageBitmap.bind(window);
          window.createImageBitmap = async (input: ImageBitmapSource) => {
            window.createImageBitmap = decode;
            await new Promise((resolve) => setTimeout(resolve, 350));
            return decode(input);
          };
        });
        const testPhoto = await readFile(resolve("public/art/portrait.webp"));
        await page.locator("input[name=cover]").setInputFiles({
          name: "portrait.webp",
          mimeType: "image/webp",
          buffer: testPhoto,
        });
        await expect(preview).toBeVisible();
        await page.evaluate(() =>
          window.scrollTo({ top: 0, behavior: "instant" }),
        );
        await capture("editor");
        expect(renders.length).toBe(count);
        expect(renders.join("")).not.toMatch(
          /(blob:|data:image|переехала|продажах)/i,
        );
        const captions = new Map<string, string>();
        const download = async (label: string) => {
          await expect(preview).toBeVisible();
          const { template, line } = JSON.parse(renders.at(-1)!);
          expect(line).toBeTruthy();
          captions.set(template, line);
          const saving = page.waitForEvent("download");
          await click("Скачать PNG");
          const file = await saving;
          await file.saveAs(info.outputPath(label + ".png"));
          await sharp(await file.path())
            .resize(385)
            .png()
            .toFile(info.outputPath(label + "-small.png"));
        };
        await download("portrait");
        await click("Пост 4:5");
        await download("portrait-post");
        await click("К результату");
        await click("Открыть полный разбор");
        await click("Открыть без списания");
        await click("Открыть стили карточек");
        await click("Пост 4:5");
        await click("Голубой");
        await click("Три сценария");
        await download("letter");
        await click("Мой вектор");
        await click("Мята");
        await download("vector");
        await click("Таймлайн");
        await click("2045");
        await download("timeline");
        expect(new Set(captions.values()).size).toBe(4);
        await page.getByText("Изменить подпись и имя").click();
        const line = page.locator("input[name=line]");
        await line.fill(
          "Однажды я открою этот файл и вспомню, с чего всё началось.",
        );
        await click("Три сценария");
        await expect(line).toHaveValue(captions.get("letter")!);
        await click("Таймлайн");
        await expect(line).toHaveValue(/Однажды/);
        await click("К результату");
      }
      await click("Профиль");
      await click("Отозвать согласие и удалить профиль");
      await click("Подтвердить удаление");
      await expect(page.getByText("Начать бесплатно")).toBeVisible();
    },
  );
}

test("Свой текст одной фразой, тема и ограничения оформления", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/app");
  await page.locator("textarea[name=life]").fill("Выучить испанский язык");
  for (const c of await page.getByRole("checkbox").all()) await c.check();
  const result = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/analyses"),
  );
  await page.getByRole("button", { name: "Начать анализ" }).click();
  const { id } = await (await result).json();
  await expect(
    page.getByRole("heading", { level: 1, name: /выучить испанский язык/i }),
  ).toBeVisible();
  await expect(page.getByText("Обучение", { exact: true })).toBeVisible();
  const headers = { Origin: new URL(page.url()).origin, "X-Alter": "1" };
  const request = { id, horizon: 1, format: "post", text: "", name: "" };
  const forbidden = await page.request.post("/card", {
    headers,
    data: { ...request, template: "letter" },
  });
  expect(forbidden.status()).toBe(403);
  const old = await page.request.post("/card", { headers, data: request });
  expect(old.status()).toBe(200);
  expect(await sharp(await old.body()).metadata()).toMatchObject({
    width: 1080,
    height: 1350,
  });
  expect(
    (
      await page.request.delete("/api/v1/me", {
        headers,
        data: { confirm: true },
      })
    ).ok(),
  ).toBe(true);
});
test("Стадия обработки, движение и пауза на узком экране", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Приостановить анимацию" }).click();
  await expect(
    page.getByRole("button", { name: "Продолжить анимацию" }),
  ).toBeVisible();
  await page.route("**/api/v1/me", (r) =>
    r.fulfill({
      json: { analysis: "wait", consent: true, channel: "web", purchases: [] },
    }),
  );
  let stage = "sources";
  await page.route("**/api/v1/analyses/wait", (r) =>
    r.fulfill({ json: { status: "working", stage, result: null } }),
  );
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { name: /Подбираем исследования/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Приостановить анимацию" }).click();
  await page.evaluate(() => document.fonts.ready);
  await page
    .getByRole("heading")
    .evaluate((h) =>
      Promise.all(h.getAnimations().map((anim) => anim.finished)),
    );
  await expect(page.getByRole("heading")).toHaveCSS("opacity", "1");
  await page.screenshot({ path: info.outputPath("processing.png") });
  stage = "recommendations";
  await expect(
    page.getByRole("heading", { name: /Составляем рекомендации/ }),
  ).toBeVisible();
});

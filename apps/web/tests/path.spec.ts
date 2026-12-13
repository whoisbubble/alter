import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
for (const width of [390, 320, 360, 375, 430, 768, 1366]) {
  test("Путь и экспорт " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    const fit = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    const snap = async (name: string) => {
      await fit();
      await page.screenshot({
        path: info.outputPath(name + ".png"),
        fullPage: name !== "home",
        caret: "initial",
      });
    };
    const click = async (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    const field = (name: string) => page.locator('input[name="' + name + '"]');
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await snap("home");
    await page.getByText("Исследовать своё будущее").click();
    await page.locator("textarea[name=life]").waitFor();
    await expect(page.getByRole("checkbox")).toHaveCount(2);
    for (const checkbox of await page.getByRole("checkbox").all())
      await checkbox.check();
    await click("Заполнить подробнее");
    await field("name").fill("Лера");
    await field("age").fill("17");
    await click("Продолжить");
    await expect(
      page.getByText("Укажите возраст от 18 до 120 лет."),
    ).toBeVisible();
    await field("age").fill("34");
    await click("Работа");
    await click("Продолжить");
    await field("past").fill("Два года назад переехала");
    await click("Продолжить");
    await field("routine").fill("Вечерняя прогулка");
    await click("Продолжить");
    await click("Творчество");
    await snap("priorities");
    await field("goal").fill("Создать иллюстрации для сборника рассказов");

    await click("Продолжить");
    await field("resource").waitFor();
    await page.reload();
    await field("resource").fill("Есть планшет и свободный вечер");
    await field("barrier").fill("Не хватает времени");
    await field("minutes").fill("90");
    await click("Продолжить");
    await field("dream").fill("Первая выставка");
    await click("Продолжить");
    await click("Получить анализ");
    await expect(page.getByText(/78 ч\./)).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("Есть планшет и свободный вечер", { exact: true }),
    ).toBeVisible();
    await snap("report");
    const renders: Record<string, unknown>[] = [];
    page.on("request", (req) => {
      if (new URL(req.url()).pathname === "/card" && req.method() === "POST") {
        renders.push(req.postDataJSON());
      }
    });
    await click("Создать карточку");
    const preview = page.getByAltText("Итоговая карточка ALTER");
    await expect(preview).toBeVisible();
    await snap("editor");
    expect(renders.at(-1)).toMatchObject({ name: "", text: "" });
    for (const height of [1920, 1350]) {
      if (height === 1350) {
        await click("Пост 4:5");
        await page.getByText("Изменить подпись и имя").click();
        await page.getByLabel("Добавить мою цель").check();
        await page.getByLabel("Показать имя").check();
        await page
          .getByLabel("Имя на карточке")
          .fill("Екатерина Александровна 🌿");
      }
      const download = page.waitForEvent("download");
      await click("Скачать PNG");
      const file = await download;
      await file.saveAs(info.outputPath("card" + height + ".png"));
      const bytes = await readFile(await file.path());
      expect(await sharp(bytes).metadata()).toMatchObject({
        width: 1080,
        height,
        format: "png",
      });
      const previewHash = await preview.evaluate(async (img) => {
        const data = await (
          await fetch((img as HTMLImageElement).src)
        ).arrayBuffer();
        return Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
        );
      });
      expect(Array.from(createHash("sha256").update(bytes).digest())).toEqual(
        previewHash,
      );
      await sharp(bytes)
        .resize(420)
        .png()
        .toFile(info.outputPath("proof" + height + ".png"));
    }
    if (width === 390) {
      // The picture must change the local PNG with only a flag sent to request a transparent photo slot.
      const settings = renders.at(-1);
      const photo = await sharp({
        create: { width: 88, height: 76, channels: 3, background: "#ff3100" },
      })
        .png()
        .toBuffer();
      const lastURL = await preview.getAttribute("src");
      await page.locator("input[name=cover]").setInputFiles({
        name: "test.png",
        mimeType: "image/png",
        buffer: photo,
      });
      await expect(preview).toBeVisible();
      await expect(preview).not.toHaveAttribute("src", lastURL!);
      expect(renders.at(-1)).toEqual({ ...settings, photo: true });
      const saving = page.waitForEvent("download");
      await click("Скачать PNG");
      const image = await (await saving).path();
      const pixel = await sharp(image)
        .extract({ left: 910, top: 164, width: 1, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer();
      expect([...pixel]).toEqual([255, 49, 0]);
      await click("Убрать фото");
      await page.getByLabel("Показать имя").uncheck();
      await page.getByLabel("Добавить мою цель").uncheck();
      await expect(preview).toBeVisible();
      expect(renders.at(-1)).toMatchObject({ name: "", text: "" });
    }
    await click("К результату");
    await click("Изменить ответы");
    await page.getByRole("button", { name: /Амбиции и цели.*Создать/ }).click();
    await field("goal").fill("Собрать альбом");
    await click("К сводке");
    await click("Получить анализ");
    await expect(
      page.getByRole("heading", { name: /Собрать альбом/ }),
    ).toBeVisible();
    if (width === 390) {
      await click("Открыть полный разбор");
      await click("Открыть без списания");
      await click("Пробный проект");
      await expect(page.getByText("План на 90 дней")).toBeVisible();
      await page.reload();
      await click("Привычный ритм");
      await page.getByText("А если изменить ритм?").click();
      await click("2 ч");
      await expect(
        page.getByText(/За 52 недели получится 104 ч/),
      ).toBeVisible();
      await snap("full");
      await click("Изменить ответы");
      await page
        .getByRole("button", { name: /Амбиции и цели.*Собрать/ })
        .click();
      await field("goal").fill("Нарисовать открытку");
      await click("К сводке");
      await click("Получить анализ");
      await expect(
        page.getByRole("heading", { name: /Нарисовать открытку/ }),
      ).toBeVisible();
      await expect(page.getByText("Открыть полный разбор")).toBeVisible();
      await click("Профиль");
      await page.getByRole("button", { name: /Собрать альбом/ }).click();
      await expect(page.getByText(/Сохранённая версия/)).toBeVisible();
      await expect(page.getByText("Привычный ритм")).toBeVisible();
      await expect(page.getByText("Изменить ответы")).toHaveCount(0);
      await click("Мой путь");
      await expect(
        page.getByRole("heading", { name: /Нарисовать открытку/ }),
      ).toBeVisible();
    }
    await click("Профиль");
    await click("Отозвать согласие и удалить профиль");
    await click("Подтвердить удаление");
    await expect(page.getByText("Начать бесплатно")).toBeVisible();
  });
}

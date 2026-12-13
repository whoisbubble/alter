import { test, expect, type Page } from "@playwright/test";
import { resolutions, topicFor, resolutionDOI } from "../lib/resolutions";
import { holiday } from "../components/Price";

test("Дата окончания акции указана включительно по Владивостоку", () => {
  expect(
    holiday({
      amount: 15000,
      regular: 20000,
      endsAt: "2027-01-10T14:00:00Z",
    }),
  ).toMatchObject({
    from: "11 января",
    until: expect.stringContaining("10 января 2027"),
  });
  expect(holiday({ amount: 15000, regular: 15000 })).toBeUndefined();
  expect(
    holiday({
      amount: 15000,
      regular: 15000,
      endsAt: "2027-01-11T00:00:00+10:00",
    }),
  ).toBeUndefined();
  expect(
    holiday({
      amount: 15000,
      regular: 12000,
      endsAt: "2027-01-11T00:00:00+10:00",
    }),
  ).toBeUndefined();
});

test("Темы и доли сверены с первой диаграммой Oscarsson и др.", () => {
  expect(Object.values(resolutions).map((c) => c.percent)).toEqual([4, 2, 1]);
  expect(topicFor("Обучение")).toBe("work");
  expect(topicFor("Карьера")).toBe("work");
  expect(topicFor("Близкие")).toBe("family");
  expect(topicFor("Творчество")).toBeUndefined();
  expect(resolutionDOI).toEqual("10.1371/journal.pone.0234097");
});

const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const fill = async (page: Page, life: string) => {
  await page.getByText("Исследовать своё будущее").click();
  await page.locator("textarea[name=life]").fill(life);
  for (const check of await page.getByRole("checkbox").all())
    await check.check();
  await click(page, "Начать анализ");
  await expect(
    page.getByRole("heading", { name: "Ваш профиль" }),
  ).toBeVisible();
};
const cleanup = async (page: Page) => {
  const res = await page.request.delete("/api/v1/me", {
    headers: { Origin: new URL(page.url()).origin, "X-Alter": "1" },
    data: { confirm: true },
  });
  expect(res.ok()).toBe(true);
};

test("Несовпадение расписания видно бесплатно", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await fill(
    page,
    "Хочу изучать английский по часу каждый день. Могу выделить два часа в неделю.",
  );
  try {
    const part = page.getByRole("region", { name: "На что обратить внимание" });
    await expect(part).toContainText("420 мин");
    await expect(part).toContainText("17 мин");
    await expect(page.getByText("Открыть полный разбор")).toBeVisible();
    await part.screenshot({ path: info.outputPath("check.png") });
  } finally {
    await cleanup(page);
  }
});

test("Каталог, подсказки, шкала, источник и цена заказа согласованы", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const config = await (await page.request.get("/api/v1/config")).json();
  const price = new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    minimumFractionDigits: 0,
  }).format(config.offer.amount / 100);
  await page.goto("/");
  const snap = async (selector: string, name: string) => {
    await page
      .locator(selector)
      .first()
      .evaluate((el) =>
        window.scrollTo({
          top: window.scrollY + el.getBoundingClientRect().top - 18,
          behavior: "instant",
        }),
      );
    await page.mouse.move(2, 2);
    await page.screenshot({ path: info.outputPath(name + ".png") });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
  };
  await expect(page.locator("#prices")).toContainText(price);
  const change = holiday(config.offer);
  if (change) {
    const next = new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: "RUB",
      minimumFractionDigits: 0,
    }).format(config.offer.regular / 100);
    await expect(page.locator("#prices")).toContainText(
      "С " + change.from + " — " + next,
    );
    await expect(page.locator("#prices")).not.toContainText("Обычная цена");
  }
  await snap("#prices h2", "prices");
  await fill(
    page,
    "Работаю в продажах. Год назад переехала. Хочу перейти в аналитику. Могу выделить два часа в неделю.",
  );
  try {
    await expect(page.locator("#versions")).toContainText(price);
    await snap("#versions section", "offer");
    await expect(page.getByText("hh.ru", { exact: true })).toHaveAttribute(
      "href",
      "https://hh.ru/",
    );
    await expect(
      page.locator("#evidence aside a[href*='10.1371']"),
    ).toHaveCount(1);
    await snap("#evidence aside", "comparison");
    const renders: Record<string, unknown>[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/card") renders.push(r.postDataJSON());
    });
    await click(page, "Создать карточку");
    const preview = page.getByAltText("Итоговая карточка ALTER");
    await expect(preview).toBeVisible();
    expect(renders.at(-1)).toMatchObject({ weeklyMinutes: 120 });
    await click(page, "Исследование");
    await expect(preview).toBeVisible();
    expect(renders.at(-1)).toMatchObject({ resolution: "work" });
    expect(renders.at(-1)).not.toHaveProperty("weeklyMinutes");
    const download = page.waitForEvent("download");
    await click(page, "Скачать PNG");
    await (await download).saveAs(info.outputPath("survey.png"));
    await click(page, "Без цифр");
    await expect(preview).toBeVisible();
    expect(renders.at(-1)).not.toHaveProperty("resolution");
    expect(renders.at(-1)).not.toHaveProperty("weeklyMinutes");
    await click(page, "К результату");
    const order = page.waitForResponse((r) => r.url().endsWith("/orders"));
    await click(page, "Открыть полный разбор");
    expect(await (await order).json()).toMatchObject({
      amount: config.offer.amount,
      demo: true,
    });
    await expect(page.locator("#versions")).toContainText(price);
    await click(page, "Открыть без списания");
    await page.getByText("А если изменить ритм?").click();
    await page.locator('select[name="pause"]').selectOption("4");
    await expect(page.getByText("96 ч", { exact: true })).toBeVisible();
    await expect(page.getByText(/92,3\s*%/)).toBeVisible();
    await snap(".compare", "calculator");
    await page.locator('select[name="pause"]').selectOption("26");
    await expect(page.getByText("52 ч", { exact: true })).toBeVisible();
  } finally {
    await cleanup(page);
  }
});

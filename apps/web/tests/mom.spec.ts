import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const field = (page: Page, name: string) =>
  page.locator('input[name="' + name + '"]');

async function details(page: Page, story = "") {
  await page.goto("/app");
  if (story) await page.locator("textarea[name=life]").fill(story);
  await page.getByLabel("Мне исполнилось 18 лет").check();
  await page.getByRole("checkbox").nth(1).check();
  await button(page, "Заполнить подробнее").click();
}

async function checkWidth(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test.describe("Создание персональной модели", () => {
  test.afterEach(async ({ page }) => {
    // Every test creates its own local demo account in an isolated browser context.
    const origin = new URL(page.url()).origin;
    const cleanup = await page.request.delete("/api/v1/me", {
      headers: { Origin: origin, "X-Alter": "1" },
      data: { confirm: true },
    });
    expect(cleanup.ok()).toBe(true);
  });

  test("Перед запуском можно изменить любую часть примера", async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const requests: unknown[] = [];
    page.on("request", (r) => {
      if (
        r.method() === "POST" &&
        new URL(r.url()).pathname === "/api/v1/analyses"
      )
        requests.push(r.postDataJSON());
    });
    await details(page);
    await expect(button(page, "Попробовать историю Ани")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await checkWidth(page);
    await page.screenshot({
      path: info.outputPath("intro.png"),
      fullPage: true,
    });
    await button(page, "Попробовать историю Ани").click();
    await expect(
      page.getByRole("heading", { name: "Проверьте ответы" }),
    ).toBeVisible();
    await expect(button(page, /Ваша жизнь сейчас.*Аня.*33/)).toBeVisible();
    await expect(
      button(page, /Значимые события прошлого.*переехала/),
    ).toBeVisible();
    await expect(button(page, /Ваши привычки.*английским/)).toBeVisible();
    await expect(
      button(page, /Амбиции и цели.*продуктовым дизайнером/),
    ).toBeVisible();
    await expect(
      button(page, /Ограничения и возможности.*120 мин/),
    ).toBeVisible();
    await expect(button(page, /Желаемое будущее.*студию/)).toBeVisible();
    await page.screenshot({
      path: info.outputPath("review.png"),
      fullPage: true,
    });
    for (const width of [320, 360, 375, 390, 430, 768, 844, 1280]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 844 });
      await checkWidth(page);
    }
    await button(page, /Значимые события прошлого/).click();
    await field(page, "past").fill("Два года назад сменила работу");
    await button(page, "К сводке").click();
    await expect(
      button(page, /Значимые события прошлого.*сменила работу/),
    ).toBeVisible();
    await page.reload();
    await expect(
      button(page, /Значимые события прошлого.*сменила работу/),
    ).toBeVisible();
    expect(requests).toHaveLength(0);
    const created = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/analyses"),
    );
    await button(page, "Получить анализ").click();
    expect((await created).ok()).toBe(true);
    expect(requests).toEqual([
      {
        correct: false,
        profile: {
          name: "Аня",
          age: 33,
          occupation: "Графический дизайнер",
          past: "Два года назад сменила работу",
          routine: "По выходным занимаюсь английским",
          priorities: ["Карьера", "Обучение"],
          goal: "Стать продуктовым дизайнером",
          dream: "Открыть свою студию",
          minutes: 120,
          resource: "Коллега готова посмотреть мои первые проекты",
          barrier: "Нет опыта работы с приложениями",
        },
      },
    ]);
  });

  test("Выбор примера обратим, черновик сохраняется, возраст можно пропустить", async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await details(page);
    const next = button(page, "Продолжить");
    const age = field(page, "age");
    await field(page, "name").fill("Ира");
    await age.fill("17");
    await next.click();
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "Укажите возраст от 18 до 120 лет.",
    );
    await age.fill("35");
    await expect(page.getByText("Сохранено")).toBeVisible();
    await button(page, "Попробовать историю Ани").click();
    await button(page, /Амбиции и цели/).click();
    await button(page, "К сводке").click();
    await expect(button(page, /Ваша жизнь сейчас.*Аня/)).toBeVisible();
    await page.reload();
    await expect(age).toHaveValue("35");
    await button(page, "Попробовать историю Ани").click();
    await button(page, "Вернуться к своей анкете").click();
    await expect(field(page, "name")).toHaveValue("Ира");
    await age.clear();
    await button(page, "Работа").click();
    await next.click();
    await field(page, "past").fill("Сменила город");
    await next.click();
    await field(page, "routine").fill("Работаю по сменам");
    await next.click();
    await field(page, "goal").fill("Закончить курс по аналитике");
    await next.click();
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "Выберите хотя бы одну тему.",
    );
    for (const name of ["Карьера", "Обучение", "Самостоятельность"])
      await button(page, name).click();
    await expect(button(page, "Творчество")).toBeDisabled();
    await next.click();
    await field(page, "barrier").fill("График всё время меняется");
    await field(page, "resource").fill("Есть доступ к курсу");
    await button(page, "60 мин").click();
    await checkWidth(page);
    await page.screenshot({
      path: info.outputPath("opportunities.png"),
      fullPage: true,
    });
    await next.click();
    await field(page, "dream").fill("Собрать свою команду");
    await next.click();
    await expect(button(page, /Амбиции и цели.*Закончить курс/)).toBeVisible();
    await expect(
      button(page, /Ограничения и возможности.*доступ к курсу.*60 мин/),
    ).toBeVisible();
    await expect(
      button(page, /Желаемое будущее.*Собрать свою команду/),
    ).toBeVisible();
    await checkWidth(page);
  });

  test("Из рассказа получается редактируемая сводка, ввод не уходит до согласия", async ({
    page,
  }, info) => {
    const story =
      "Мне 33 года. Работаю дизайнером. В прошлом году переехала. По выходным занимаюсь английским. Хочу сменить профессию. Мешает нехватка опыта. Есть 2 часа в неделю. Через пять лет мечтаю открыть свою студию.";
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" || r.method() === "PUT")
        posts.push(new URL(r.url()).pathname);
    });
    await page.goto("/app");
    const life = page.locator("textarea[name=life]");
    await life.fill(story);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await checkWidth(page);
      await page.screenshot({
        path: info.outputPath("life-" + width + ".png"),
      });
    }
    await button(page, "Заполнить подробнее").click();
    expect(posts.filter((p) => p.startsWith("/api/"))).toEqual([]);
    await page.getByLabel("Мне исполнилось 18 лет").check();
    await page.getByRole("checkbox").nth(1).check();
    const draft = page.waitForRequest(
      (r) => r.method() === "PUT" && r.url().endsWith("/onboarding/draft"),
    );
    await button(page, "Заполнить подробнее").click();
    await expect(
      button(page, /Значимые события прошлого.*В прошлом году переехала/),
    ).toBeVisible();
    expect(posts.indexOf("/api/v1/me/consents")).toBeGreaterThan(-1);
    expect(posts.indexOf("/api/v1/onboarding/structure")).toBeGreaterThan(
      posts.indexOf("/api/v1/me/consents"),
    );
    expect(posts).not.toContain("/api/v1/analyses");
    expect((await draft).postDataJSON()).toMatchObject({
      step: 6,
      profile: {
        age: 33,
        goal: "Сменить профессию",
        priorities: ["Карьера"],
        minutes: 120,
        dream: "Открыть свою студию",
      },
    });
    expect((await draft).postData()).not.toContain(story);
    await button(page, /Амбиции и цели/).click();
    await field(page, "goal").fill("Перейти в продуктовую аналитику");
    await button(page, "К сводке").click();
    await expect(
      button(page, /Амбиции и цели.*продуктовую аналитику/),
    ).toBeVisible();
    await checkWidth(page);
  });
  test("Новый рассказ не затирает черновик, сохранённый во второй вкладке", async ({
    page,
  }) => {
    const saved = {
      name: "Ира",
      age: 31,
      occupation: "",
      routine: "",
      priorities: [],
      goal: "",
      dream: "",
      barrier: "",
      resource: "",
      minutes: 0,
    };
    await page.route("**/api/v1/onboarding/structure", async (route) => {
      const origin = new URL(page.url()).origin;
      const response = await page.request.put("/api/v1/onboarding/draft", {
        headers: { Origin: origin, "X-Alter": "1" },
        data: { step: 0, profile: saved },
      });
      expect(response.ok()).toBe(true);
      await route.continue();
    });
    await details(page, "Хочу сменить профессию.");
    await expect(field(page, "name")).toHaveValue("Ира");
    await expect(field(page, "age")).toHaveValue("31");
    await page.reload();
    await expect(field(page, "name")).toHaveValue("Ира");
  });
});

test("Редактирование старого профиля сохраняет возможность пропустить возраст и прошлое", async ({
  page,
}) => {
  const analysis = "00000000-0000-4000-8000-000000000001";
  const profile = {
    age: 0,
    name: "",
    occupation: "",
    routine: "",
    priorities: ["Карьера"],
    goal: "Перейти в аналитику",
    dream: "",
    barrier: "",
    resource: "",
    minutes: 0,
  };
  await page.route("**/api/v1/me", (r) =>
    r.fulfill({ json: { consent: true, analysis, purchases: [] } }),
  );
  await page.route("**/api/v1/analyses/" + analysis, (r) =>
    r.fulfill({ json: { profile, status: "failed" } }),
  );
  await page.route("**/api/v1/onboarding/draft", (r) =>
    r.fulfill({ json: { saved: true } }),
  );
  await page.goto("/app");
  await button(page, "Изменить ответы").click();
  await button(page, /Ваша жизнь сейчас.*Пропущено/).click();
  const age = field(page, "age");
  await age.fill("17");
  await button(page, "К сводке").click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(
    "Укажите возраст от 18 до 120 лет.",
  );
  await age.clear();
  await button(page, "К сводке").click();
  await expect(button(page, /Ваша жизнь сейчас.*Пропущено/)).toBeVisible();
  await expect(
    button(page, /Значимые события прошлого.*Пропущено/),
  ).toBeVisible();
  await expect(button(page, "Получить анализ")).toBeVisible();
});

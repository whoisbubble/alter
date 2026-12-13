import { test, expect, type Page } from "@playwright/test";
const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const oid = "2b700a8c-843e-49bf-877b-9fe5abd48c23";
const aid = "9c1e522d-c824-4b56-a90a-748d7a909014";
const returnTo = "/app?order=" + oid;
const payment = "https://pay.example.invalid/checkout";

test("Новый разбор всегда начинается с цели. Купленный остаётся в профиле", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  const start = page.getByRole("link", { name: "Исследовать своё будущее" });
  await start.click();
  const input = page.getByLabel("Ваша цель");
  await expect(input).toHaveValue("");
  await click(page, "Научиться рисовать");
  await click(page, "30 мин");
  await expect(page.getByText("26 ч", { exact: true })).toBeVisible();
  for (const cb of await page.getByRole("checkbox").all()) await cb.check();
  await page.screenshot({ path: info.outputPath("goal.png"), fullPage: true });
  await click(page, "Начать анализ");
  const title = page.getByRole("heading", { level: 1 });
  try {
    await expect(title).toContainText(/рисовать/i);
    await expect(
      page.getByText("30 мин в неделю", { exact: true }),
    ).toBeVisible();
    await click(page, "Открыть полный разбор");
    await click(page, "Открыть без списания");
    await expect(
      page.getByText("План на 90 дней", { exact: true }),
    ).toBeVisible();
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/analyses")) posts.push(r.method());
    });
    await page.goto("/");
    await start.click();
    await expect(input).toHaveValue("");
    await expect(page.getByText("Создать карточку")).toHaveCount(0);
    await click(page, "Начать анализ");
    await expect(input).toBeFocused();
    expect(posts).toEqual([]);
    await click(page, "Мой разбор");
    await expect(title).toContainText(/рисовать/i);
    await page.goto("/app?start=1");
    await expect(input).toHaveValue("");
    await click(page, "Сменить работу");
    await click(page, "Начать анализ");
    await expect(title).toContainText(/сменить работу/i);
    await expect(
      page.getByText("План на 90 дней", { exact: true }),
    ).toHaveCount(0);
    await click(page, "Профиль");
    await page.getByRole("button", { name: /рисовать/i }).click();
    await expect(
      page.getByText("План на 90 дней", { exact: true }),
    ).toBeVisible();
  } finally {
    await page.request.delete("/api/v1/me", {
      headers: { Origin: new URL(page.url()).origin, "X-Alter": "1" },
      data: { confirm: true },
    });
  }
});

async function shop(page: Page) {
  await page.setViewportSize({ width: 360, height: 800 });
  const state = {
    status: "pending",
    amount: 15000,
    redirect: payment,
    keys: [] as string[],
    full: 0,
    verified: true,
    archive: false,
    receipt: false,
  };
  await page.route(payment, (route) =>
    route.fulfill({ contentType: "text/html", body: "Checkout" }),
  );
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice(7);
    const respond = (json: unknown, status = 200) =>
      route.fulfill({ json, status });
    const receipt = {
      id: oid,
      analysisId: aid,
      amount: state.amount,
      currency: "RUB",
      provider: "platega",
      status: state.status,
      demo: false,
      unlocked: state.status === "fulfilled",
      redirect: state.redirect,
    };
    if (path === "/config")
      return respond({
        email: true,
        platega: true,
        dev: false,
        consent: "web-1",
      });
    if (path === "/me")
      return respond({
        purchases: [],
        channel: "email",
        analysis: state.verified ? (state.archive ? "newer" : aid) : "",
        consent: state.verified,
      });
    if (path === "/auth/email/start") return respond({ challengeId: aid });
    if (path === "/auth/email/verify") {
      state.verified = true;
      return respond({ ok: true });
    }
    if (path === "/analyses/" + aid)
      return respond({
        current: !state.archive,
        price: 15000,
        demoCheckout: false,
        plategaCheckout: true,
        plategaOrderId: state.receipt ? oid : "",
        status: "ready",
        unlocked: false,
        profile: {
          goal: "Рисовать",
          priorities: ["Творчество"],
          minutes: 120,
          name: "",
          past: "",
          routine: "",
          dream: "",
          barrier: "",
          resource: "",
          occupation: "",
        },
        result: {
          fixture: true,
          headline: "Год моих рисунков",
          observations: [],
          timeline: [],
          sources: [],
          step: "Возьмите карандаш.",
        },
      });
    if (path === "/orders") {
      expect(req.method()).toBe("POST");
      expect(req.postDataJSON()).toEqual({
        sku: "LIFE_REPORT",
        analysisId: aid,
      });
      const key = req.headers()["idempotency-key"];
      expect(key).toMatch(/^[a-f0-9-]{36}$/);
      state.keys.push(key);
      return respond(receipt);
    }
    if (path === "/orders/" + oid) {
      expect(req.headers()["x-alter"]).toBe("1");
      return respond(receipt);
    }
    if (path === "/analyses/" + aid + "/full") {
      state.full++;
      return respond({
        steps: ["Один", "Два", "Три"],
        paths: ["Ритм", "Привычки", "Проект"].map((title) => ({
          title,
          condition: "Пример",
          year: "Год",
          later: "Потом",
          cost: "Время",
        })),
      });
    }
    return respond({}, 404);
  });
  return state;
}
test("Переход в Platega и подтверждение после возврата к старой версии", async ({
  page,
}, info) => {
  const state = await shop(page);
  await page.goto("/app");
  const button = page.getByRole("button", { name: /Оплатить 150/ });
  await expect(
    page.getByRole("checkbox", { name: /Принимаю/ }),
  ).not.toBeChecked();
  expect(state.keys).toHaveLength(0);
  await page.getByRole("checkbox", { name: /Принимаю/ }).check();
  await page.setViewportSize({ width: 360, height: 1024 });
  await page
    .locator("#versions")
    .evaluate((el) =>
      el.scrollIntoView({ block: "start", behavior: "instant" }),
    );
  await page
    .locator("#versions section")
    .first()
    .screenshot({ path: info.outputPath("checkout.png") });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await button.click();
  await page.waitForURL(payment);
  expect(state.keys).toHaveLength(1);
  state.archive = true;
  await page.goto(returnTo + "&success=true");
  await expect(page.getByText(/Ждём подтверждения/)).toBeVisible();
  await expect(page.getByText("Сохранённая версия отчёта")).toBeVisible();
  expect(state.full).toBe(0);
  state.status = "fulfilled";
  await click(page, "Проверить оплату");
  await expect(
    page.getByText("План на 90 дней", { exact: true }),
  ).toBeVisible();
  expect(state.keys).toHaveLength(1);
  expect(new URL(page.url()).search).toBe("");
  const download = page.waitForEvent("download");
  await click(page, "Скачать для календаря");
  expect((await download).suggestedFilename()).toBe("alter-90.ics");
});
test("Изменение цены, отмена и повторная оплата с другим ключом", async ({
  page,
}) => {
  const state = await shop(page);
  state.amount = 20000;
  await page.goto("/app");
  const confirm = page.getByRole("checkbox", { name: /Принимаю/ });
  await page.getByRole("button", { name: /Оплатить 150/ }).click();
  expect(state.keys).toHaveLength(0);
  await confirm.check();
  const button = page.getByRole("button", { name: /Оплатить 150/ });
  await button.click();
  await expect(
    page.getByRole("link", { name: /К оплате за 200/ }),
  ).toHaveAttribute("href", payment);
  expect(new URL(page.url()).pathname).toBe("/app");
  // The pending order refreshes automatically, even if cancellation arrives before a click.
  state.status = "canceled";
  await expect(page.getByText(/Платёж отменён/)).toBeVisible();
  state.status = "pending";
  state.amount = 15000;
  state.redirect = "javascript:alert(1)";
  await confirm.check();
  await button.click();
  await expect(page.getByText(/Не удалось проверить ссылку/)).toBeVisible();
  await expect(page.getByRole("link", { name: /К оплате за/ })).toHaveCount(0);
  expect(new Set(state.keys).size).toBe(2);
  expect(state.full).toBe(0);
});
test("Смена почты при возврате из другого браузера и восстановление незаконченной оплаты", async ({
  page,
}) => {
  const state = await shop(page);
  state.verified = false;
  state.receipt = true;
  await page.goto(returnTo);
  await click(page, "Сменить почту");
  await page.getByLabel("Электронная почта").fill("reader@example.invalid");
  await click(page, "Получить код");
  await page.getByLabel("Код из письма").fill("12345678");
  await click(page, "Войти");
  await expect(page.getByText(/Ждём подтверждения/)).toBeVisible();
  state.status = "review";
  await page.goto("/app");
  await expect(page.getByText(/Платёж на проверке/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Оплатить/ })).toHaveCount(0);
  expect(state.full).toBe(0);
  expect(state.keys).toHaveLength(0);
});

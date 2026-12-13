import { expect, test, type Page } from "@playwright/test";

const recipient = "reader@example.invalid";

async function setupLogin(page: Page, manual = true) {
  const calls: { path: string; payload: unknown }[] = [];
  let verified = false;
  let blocked = false;
  let challenge = 0;
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice("/api/v1".length);
    const payload = req.postDataJSON();
    if (req.method() === "POST") {
      expect(req.headers()["x-alter"]).toBe("1");
      calls.push({ path, payload });
    }
    if (path === "/config")
      return route.fulfill({
        json: {
          dev: false,
          email: true,
          telegram: false,
          max: false,
          consent: "web-1",
        },
      });
    if (path === "/me") {
      return verified
        ? route.fulfill({
            json: {
              analysis: "",
              consent: false,
              purchases: [],
              channel: "email",
            },
          })
        : route.fulfill({ status: 401, json: {} });
    }
    if (path === "/auth/email/start") {
      challenge++;
      if (blocked) return route.fulfill({ status: 429, json: {} });
      return route.fulfill({
        status: 202,
        json: {
          challengeId: "6c4a49fa-6da2-46ac-bf9e-57655eefdba" + challenge,
        },
      });
    }
    if (path === "/auth/email/verify") {
      verified = payload?.code === "00004567";
      return verified
        ? route.fulfill({ json: { ok: true } })
        : route.fulfill({ status: 401, json: {} });
    }
    if (path === "/me/consents" && verified)
      return route.fulfill({ json: { ok: true } });
    if (path === "/onboarding/structure" && verified)
      return route.fulfill({
        json: { profile: { goal: "" }, question: "Чему хотите научиться?" },
      });
    if (path === "/onboarding/draft")
      return route.fulfill({ body: "null", contentType: "application/json" });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/app?start=1");
  const open = page.getByRole("button", {
    name: "Войти по почте",
    exact: true,
  });
  if (manual) await open.click();
  const dialog = page.getByRole("dialog");
  const email = dialog.getByLabel("Электронная почта");
  const code = dialog.getByLabel("Код из письма");
  return {
    open,
    dialog,
    email,
    code,
    calls,
    throttle: () => {
      blocked = true;
    },
  };
}

test("Вход по коду из письма на телефоне. Повтор после ошибки, вставка с нулями", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 720 });
  const { dialog, email, code, calls } = await setupLogin(page);
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("autocomplete", "email");
  await email.fill(recipient);
  await page.screenshot({ path: info.outputPath("email.png") });
  await email.press("Enter");
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("autocomplete", "one-time-code");
  await expect(code).toHaveAttribute("inputmode", "numeric");
  expect(calls).toEqual([
    { path: "/auth/email/start", payload: { email: recipient } },
  ]);
  await expect(
    dialog.getByRole("button", { name: /Новый код через/ }),
  ).toBeDisabled();
  await code.fill("1234");
  await code.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("восемь цифр");
  expect(calls).toHaveLength(1);
  await code.fill("99999999");
  await code.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("не подошёл");
  await expect(code).toBeFocused();
  await code.fill("0000 4567");
  await expect(code).toHaveValue("00004567");
  await page.screenshot({ path: info.outputPath("code.png") });
  await dialog.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(calls.at(-1)).toEqual({
    path: "/auth/email/verify",
    payload: {
      challengeId: "6c4a49fa-6da2-46ac-bf9e-57655eefdba1",
      code: "00004567",
    },
  });
  expect(calls).toHaveLength(3);
  expect(page.url()).not.toContain(recipient);
  const storage = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage]),
  );
  expect(storage).not.toContain(recipient);
  expect(storage).not.toContain("00004567");
});

test("Можно вернуться к адресу, закрыть по Escape и повторить вход после ограничения", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 540 });
  const { dialog, email, code, calls, open, throttle } = await setupLogin(page);
  await email.fill(recipient);
  await dialog.getByRole("button", { name: "Получить код" }).click();
  await expect(code).toBeVisible();
  await dialog.getByRole("button", { name: "Изменить почту" }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveValue(recipient);
  await email.press("Escape");
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(email).toHaveValue("");
  throttle();
  await email.fill(recipient);
  await email.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText(
    "Слишком много попыток",
  );
  await expect(code).toHaveCount(0);
  await dialog.getByRole("button", { name: "Закрыть окно входа" }).click();
  await expect(dialog).toHaveCount(0);
  expect(calls.every((call) => call.path === "/auth/email/start")).toBe(true);
});

test("Рассказ остаётся в форме при отмене и уходит только после подтверждения почты", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { dialog, email, code, calls } = await setupLogin(page, false);
  const goal = page.getByLabel("Ваша цель");
  const submit = page.getByRole("button", { name: "Начать анализ" });
  await expect(goal).toHaveValue("");
  await page.getByRole("checkbox", { name: "Мне исполнилось 18 лет" }).check();
  await page.getByRole("checkbox", { name: /согласие на обработку/ }).check();
  await submit.click();
  await expect(goal).toBeFocused();
  await expect(dialog).toHaveCount(0);
  const story = "В субботу могу выделить час на учёбу.";
  await goal.fill(story);
  await submit.click();
  await expect(email).toBeFocused();
  await email.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(goal).toHaveValue(story);
  await submit.click();
  await expect(email).toBeFocused();
  expect(calls).toHaveLength(0);
  await email.fill(recipient);
  await email.press("Enter");
  await expect(code).toBeFocused();
  expect(calls).toHaveLength(1);
  await code.fill("00004567");
  await code.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Чему хотите научиться?")).toBeVisible();
  await expect(goal).toHaveValue(story);
  expect(calls.slice(2)).toEqual([
    {
      path: "/me/consents",
      payload: { adult: true, accepted: true, version: "web-1" },
    },
    { path: "/onboarding/structure", payload: { text: story } },
  ]);
});

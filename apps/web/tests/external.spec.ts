import { expect, test } from "@playwright/test";

test("Отдельное согласие на DeepSeek не наследуется и меняет ключ запроса", async ({
  page,
}) => {
  await page.route("**/api/v1/config", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      response,
      json: { ...data, externalVersion: "deepseek-v1" },
    });
  });
  const calls: { version?: string; key: string }[] = [];
  await page.route("**/api/v1/analyses", (route) => {
    calls.push({
      version: route.request().postDataJSON().externalVersion,
      key: route.request().headers()["idempotency-key"],
    });
    return route.fulfill({
      status: 422,
      json: { message: "Проверьте выбор." },
    });
  });
  await page.goto("/app");
  await page
    .locator("textarea[name=life]")
    .fill("Хочу научиться рисовать портреты.");
  await page.locator("input[name=adult]").check();
  await page.locator("input[name=consent]").check();
  const choice = page.locator("input[name=external]");
  const submit = page.getByRole("button", { name: "Начать анализ" });
  await expect(choice).not.toBeChecked();
  try {
    await submit.click();
    await expect(page.locator("form").getByRole("alert")).toContainText(
      "Проверьте выбор",
    );
    expect(calls[0].version).toBeUndefined();
    await choice.check();
    await submit.click();
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1].version).toBe("deepseek-v1");
    expect(calls[1].key).not.toEqual(calls[0].key);
    await page.reload();
    await expect(choice).toBeVisible();
    await expect(choice).not.toBeChecked();
  } finally {
    await page.request.delete("/api/v1/me", {
      headers: { Origin: new URL(page.url()).origin, "X-Alter": "1" },
      data: { confirm: true },
    });
  }
});

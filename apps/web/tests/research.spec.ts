import { expect, test } from "@playwright/test";
test("Переход из схемы к статье, фильтр и DOI", async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 790 });
  await page.goto("/");
  const modules = page.locator("#method details");
  await expect(modules).toHaveCount(6);
  for (const step of await modules.all()) {
    if (!(await step.locator("p").isVisible()))
      await step.locator("summary").click();
    await expect(step.locator("p")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
  }
  await page.getByRole("link", { name: /Образ будущего.*2011/ }).click();
  await expect(page.locator("#future")).toBeInViewport();
  await expect(page.locator("#future a")).toHaveAttribute(
    "href",
    "https://doi.org/10.1111/j.1749-6632.2011.06201.x",
  );
  const field = page.getByRole("searchbox");
  await field.fill("10.1037/bul0000025");
  await expect(page.locator("article")).toHaveCount(1);
  await field.fill("Управление временем");
  await expect(page.locator("article#time")).toBeVisible();
  await expect(page.locator("article#time")).toContainText("Aeon");
  await page.screenshot({
    path: info.outputPath("research.png"),
    fullPage: true,
  });
  await field.fill("несуществующая статья");
  await page.getByRole("button", { name: "Сбросить" }).click();
  await expect(page.locator("article")).toHaveCount(15);
  await expect(page.locator("#course")).toContainText("17,7%");
  await expect(page.locator("#course")).toContainText("13,8%");
  await expect(page.locator("#holiday")).toContainText("12 из 17");
  await expect(page.locator("#holiday")).toContainText("36");
});
test("Сетевой сбой не стирает ответы", async ({ page, context }) => {
  await page.goto("/app");
  await page.getByLabel("Мне исполнилось 18 лет").check();
  await page.getByRole("checkbox").nth(1).check();
  await page.getByRole("button", { name: "Заполнить подробнее" }).click();
  await page.getByLabel("Сколько вам лет?").fill("31");
  await expect(page.getByText("Сохранено")).toBeVisible();
  await context.setOffline(true);
  await page.locator("input[name=name]").fill("Анна");
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(page.getByText(/Связь прервалась/)).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Продолжить" }).click();
  await page.getByRole("button", { name: "Назад" }).click();
  await expect(page.locator("input[name=name]")).toHaveValue("Анна");
});

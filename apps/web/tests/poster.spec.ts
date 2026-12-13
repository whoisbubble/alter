import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import {
  cardPng,
  timeBudget,
  resolutionNote,
  type Poster,
} from "../app/card/poster";
import { siteDomain } from "../lib/site";
import { photoSlot } from "../lib/card-photo";
import { art } from "../app/card/trajectory";
import { POST } from "../app/card/route";

test("Главная и карточки используют основной домен bostoncrew.ru", async ({
  page,
}) => {
  expect(siteDomain("")).toBe("bostoncrew.ru");
  expect(siteDomain("  Bostoncrew.ru ")).toBe("bostoncrew.ru");
  for (const invalid of [
    "https://example.ru",
    "example.ru/app",
    "x@y.ru",
    "a..b.ru",
  ]) {
    expect(() => siteDomain(invalid)).toThrow(/CARD_DOMAIN/);
  }
  await page.goto("/");
  const url = "https://" + siteDomain() + "/";
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    url,
  );
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    "content",
    url,
  );
});

const base: Poster = {
  format: "post",
  template: "chapter",
  year: 2035,
  palette: 0,
  title: "Смена профессии",
  text: "Хочу научиться проектировать дома и закончить первый проект в новом городе.",
  name: "Саша",
  tags: ["Архитектура", "Обучение", "Новая роль"],
  photo: false,
};

test("Четыре шаблона, оба формата и маска только для личного фото", async ({}, info) => {
  const templates = ["chapter", "letter", "vector", "timeline"] as const;
  for (const format of ["post", "story"] as const) {
    for (const [index, template] of templates.entries()) {
      const photo = format === "story";
      const file = await cardPng({
        ...base,
        template,
        format,
        photo,
        palette: (index % 3) as Poster["palette"],
      });
      if (!file) throw Error(template);
      const image = sharp(file);
      const meta = await image.metadata();
      expect(meta.width).toBe(1080);
      expect(meta.height).toBe(format === "story" ? 1920 : 1350);
      await writeFile(info.outputPath(template + "-" + format + ".png"), file);
      await image
        .resize(390)
        .png()
        .toFile(info.outputPath(template + "-" + format + "-small.png"));
      const { x, y, size } = photoSlot(format);
      const rgba = await sharp(file).ensureAlpha().raw().toBuffer();
      const alpha = (x: number, y: number) => rgba[(x + y * 1080) * 4 + 3];
      expect(alpha(x + size / 2, y + size / 2)).toBe(photo ? 0 : 255);
      expect(alpha(x - 2, y + size / 2)).toBe(255);
      expect(alpha(x + size + 2, y + size / 2)).toBe(255);
    }
  }
});

test("Кириллица, угловые скобки и подпись длиной 120 символов", async ({}, info) => {
  const file = await cardPng({
    ...base,
    title: "Долгосрочный горизонт планирования",
    name: "Татьяна <3",
    text: "Хочу участвовать в международных научных проектах и проводить больше времени в поездках по России. 🗺️ Хочу увидеть Байкал.".slice(
      0,
      120,
    ),
    tags: ["Научные публикации", "Смена профессии", "Географические карты"],
  });
  expect(file).toBeTruthy();
  await sharp(file!).resize(390).png().toFile(info.outputPath("long.png"));
});

const make = (fields: Record<string, unknown>) =>
  POST(
    new Request("http://localhost:3000/card", {
      method: "POST",
      headers: { "x-alter": "1" },
      body: JSON.stringify({
        id: "67200000-0000-0000-0000-000000000001",
        horizon: 9,
        template: "chapter",
        format: "story",
        text: "",
        name: "",
        ...fields,
      }),
    }),
  );
test("Проверка полей карточки до обращения к API", async () => {
  for (const fields of [
    { horizon: 2 },
    { palette: "1" },
    { palette: 3 },
    { photo: "data:image/png" },
    { imageURL: "https://example.com/image" },
    { line: "а".repeat(121) },
    { title: "abc\u0000d" },
    { tags: ["a", "b", "c", "d"] },
    { template: "unknown" },
    { resolution: "other" },
    { resolution: "__proto__" },
    { resolution: "work", weeklyMinutes: 120 },
    { weeklyMinutes: 10081 },
    { weeklyMinutes: 0 },
  ]) {
    expect((await make(fields)).status).toBe(400);
  }
  expect((await make({ line: "ф".repeat(1900) })).status).toBe(413);
});
test("Право доступа к шаблонам и акцент на выбранном годе", async ({}, info) => {
  const originalFetch = globalThis.fetch;
  try {
    // Exercise the real Next handler while swapping only the Go permission check.
    globalThis.fetch = async (_, options) => {
      expect(options?.body).toBeUndefined();
      return Response.json({ templates: ["chapter"] });
    };
    for (const template of ["letter", "vector", "timeline"]) {
      expect((await make({ template })).status).toBe(403);
    }
    globalThis.fetch = async () =>
      Response.json({ templates: ["chapter", "letter", "vector", "timeline"] });
    const years = [2027, 2029, 2030, 2035, 2045];
    for (const year of years) {
      const response = await make({
        horizon: year - 2026,
        template: "timeline",
        format: "post",
        title: base.title,
        line: base.text,
        tags: base.tags,
        name: base.name,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      const png = Buffer.from(await response.arrayBuffer());
      await sharp(png)
        .resize(390)
        .png()
        .toFile(info.outputPath("timeline-" + year + ".png"));
      const graphic = art({ ...base, template: "timeline", year }, 250, 770);
      expect(graphic).toMatch(
        new RegExp('font-size="78"[^>]*>' + year + "</text>"),
      );
      expect(graphic).toContain(">2026</text>");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
test("Доля полной недели и точная сумма за 52 недели", () => {
  expect(timeBudget(120)).toMatchObject({
    share: "1,2%",
    annual: "104 ч",
    condition: "Если выделять по 2 ч каждую из 52 недель",
  });
  expect(timeBudget(1)).toMatchObject({ share: "<0,1%", annual: "52 мин" });
  expect(timeBudget(10).share).toBe("<0,1%");
  expect(timeBudget(11).share).toBe("0,1%");
  expect(timeBudget(10074).share).toBe("99,9%");
  expect(timeBudget(10075).share).toBe("<100%");
  expect(timeBudget(10079)).toMatchObject({
    share: "<100%",
    annual: "8 735 ч 8 мин",
  });
  expect(timeBudget(10080)).toMatchObject({ share: "100%", annual: "8 736 ч" });
  for (const n of [0, -1, 1.5, 10081])
    expect(() => timeBudget(n)).toThrow(RangeError);
  expect(timeBudget(120).totals).toEqual(
    Array.from({ length: 52 }, (_, i) => (i + 1) * 120),
  );
});

test("Личная шкала в четырёх стилях при разной длине подписи", async ({}, info) => {
  const templates = ["chapter", "letter", "vector", "timeline"] as const;
  const dense = {
    title: "Долгосрочный горизонт планирования",
    name: "Александра Сергеевна Миронова",
    text: "Хочу участвовать в международных научных проектах и проводить больше времени в поездках по России. 🗺️ Хочу увидеть Байкал.".slice(
      0,
      120,
    ),
    tags: ["Научные публикации", "Смена профессии", "Географические карты"],
  };
  for (const format of ["post", "story"] as const) {
    for (const [index, template] of templates.entries()) {
      const weeklyMinutes = [120, 1, 10079, 10080][index];
      const image = await cardPng({
        ...base,
        ...(index >= 2 ? dense : {}),
        template,
        format,
        weeklyMinutes,
        palette: (index % 3) as Poster["palette"],
        photo: index === 2,
      });
      if (!image) throw Error(template + "-" + format);
      const name = "metric-" + template + "-" + format;
      await writeFile(info.outputPath(name + ".png"), image);
      await sharp(image)
        .resize(390)
        .png()
        .toFile(info.outputPath(name + "-small.png"));
      // Sample the lower-right surface just outside the chart and its text.
      const pixels = await sharp(image)
        .extract({
          left: 710,
          top: format === "story" ? 1459 : 1081,
          width: 1,
          height: 1,
        })
        .removeAlpha()
        .raw()
        .toBuffer();
      expect(pixels[0]).toBeLessThan(140);
    }
  }
});
test("Доля первой новогодней цели в выборке, источник и маска фото", async ({}, info) => {
  const cases = [
    ["work", "Работа и учёба", 4],
    ["family", "Друзья и семья", 2],
    ["hobby", "Хобби", 1],
  ] as const;
  for (const [index, [resolution, label, percent]] of cases.entries()) {
    const note = resolutionNote(resolution);
    expect(note).toMatchObject({ label, percent });
    expect(note.finding).toContain("первой новогодней цели");
    expect(note.finding).toContain(percent + "% опрошенных");
    expect(note.source).toContain("1 062");
    expect(note.source).toContain("doi.org/10.1371/journal.pone.0234097");
    for (const format of ["post", "story"] as const) {
      const photo = format === "story";
      const poster: Poster = {
        ...base,
        format,
        photo,
        resolution,
        palette: index as Poster["palette"],
        template: (["chapter", "letter", "vector"] as const)[index],
      };
      const png = await cardPng(poster);
      if (!png) throw Error(resolution);
      const slot = photoSlot(format);
      const pixel = await sharp(png)
        .ensureAlpha()
        .extract({
          left: slot.x + slot.size / 2,
          top: slot.y + slot.size / 2,
          width: 1,
          height: 1,
        })
        .raw()
        .toBuffer();
      expect(pixel[3]).toBe(photo ? 0 : 255);
      const name = "topic-" + resolution + "-" + format;
      await writeFile(info.outputPath(name + ".png"), png);
      await sharp(png)
        .resize(390)
        .png()
        .toFile(info.outputPath(name + "-small.png"));
      if (resolution === "work" && format === "post") {
        const originalFetch = globalThis.fetch;
        try {
          globalThis.fetch = async () =>
            Response.json({ templates: ["chapter"] });
          const { title, text, name, tags } = poster;
          const response = await make({
            title,
            text,
            name,
            tags,
            resolution,
            format,
          });
          expect(response.status).toBe(200);
          expect(Buffer.from(await response.arrayBuffer()).equals(png)).toBe(
            true,
          );
        } finally {
          globalThis.fetch = originalFetch;
        }
      }
    }
  }
});

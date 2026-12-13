import { test, expect } from "@playwright/test";
import { calendar } from "../lib/calendar";

test("Календарь на 90 дней отделяет личный текст и экранирует переносы", () => {
  const date = new Date(2026, 11, 30, 23, 59);
  const basic = calendar(undefined, date);
  expect(basic).not.toContain("DESCRIPTION");
  expect(basic.match(/DTSTART;VALUE=DATE:\d+/g)).toEqual([
    "DTSTART;VALUE=DATE:20270106",
    "DTSTART;VALUE=DATE:20270129",
    "DTSTART;VALUE=DATE:20270330",
  ]);
  const privatePlan = calendar(
    ["А".repeat(75) + "🌱\r\nBEGIN:VALARM", "Б, В; Г", "Шаг третий"],
    date,
  );
  for (const line of privatePlan.split("\r\n"))
    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  expect(privatePlan).not.toContain("\r\nBEGIN:VALARM");
  expect(privatePlan.replaceAll("\r\n ", "")).toContain("🌱\\nBEGIN:VALARM");
  expect(privatePlan).toContain("Б\\, В\\; Г");
  expect(privatePlan.match(/BEGIN:VEVENT/g)).toHaveLength(3);
});

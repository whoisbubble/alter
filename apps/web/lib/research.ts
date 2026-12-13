import type { Source } from "./api";
export async function published(): Promise<Source[] | null> {
  const url =
    (process.env.API_INTERNAL_URL || "http://127.0.0.1:8080") +
    "/api/v1/research/sources";
  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(2200),
    });
    if (res.ok) return await res.json();
  } catch {
    /* The public landing page remains available during database maintenance. */
  }
  return null;
}
export const topics: Record<string, string> = {
  course: "План занятий",
  holiday: "План первого шага",
  goals: "Постановка целей",
  future: "Образ будущего",
  activity: "План физической активности",
  spacing: "Обучение с интервалами",
  adjustment: "Пересмотр цели",
  intent: "Планирование действий",
  monitor: "Как отслеживать прогресс",
  habit: "Формирование привычек",
  pauses: "Короткие перерывы",
  plan: "Что делать, если планы меняются",
  quiz: "Самопроверка в учёбе",
  time: "Управление временем",
  resolutions: "Новогодние цели",
};

import { expect, test } from "@playwright/test";
import type { Profile } from "../lib/api";
import { planCheck } from "../lib/plan-check";

const profile: Profile = {
  age: 0,
  name: "",
  occupation: "",
  goal: "Хочу изучать английский по часу каждый день",
  routine: "",
  resource: "",
  barrier: "",
  priorities: ["Обучение"],
  dream: "",
  minutes: 120,
};

const check = (patch: Partial<Profile> = {}) =>
  planCheck({ ...profile, ...patch });
const neutral = "Что проверить на первой неделе";

test("Дневной план сопоставляется с недельным бюджетом, минуты округляются вниз", () => {
  const { heading, items } = check();
  expect(heading).toBe("На что обратить внимание");
  expect(items).toHaveLength(1);
  expect(items[0].detail).toContain("7 × 60 мин = 420 мин");
  expect(items[0].detail).toContain("120 мин");
  expect(items[0].action).toContain("17 мин");
  expect(check({ minutes: 6 }).items[0].action).not.toContain("0 мин");
});

test("Разные способы записать частоту и длительность дают верный итог", () => {
  for (const [goal, total] of [
    ["По часу каждый день", 420],
    ["Каждый день по часу", 420],
    ["Читать ежедневно 30 минут", 210],
    ["Учить английский по полчаса по будням", 150],
    ["Заниматься по полтора часа 3 раза в неделю", 270],
    ["Плавать 5 раз в неделю по 45 мин.", 225],
    ["Рисовать по 2 ч каждый день", 840],
    ["Я хочу читать по два часа каждый день", 840],
  ] as const) {
    expect(check({ goal }).items[0].detail, goal).toContain(
      "= " + total + " мин",
    );
    expect(check({ goal, minutes: total }).heading, goal).toBe(neutral);
    expect(check({ goal, minutes: total + 1 }).heading, goal).toBe(neutral);
  }
});

test("Пропуск времени не считается нулевым бюджетом", () => {
  const [estimate] = check({ minutes: 0 }).items;
  expect(estimate.detail).toContain("420 мин");
  expect(estimate.action).toContain("календарь");
  expect(check({ goal: "Сменить профессию", minutes: 0 }).heading).toBe(
    neutral,
  );
});

test("Отрицания, время в пути, прошлое и неоднозначные фразы не порождают предупреждений", () => {
  for (const goal of [
    "Не хочу заниматься по часу каждый день",
    "Читать не по часу каждый день",
    "Читать по часу не каждый день",
    "Раньше читала по часу каждый день",
    "Сократить дорогу на час каждый день",
    "Читать по часу каждый день или 2 часа по субботам",
    "Заниматься до часа каждый день",
    "Хочу тратить на дорогу по часу каждый день",
    "Хочу читать по часу каждый день кроме выходных",
    "Читать по 15–60 минут каждый день",
    "Спать 8 часов каждый день",
  ]) {
    expect(check({ goal }).heading, goal).toBe(neutral);
  }
  expect(
    check({
      goal: "Выучить английский",
      routine: "Гуляю по часу каждый день",
      past: profile.goal,
      barrier: "Нехватки опыта нет",
      resource: profile.goal,
    }).heading,
  ).toBe(neutral);
});

test("Сначала идут расчёт и практическая помощь, в выводе нет личных полей", () => {
  const answers = {
    routine: "Работаю по сменам",
    barrier: "Нет опыта работы с приложениями",
    resource: "Коллега готова посмотреть мои первые проекты",
    name: "Ксения",
  };
  const result = check(answers);
  expect(result.items).toHaveLength(2);
  expect(result.items[0].detail).toContain("420 мин");
  expect(result.items[1].action).toContain("черновик");
  for (const value of [...Object.values(answers), profile.goal])
    expect(JSON.stringify(result)).not.toContain(value);
  expect(
    check({ ...answers, resource: "Коллега не может помочь" }).items[1].action,
  ).not.toContain("черновик");
});

test("Указанный график и перерывы дают разные советы", () => {
  const goal = "Сменить профессию";
  const { items } = check({
    goal,
    routine: "Сменный график",
    barrier: "Часто отвлекаюсь",
  });
  expect(items[0].action).toContain("записи");
  expect(items[1].action).toContain("запасной день");
  expect(
    check({ goal, routine: "Не работаю по сменам", barrier: "Не отвлекаюсь" })
      .heading,
  ).toBe(neutral);
});

test("Проверка нехватки времени учитывает доступный вечер, не повторяя ответ", () => {
  const resource = "Есть планшет и свободный вечер";
  const { items } = check({
    goal: "Нарисовать открытку",
    minutes: 90,
    resource,
    barrier: "Не хватает времени",
  });
  expect(items[0].title).toContain("вечера");
  expect(items[0].action).toContain("45 мин");
  expect(JSON.stringify(items)).not.toContain(resource);
  expect(check({ barrier: "Не хватает времени" }).items).toHaveLength(1);
});

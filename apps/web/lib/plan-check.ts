import type { Profile } from "./api";

type Check = { title: string; detail: string; action: string };

function normalized(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!]+$/, "");
}

// Count only a specific commitment in the goal. Time spent on another
// routine, a former habit or a commute doesn't belong to the weekly budget.
function schedule(goal: string) {
  const text = normalized(goal);
  const duration =
    /(?:^| )(?:по )?(?:часу?|полчаса|полтора часа|два часа|[1-9]\d{0,2} *(?:минут(?:у|ы)?|мин|час(?:а|ов)?|ч))(?= |$)/u;
  const frequency =
    /(?:^| )(?:каждый день|ежедневно|по будням|[2-4] раза в неделю|[5-7] раз в неделю)(?= |$)/u;
  const span = text.match(duration);
  const pace = text.match(frequency);
  if (!span || !pace) return;
  const activity = normalized(
    text.replace(span[0], " ").replace(pace[0].trim(), " "),
  );
  if (activity) {
    if (
      !/^(?:(?:(?:я )?хочу|планирую|буду|начать) )?(?:заниматься|тренироваться|бегать|читать|учиться|учить|изучать|рисовать|писать|практиковаться|плавать|гулять|уделять|выделять|выделить|посвящать)(?: [а-яёa-z]+){0,4}$/u.test(
        activity,
      )
    )
      return;
    if (
      /(?:^| )(?:не|нет|ни|без|или|но|и|вместо|раньше|уже|меньше|больше|до|от|около|максимум|минимум|хотя|почти|если|часа?|минут|кроме|через|всего|хватает|было|перестать|сейчас|дороге|дорогу|путь|сократить|экономить|освободить|могу|выходных)(?: |$)/u.test(
        activity,
      )
    )
      return;
  }
  const time = span[0].trim().replace(/^по /, "");
  const count = pace[0].trim();
  const days = count === "по будням" ? 5 : parseInt(count, 10) || 7;
  const phrases: Record<string, number> = {
    полчаса: 30,
    "полтора часа": 90,
    "два часа": 120,
    час: 60,
    часу: 60,
  };
  const perDay =
    phrases[time] ?? parseInt(time, 10) * (time.includes("ч") ? 60 : 1);
  if (perDay > 1440) return;
  return { days, perDay, total: days * perDay };
}

function timing(p: Profile): Check | undefined {
  const plan = schedule(p.goal);
  if (plan) {
    const { days, perDay, total } = plan;
    const calculation =
      days + " × " + perDay + " мин = " + total + " мин в неделю.";
    if (!p.minutes)
      return {
        title: "Сколько времени займёт план?",
        detail: calculation,
        action:
          "Откройте календарь на ближайшую неделю. В какие дни удастся выделить столько времени?",
      };
    if (total > p.minutes) {
      const shorter = Math.floor(p.minutes / days);
      return {
        title: "На план нужно больше времени",
        detail: calculation + " Вы отвели " + p.minutes + " мин.",
        action:
          shorter > 0
            ? "Чтобы сохранить ритм, попробуйте по " +
              shorter +
              " мин за раз. Что вы успеете за это время?"
            : "Начните с одной короткой пробы и засеките, сколько она займёт.",
      };
    }
  }

  if (
    /^(?:(?:мешает )?(?:мало|нет|не хватает|нехватка) (?:свободного )?времени|времени (?:нет|мало|не хватает)|не успеваю)$/u.test(
      normalized(p.barrier),
    )
  ) {
    const evening =
      /^(?:есть )?(?:[а-яёa-z]+ и )?(?:один )?свободный вечер(?: в неделю)?$/u.test(
        normalized(p.resource),
      );
    return {
      title: evening ? "Хватит ли одного вечера?" : "Когда получится начать?",
      detail: evening
        ? "Прикиньте, сколько времени останется вечером после обычных дел. Включите в расчёт подготовку."
        : "Найдите в календаре ближайший свободный промежуток. Выберите часть задачи, которую можно сделать за это время.",
      action:
        p.minutes >= 2 && p.minutes <= 1440
          ? evening
            ? "Поставьте таймер на " +
              Math.floor(p.minutes / 2) +
              " мин. Когда он прозвенит, оцените, что успеете до конца вечера."
            : "Если " +
              p.minutes +
              " мин подряд найти трудно, попробуйте два подхода по " +
              Math.floor(p.minutes / 2) +
              " мин в разные дни."
          : "Если времени мало, начните с подготовки. Соберите всё, что понадобится для первой попытки.",
    };
  }
}

function experience(p: Profile): Check | undefined {
  const barrier = normalized(p.barrier);
  if (
    !/^(?:(?:мешает )?(?:мало|нет|не хватает|нехватка|недостаток) (?:практического |нужного )?(?:опыта|практики)|опыта (?:нет|мало|не хватает))(?: |$)/u.test(
      barrier,
    )
  )
    return;
  const feedback =
    /^(?:коллега|друг|подруга|наставник|наставница) (?:готова?|может|согласил(?:ся|ась)) (?:посмотреть|проверить|оценить|разобрать)(?: |$)/u.test(
      normalized(p.resource),
    );
  return {
    title: "Как набраться опыта",
    detail:
      "Выберите небольшую задачу, которую ещё не пробовали решать самостоятельно.",
    action: feedback
      ? "Покажите черновик тому, кто предложил помощь. Спросите, что стоит поправить в первую очередь."
      : "Найдите пример. Попробуйте повторить его по памяти и посмотрите, на каком шаге понадобилась подсказка.",
  };
}

function interruption(p: Profile): Check | undefined {
  if (
    /^(?:часто |постоянно )?(?:отвлекаюсь|отвлекают|приходится прерываться|отвлекают звонки|отвлекают уведомления|меня отвлекают)$/u.test(
      normalized(p.barrier),
    )
  )
    return {
      title: "Как вернуться к делу после паузы",
      detail:
        "Если придётся прерваться, запишите, на чём остановились и что нужно сделать дальше.",
      action:
        "Вернитесь к записи чуть позже. Хватает ли одной строки, чтобы продолжить?",
    };
}

function routine(p: Profile): Check | undefined {
  if (
    /^(?:работаю по сменам|работаю посменно|(?:у меня )?(?:сменный|плавающий) график)(?: работы)?$/u.test(
      normalized(p.routine),
    )
  )
    return {
      title: "Как вписать цель в график",
      detail:
        "Если график меняется, удобный день на этой неделе может оказаться занят на следующей.",
      action:
        "Отметьте в расписании время для первой пробы и один запасной день.",
    };
}

export function planCheck(profile: Profile) {
  const items = [
    timing(profile),
    experience(profile),
    interruption(profile),
    routine(profile),
  ]
    .filter((item): item is Check => Boolean(item))
    .slice(0, 2);
  if (items.length) return { heading: "На что обратить внимание", items };
  const trial = profile.minutes
    ? {
        title: "Сколько займёт одно дело?",
        detail:
          "Засеките время вместе с подготовкой. Удастся ли уложиться в " +
          profile.minutes +
          " мин, которые вы отвели на неделю?",
        action:
          "Если дело затянется, отметьте, на чём можно остановиться и продолжить в другой день.",
      }
    : {
        title: "Сколько времени заложить?",
        detail:
          "Выберите одно дело для первой пробы. Запишите, когда начали и когда закончили.",
        action:
          "Если захотите повторить, найдите в календаре такой же свободный промежуток.",
      };
  return { heading: "Что проверить на первой неделе", items: [trial] };
}

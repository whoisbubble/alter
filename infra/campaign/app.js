"use strict";
const $ = (selector) => document.querySelector(selector);
const canvas = $("#poster");
const ctx = canvas.getContext("2d");
const goals = {
  work: {
    title: "Новая профессия",
    line: "К декабрю у меня в портфолио может появиться первый проект.",
    step: "Откройте вакансию мечты. Выберите одну задачу из описания и придумайте, как показать её на небольшом примере.",
    colors: ["#e6e5ff", "#a3c8ff", "#5a32e2", "#221450"],
  },
  art: {
    title: "Творчество",
    line: "В декабре я листаю свой альбом. В нём целый год в рисунках.",
    step: "Нарисуйте то, что видно из вашего окна. Поставьте дату. Через неделю вернитесь к тому же виду и найдите одну перемену.",
    colors: ["#ffe9e8", "#ffb5a3", "#b02472", "#42143b"],
  },
  sport: {
    title: "Движение",
    line: "В декабре у меня есть любимый маршрут для прогулок после работы.",
    step: "Отметьте на карте место рядом с домом, где давно хотелось побывать. Выберите удобный день для короткой прогулки.",
    colors: ["#effad7", "#93eed6", "#008577", "#063e41"],
  },
  family: {
    title: "Близкие",
    line: "К декабрю у нас появляется традиция встречаться по воскресеньям.",
    step: "Вспомните, с кем давно не виделись. Предложите два удобных дня для встречи или звонка.",
    colors: ["#fff0c7", "#ffcca6", "#d04b22", "#532031"],
  },
};
let goal = "work";
let minutes = 120;

function poster(item, amount, calculation, weeks) {
  const [light, mid, bright, dark] = item.colors;
  const text = (
    value,
    x,
    y,
    size,
    weight = 760,
    color = dark,
    align = "left",
    max = 928,
  ) => {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.font = weight + " " + size + "px Manrope, Arial, sans-serif";
    ctx.fillText(value, x, y, max);
  };
  const backdrop = ctx.createLinearGradient(0, 0, 500, 1650);
  backdrop.addColorStop(0, light);
  backdrop.addColorStop(0.4, mid);
  backdrop.addColorStop(0.7, light);
  backdrop.addColorStop(1, "white");
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, 1080, 1920);
  text("ALTER", 72, 137, 64, 800);
  text("by bostoncrew", 300, 135, 32, 590);
  text("Мой год", 1008, 135, 39, 700, dark, "right");

  // A fan of curves sweeps behind and in front of the year.
  for (let n = 0; n < 148; n++) {
    if (n === 78) text("2027", 540, 687, 420, 800, dark, "center", 970);
    const t = n / 147;
    ctx.beginPath();
    ctx.moveTo(-20, 250 + t * 660);
    ctx.bezierCurveTo(
      350,
      1200 - t * 500,
      770,
      30 + t * 1400,
      1120,
      730 - t * 500,
    );
    ctx.lineWidth = n === 147 ? 5 : 2;
    ctx.strokeStyle =
      n === 147 ? "white" : n < 78 ? bright + "55" : bright + "aa";
    ctx.stroke();
  }
  for (const [x, y, r] of [
    [884, 336, 58],
    [280, 788, 37],
    [128, 452, 21],
  ]) {
    const pearl = ctx.createRadialGradient(
      x - 0.35 * r,
      y - 0.5 * r,
      1,
      x,
      y,
      r,
    );
    ["white", mid, bright, dark, light].forEach((c, i) =>
      pearl.addColorStop([0, 0.36, 0.67, 0.91, 1][i], c),
    );
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = pearl;
    ctx.fill();
  }
  text(item.title, 72, 1000, 86);
  ctx.font = "560 55px Manrope, Arial, sans-serif";
  const lines = [""];
  for (const word of item.line.split(" ")) {
    const current = (lines.at(-1) + " " + word).trim();
    if (ctx.measureText(current).width > 928) lines.push(word);
    else lines[lines.length - 1] = current;
  }
  lines.forEach((v, i) => text(v, 72, 1100 + 74 * i, 55, 560));
  ctx.beginPath();
  ctx.roundRect(64, 1330, 952, 340, 58);
  ctx.fillStyle = dark;
  ctx.fill();
  text(amount, 115, 1483, 119, 800, "white", "left", 370);
  text(calculation, 115, 1587, 44, 610, "white");
  for (let n = 0; n < 52; n++) {
    const height = 25 + n * 2.7;
    ctx.fillStyle = n < weeks ? mid : "#ffffff42";
    ctx.fillRect(553 + 7.82 * n, 1527 - height, 5.4, height);
  }
  text("Год по неделям", 957, 1587, 38, 580, light, "right");
  text("На что ты найдёшь время?", 72, 1782, 58, 760);
  text("bostoncrew.ru/2027", 72, 1855, 43, 750, dark);
  canvas.setAttribute(
    "aria-label",
    item.title + ". " + amount + ". " + calculation + ". " + item.line,
  );
}

function update() {
  const weeks = 52 - Number($("#pause").value);
  const weekWord = [52, 44].includes(weeks) ? "недели" : "недель";
  const time = minutes === 30 ? "30 мин" : minutes / 60 + " ч";
  const calculation = time + " × " + weeks + " " + weekWord;
  const hours = (minutes * weeks) / 60 + " ч";
  const title = {
    30: "Что вам дадут 30 минут",
    60: "Что вам даст час",
    120: "Что вам дадут два часа",
    240: "Что вам дадут четыре часа",
  };
  $("h1").textContent = title[minutes] + " в неделю?";
  $("#hours").textContent = hours;
  $("#calculation").textContent = calculation;
  $("#scene").textContent = goals[goal].line;
  $("#first-step").textContent = goals[goal].step;
  $("#notice").textContent = "";
  poster(goals[goal], hours, calculation, weeks);
}
for (const key of ["goal", "time"]) {
  const group = $("#" + key);
  group.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (key === "goal") goal = button.dataset.goal;
    else minutes = Number(button.dataset.minutes);
    for (const option of group.querySelectorAll("button"))
      option.setAttribute("aria-pressed", String(option === button));
    update();
  });
}
$("#pause").addEventListener("change", update);
const filename = "alter-2027.png";
function file(blob) {
  return new File([blob], filename, { type: "image/png" });
}
$("#download").addEventListener("click", () => {
  canvas.toBlob((blob) => {
    if (!blob) {
      $("#notice").textContent = "Не удалось создать файл. Попробуйте ещё раз.";
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }, "image/png");
});
$("#share").addEventListener("click", () => {
  canvas.toBlob(async (blob) => {
    try {
      if (!blob) throw new Error();
      await navigator.share({ files: [file(blob)] });
    } catch (error) {
      if (error.name !== "AbortError")
        $("#notice").textContent =
          "Скачайте карточку и отправьте файл из галереи.";
    }
  }, "image/png");
});
update();
document.fonts.ready.then(() => {
  update();
  $("#download").disabled = false;
  if (navigator.share && navigator.canShare?.({ files: [file(new Blob())] }))
    $("#share").hidden = false;
});

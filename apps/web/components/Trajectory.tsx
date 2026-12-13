"use client";
import { useId, useRef, useState, type CSSProperties } from "react";
import { Pause, Play } from "lucide-react";
import s from "./Trajectory.module.css";

const points = [
  [
    2026,
    16,
    56,
    "Настоящее",
    "Вы ведёте проекты и хотите перейти в аналитику. На учёбу есть два часа в неделю.",
  ],
  [
    2027,
    32,
    38,
    "Ближайшие изменения",
    "Вы берёте знакомую задачу и пробуете решить её как аналитик. Появляется первая работа для портфолио.",
  ],
  [
    2030,
    50,
    68,
    "Развитие",
    "Если вам понравится работа с данными, можно взять на себя аналитику целого проекта.",
  ],
  [
    2035,
    68,
    31,
    "Альтернативные траектории",
    "К этому времени можно углубиться в анализ данных или собрать команду и руководить проектами.",
  ],
  [
    2045,
    86,
    16,
    "Долгосрочный горизонт",
    "Что хотелось бы сохранить к этому времени — свободу выбирать проекты или возможность передавать свой опыт?",
  ],
] as const;
// The vertical position is sampled from the second curve at the same five years.
const independentY = [56, 61, 36, 43, 48];
const secondPath = [
  "Вы ведёте проекты и хотите попробовать брать заказы самостоятельно. На это есть два часа в неделю.",
  "На знакомом проекте вы находите задачу для первой консультации. Удастся ли уложиться в те же два часа в неделю?",
  "Если появятся повторные заказы, можно выделить один день в неделю на собственную практику.",
  "Можно ограничиться кругом постоянных клиентов или пригласить в команду второго специалиста.",
  "Как выглядела бы ваша неделя, если бы вы сами выбирали, когда и с кем работать?",
];
const paths = [
  "M-50 135 C55 118 106 208 192 179 C263 154 296 102 384 122 S520 240 600 218 S726 114 816 99 S954 68 1032 51 S1178 68 1280 -28",
  "M192 179 C290 155 331 224 470 179 S630 52 747 100 S904 236 1046 144 S1170 128 1270 82",
  "M192 179 C322 137 366 251 525 250 S794 100 938 186 S1091 335 1280 154",
  "M192 179 C398 114 482 176 570 149 S686 125 828 186 S1095 155 1260 236",
];
function filament(i: number, side: number) {
  const v = i / 18;
  const y = (a: number, b: number) => Math.round(a + v * b);
  if (side === 0)
    return `M-50 ${y(135, 62)} C55 ${y(118, -76)} 106 ${y(208, 33)} 192 179 C263 ${y(154, -17)} 296 ${y(102, 44)} 384 ${y(122, 9)} S520 ${y(240, -80)} 600 ${y(218, -10)} S726 ${y(114, 45)} 816 ${y(99, 4)} S954 ${y(68, -62)} 1032 ${y(51, 4)} S1178 ${y(68, 16)} 1280 ${y(-28, 136)}`;
  if (side === 1)
    return `M192 179 C290 ${y(155, 20)} 331 ${y(224, -42)} 470 ${y(179, -38)} S630 ${y(52, 54)} 747 ${y(100, 5)} S904 ${y(236, 53)} 1046 ${y(144, -18)} S1170 ${y(128, -92)} 1270 ${y(82, 74)}`;
  return `M192 179 C322 ${y(137, 53)} 366 ${y(251, 90)} 525 ${y(250, 14)} S794 ${y(100, 79)} 938 ${y(186, 11)} S1091 ${y(335, -108)} 1280 ${y(154, -94)}`;
}
const threads = [0, 1, 2].map((j) =>
  Array.from({ length: 37 }, (_, i) => filament(i - 18, j)).join(" "),
);
const tones = [
  ["#b0c9ff", "#6541ef", "#8679fc", "#8971ff"],
  ["#baa8ff", "#979cff", "#5a8bf6", "#7bc4ef"],
  ["#b89ef9", "#8789f4", "#3baec8", "#6bcebc"],
  ["#d7c3ff", "#ae7df7", "#c292fb", "#82b7ff"],
];
const sparks = Array.from({ length: 92 }, (_, i) => ({
  x: (i * 193) % 1200,
  y: 50 + ((i * i * 73 + 17) % 229),
  r: 0.55 + (i % 5) * 0.25,
}));
export function Trajectory() {
  const [active, select] = useState(0);
  const [own, branch] = useState(false);
  const [paused, pause] = useState(false);
  const ref = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  function toggle() {
    if (paused) ref.current?.unpauseAnimations();
    else ref.current?.pauseAnimations();
    pause(!paused);
  }
  return (
    <div
      className={s.orbit}
      aria-label="Пример визуализации жизненных траекторий"
      role="group"
    >
      <div className={s.field}>
        <svg
          ref={ref}
          className={s.waves}
          viewBox="0 0 1200 320"
          width="1200"
          height="320"
          preserveAspectRatio="none"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            {tones.map((colors, i) => (
              <linearGradient key={i} id={uid + i}>
                {colors.map((c, k) => (
                  <stop key={k} offset={k / 3} stopColor={c} />
                ))}
              </linearGradient>
            ))}
            <radialGradient id={uid + "light"}>
              <stop stopColor="white" />
              <stop offset=".35" stopColor="#fff" />
              <stop offset=".7" stopColor="#ceceff" stopOpacity=".6" />
              <stop offset="1" stopColor="#9380ff" stopOpacity="0" />
            </radialGradient>
          </defs>
          {sparks.map(({ x, y, r }, i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={r}
              fill={i % 3 ? "#fff" : "#9482ee"}
              opacity={i % 3 ? ".9" : ".55"}
            />
          ))}
          {threads.map((d, i) => (
            <path
              key={i}
              d={d}
              stroke={"url(#" + uid + i + ")"}
              strokeOpacity=".25"
              strokeWidth=".82"
            />
          ))}
          {paths.map((d, i) => (
            <g key={i}>
              <path
                d={d}
                stroke={"url(#" + uid + i + ")"}
                strokeWidth={i === (own ? 1 : 0) ? 8 : 4}
                opacity=".26"
              />
              <path
                d={d}
                stroke={"url(#" + uid + i + ")"}
                strokeWidth={i === (own ? 1 : 0) ? 3.8 : 2}
              />
              <path
                d={d}
                stroke="white"
                strokeWidth={i === (own ? 1 : 0) ? 1.5 : 0.85}
              />
              {[0, 1].map((n) => (
                <g key={n} className={s.spark}>
                  <circle
                    className={s.glint}
                    r="10"
                    fill={"url(#" + uid + "light)"}
                  />
                  <circle
                    r="2.6"
                    fill="white"
                    vectorEffect="non-scaling-stroke"
                    stroke="white"
                    strokeWidth="2"
                  />
                  <animateMotion
                    path={d}
                    dur={9 + 2 * i + "s"}
                    begin={(-n * (9 + 2 * i)) / 2 - i + "s"}
                    repeatCount="indefinite"
                  />
                </g>
              ))}
            </g>
          ))}
        </svg>
        {points.map(([date, x, y, label], i) => (
          <button
            type="button"
            className={s.node}
            key={date}
            data-below={own ? i === 1 || i === 3 : i === 2 || i === 4}
            style={
              {
                left: x + "%",
                top: (own ? independentY[i] : y) + "%",
                "--i": i,
              } as CSSProperties
            }
            aria-label={date + " — " + label}
            aria-pressed={i === active}
            onClick={() => select(i)}
          >
            <i aria-hidden />
            <span>
              {date}
              <small>{label}</small>
            </span>
          </button>
        ))}
      </div>
      <div className={s.story}>
        <div className={s.demo}>
          Пример визуализации
          <button
            className={s.toggle}
            aria-label={
              paused ? "Продолжить анимацию" : "Приостановить анимацию"
            }
            type="button"
            onClick={toggle}
          >
            {paused ? <Play size={15} /> : <Pause size={15} />}
          </button>
        </div>
        <div className={s.branches} role="group" aria-label="Варианты будущего">
          <button
            type="button"
            aria-pressed={!own}
            onClick={() => branch(false)}
          >
            Смена профессии
          </button>
          <button type="button" aria-pressed={own} onClick={() => branch(true)}>
            Своё дело
          </button>
        </div>
        <div aria-live="polite" aria-atomic="true" className={s.detail}>
          <div key={active + String(own)}>
            <strong>
              {points[active][0]} <span>{points[active][3]}</span>
            </strong>
            <p>{own ? secondPath[active] : points[active][4]}</p>
          </div>
        </div>
      </div>
      <small className={s.note}>
        Выберите год и сравните два пути одного человека.
      </small>
    </div>
  );
}

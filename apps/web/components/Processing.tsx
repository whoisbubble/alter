"use client";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Pause, Play } from "lucide-react";
import s from "./Processing.module.css";

const stages: Record<string, [string, string]> = {
  accepted: ["PROFILE", "Ответы получены. Ждём начала анализа…"],
  profile: ["PROFILE", "Создаём персональный профиль…"],
  context: ["PROFILE", "Упорядочиваем события и привычки…"],
  sources: ["RESEARCH", "Подбираем исследования…"],
  goals: ["INSIGHTS", "Сопоставляем цели и ограничения…"],
  scenario: ["ENGINE", "Моделируем возможные траектории…"],
  recommendations: ["PATH", "Составляем рекомендации…"],
  validation: ["TIMELINE", "Проверяем сценарий и источники…"],
  retry: ["ENGINE", "Повторяем попытку…"],
};
const modules = [
  "PROFILE",
  "RESEARCH",
  "ENGINE",
  "TIMELINE",
  "INSIGHTS",
  "PATH",
];
const dots = Array.from({ length: 220 }, (_, i) => {
  const v = 1 - (2 * (i + 0.5)) / 220;
  const a = i * 2.399963,
    r = Math.sqrt(1 - v * v);
  const z = r * Math.sin(a);
  return {
    x: (240 + 120 * r * Math.cos(a)).toFixed(2),
    y: (210 + 120 * v).toFixed(2),
    r: (1.35 + 0.68 * z).toFixed(2),
    o: (0.58 + 0.39 * z).toFixed(2),
  };
});
export default function Processing({ stage }: { stage?: string }) {
  const reduced = useReducedMotion();
  const [frozen, stop] = useState(false);
  const [active, label] = stages[stage ?? ""] ?? ["", "Загружаем результат…"];
  return (
    <section className={s.processing}>
      <div className={s.scene} data-paused={frozen} aria-hidden="true">
        <svg viewBox="0 0 480 420" fill="none" width="480" height="420">
          <defs>
            <radialGradient id="glass" cx=".35" cy=".2" r=".83">
              <stop stopColor="#ffffff" />
              <stop offset=".25" stopColor="#ddedff" />
              <stop offset=".56" stopColor="#b5a7ff" />
              <stop offset=".8" stopColor="#7761eb" />
              <stop offset=".95" stopColor="#b6e9da" />
              <stop offset="1" stopColor="#fff" />
            </radialGradient>
            <linearGradient id="shell">
              <stop stopColor="#6552e8" />
              <stop offset=".5" stopColor="white" />
              <stop offset="1" stopColor="#5dc8e1" />
            </linearGradient>
          </defs>
          {[164, 181, 199].map((r) => (
            <circle
              key={r}
              cx="240"
              cy="210"
              r={r}
              stroke="#b5a7ff"
              opacity=".3"
              strokeDasharray={r === 181 ? "3 6" : "none"}
            />
          ))}
          <circle
            cx="240"
            cy="210"
            r="118"
            fill="url(#glass)"
            stroke="white"
            strokeWidth="2"
          />
          <g className={s.core}>
            {Array.from({ length: 24 }, (_, i) => (
              <ellipse
                key={i}
                cx="240"
                cy="210"
                rx="125"
                ry={22 + 2.6 * i}
                transform={"rotate(" + i * 7.5 + " 240 210)"}
                stroke="url(#shell)"
                opacity=".74"
              />
            ))}
            {dots.map((p, i) => (
              <circle
                key={i}
                fill="#ffffff"
                cx={p.x}
                cy={p.y}
                r={p.r}
                opacity={p.o}
              />
            ))}
          </g>
          <g className={s.rings}>
            {[-38, -15, 28].map((v, i) => (
              <g transform={"rotate(" + v + " 240 210)"} key={v}>
                <ellipse
                  cx="240"
                  cy="210"
                  rx={216 - 14 * i}
                  ry={60 + 10 * i}
                  stroke="url(#shell)"
                  strokeWidth="1.6"
                />
                <circle
                  cx={456 - 14 * i}
                  cy="210"
                  r="6"
                  fill="#6652e8"
                  stroke="white"
                  strokeWidth="2"
                />
              </g>
            ))}
          </g>
        </svg>
        {modules.map((m, i) => (
          <span
            key={m}
            className={s.tag}
            data-on={m === active}
            style={{
              left: [50, 83, 83, 50, 17, 17][i] + "%",
              top: [7, 30, 70, 93, 70, 30][i] + "%",
            }}
          >
            ALTER {m}
          </span>
        ))}
      </div>
      <div role="status" aria-live="polite">
        <motion.h1
          key={label}
          initial={reduced ? false : { opacity: 0.4, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}
        >
          {label}
        </motion.h1>
      </div>
      <p>
        Если закроете страницу, анализ продолжится. Результат появится в разделе
        «Мой путь».
      </p>
      {!reduced && (
        <button className="link" onClick={() => stop(!frozen)}>
          {frozen ? (
            <Play size={16} aria-hidden />
          ) : (
            <Pause size={16} aria-hidden />
          )}
          {frozen ? "Продолжить анимацию" : "Приостановить анимацию"}
        </button>
      )}
    </section>
  );
}

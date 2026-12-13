"use client";
import { useState, useRef } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Preview, Profile } from "@/lib/api";
import s from "./ModelOverview.module.css";

const format = new Intl.NumberFormat("ru-RU");
export function ModelOverview({
  profile: p,
  result: a,
  children,
}: {
  profile: Profile;
  result: Preview;
  children: React.ReactNode;
}) {
  const year = a.year;
  const [current, select] = useState(0);
  const start = useRef<[number, number] | null>(null);
  const frames = year
    ? [
        ["Январь", year.january],
        ["Весна", year.spring],
        ["Декабрь", year.december],
      ]
    : [];
  const step = (d: number) =>
    select((i) => (i + frames.length + d) % frames.length);
  const personal = [
    ["Сейчас", p.occupation],
    ["Прошлый опыт", p.past],
    ["Привычки", p.routine],
    ["Что уже есть", p.resource],
    ["Может помешать", p.barrier],
    ["Желаемое будущее", p.dream],
  ].filter((pair) => pair[1]);
  return (
    <>
      {year && (
        <section
          data-slide={current}
          className={s.window}
          aria-label="Сценарий 2027 года"
          aria-roledescription="Карусель"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              step(e.key === "ArrowLeft" ? -1 : 1);
            }
          }}
          onTouchStart={(e) => {
            start.current =
              e.touches.length === 1
                ? [e.touches[0].clientX, e.touches[0].clientY]
                : null;
          }}
          onTouchEnd={(e) => {
            if (!start.current) return;
            const dx = e.changedTouches[0].clientX - start.current[0],
              dy = e.changedTouches[0].clientY - start.current[1];
            start.current = null;
            if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.25)
              step(dx > 0 ? -1 : 1);
          }}
        >
          <div className={s.dial}>
            <svg viewBox="0 0 310 260" aria-hidden="true" fill="none">
              <defs>
                <linearGradient id="track">
                  <stop stopColor="#b6e9da" />
                  <stop offset=".52" stopColor="#fff" />
                  <stop offset="1" stopColor="#7266dd" />
                </linearGradient>
              </defs>
              {Array.from({ length: 38 }, (_, i) => (
                <ellipse
                  key={i}
                  cx="155"
                  cy="130"
                  rx="146"
                  ry={59 + i * 0.72}
                  transform={
                    "rotate(" + (i * 2.85 - 63 + current * 32) + " 155 130)"
                  }
                  stroke="url(#track)"
                  strokeWidth="1.25"
                />
              ))}
            </svg>
            <b>2027</b>
          </div>
          <div className={s.scene}>
            <small>Возможный сценарий</small>
            <h2>{year.title}</h2>
            <div aria-live="polite" aria-atomic="true">
              <div className={s.frame} key={current}>
                <h3>{frames[current][0]}</h3>
                <p>{frames[current][1]}</p>
              </div>
            </div>
            <div className={s.switcher}>
              <button
                type="button"
                className="round"
                aria-label="Предыдущий период"
                onClick={() => step(-1)}
              >
                <ArrowLeft size={18} aria-hidden />
              </button>
              <span>
                {current + 1} из {frames.length}
              </span>
              <button
                type="button"
                className="round"
                aria-label="Следующий период"
                onClick={() => step(1)}
              >
                <ArrowRight size={18} aria-hidden />
              </button>
            </div>
          </div>
        </section>
      )}
      {children}
      <section className={s.profile}>
        <h2>{p.name ? "Профиль • " + p.name : "Ваш профиль"}</h2>
        <p className={s.hint}>Приоритеты из ваших ответов</p>
        <div className={s.priorities}>
          {p.priorities.map((text, i) => (
            <span key={text}>
              {i === 0 && <i aria-hidden />}
              {text}
            </span>
          ))}
        </div>
        {p.minutes > 0 && (
          <p>
            На эту цель у вас{" "}
            <strong>{format.format(p.minutes)} мин в неделю</strong>.
          </p>
        )}
        {personal.length > 0 && (
          <dl>
            {personal.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <section className={s.forecast}>
        <h2>Как может измениться ваша жизнь</h2>
        <ol>
          {a.timeline.map((milestone, i) => (
            <li key={milestone.months}>
              <strong>{["Сейчас", "Через год", "Через три года"][i]}</strong>
              <p>
                {milestone.text
                  .replace(/(\d+) ч 0 мин\./, "$1 ч.")
                  .replace(/(\d+) ч /g, "$1 ч ")}
              </p>
            </li>
          ))}
        </ol>
        {a.portrait && <p className={s.insight}>{a.portrait.insight}</p>}
      </section>
    </>
  );
}

"use client";
import { useState } from "react";
import s from "./Offer.module.css";
export const duration = (m: number) =>
  [
    Math.floor(m / 60) ? Math.floor(m / 60) + " ч" : "",
    m % 60 ? (m % 60) + " мин" : "",
  ]
    .filter(Boolean)
    .join(" ") || "0 мин";
export default function CompareTime({ initial }: { initial: number }) {
  const [minutes, change] = useState(initial || 60);
  const [missed, skip] = useState(4);
  const worked = 52 - missed;
  return (
    <details className="compare">
      <summary>
        <span>А если изменить ритм?</span>
      </summary>
      <p>
        {initial
          ? "За основу взяли время из ваших ответов."
          : "Для примера взяли один час. Укажите удобное вам время."}{" "}
        Проверьте, как повлияют на план поездки, праздники или другие перерывы.
      </p>
      <label>
        Минут в неделю
        <input
          inputMode="numeric"
          name="compareMinutes"
          autoComplete="off"
          value={minutes || ""}
          onChange={(e) =>
            change(
              Math.min(
                10080,
                Number(e.target.value.replace(/\D/g, "").slice(0, 5)),
              ),
            )
          }
        />
      </label>
      <div className="chips">
        {[30, 60, 120, 240].map((m) => (
          <button
            type="button"
            key={m}
            onClick={() => change(m)}
            aria-pressed={minutes === m}
          >
            {duration(m)}
          </button>
        ))}
      </div>
      <p className="tabular-nums" aria-live="polite">
        За 52 недели получится {duration(minutes * 52)}.
        {initial > 0 && initial !== minutes
          ? " В анкете вы указали " +
            duration(initial) +
            " в неделю, или " +
            duration(initial * 52) +
            " за год."
          : ""}
      </p>
      {minutes > 0 && (
        <div className={s.calculator}>
          <label>
            Недели без занятий
            <select
              name="pause"
              value={missed}
              onChange={(e) => skip(Number(e.target.value))}
            >
              {[1, 2, 4, 6, 8, 12, 16, 26].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div aria-live="polite">
            <div className={s.track}>
              <span style={{ width: (100 * worked) / 52 + "%" }} />
            </div>
            <strong>{duration(minutes * worked)}</strong> останется за год
            <p>
              Если пропустить {missed}{" "}
              {missed === 1 ? "неделю" : missed <= 4 ? "недели" : "недель"},
              останется{" "}
              {new Intl.NumberFormat("ru-RU", {
                style: "percent",
                maximumFractionDigits: 1,
              }).format(worked / 52)}{" "}
              от плана. Разница составит {duration(minutes * missed)}.
            </p>
          </div>
        </div>
      )}
      <small>Ответы в анкете останутся прежними.</small>
    </details>
  );
}

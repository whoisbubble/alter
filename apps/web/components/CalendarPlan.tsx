"use client";
import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { calendar } from "@/lib/calendar";
import { saveFile } from "@/lib/api";
import s from "./Offer.module.css";

export default function CalendarPlan({ steps }: { steps: string[] }) {
  const [include, set] = useState(false);
  const [saved, success] = useState(false);
  return (
    <section className={s.calendar}>
      <h3>Три встречи с собой</h3>
      <p>Проверьте, как идут дела, через 7, 30 и 90 дней с сегодняшнего дня.</p>
      <label>
        <input
          type="checkbox"
          checked={include}
          onChange={(e) => {
            set(e.target.checked);
            success(false);
          }}
        />
        Включить текст моих шагов
      </label>
      <small>
        {include
          ? "В общем календаре другие люди могут увидеть текст."
          : "В файле будут только даты и короткие заголовки."}
      </small>
      <button
        type="button"
        className="secondary full"
        onClick={() => {
          saveFile(
            new Blob([calendar(include ? steps : undefined)], {
              type: "text/calendar;charset=utf-8",
            }),
            "alter-90.ics",
          );
          success(true);
        }}
      >
        <CalendarPlus aria-hidden size={19} /> Скачать для календаря
      </button>
      {saved && (
        <p role="status">
          Откройте alter-90.ics в календаре и подтвердите добавление событий.
        </p>
      )}
    </section>
  );
}

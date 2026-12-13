"use client";

import { ExternalChoice } from "./ExternalChoice";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CloudCheck,
  Pencil,
  Route,
} from "lucide-react";
import { api, message, type Draft, type Profile } from "@/lib/api";
import styles from "./Onboarding.module.css";

export const blankProfile: Profile = {
  name: "",
  age: 0,
  occupation: "",
  past: "",
  routine: "",
  priorities: [],
  goal: "",
  dream: "",
  barrier: "",
  resource: "",
  minutes: 0,
};

const example: Profile = {
  name: "Аня",
  age: 33,
  occupation: "Графический дизайнер",
  past: "В прошлом году переехала в другой город",
  routine: "По выходным занимаюсь английским",
  priorities: ["Карьера", "Обучение"],
  goal: "Стать продуктовым дизайнером",
  dream: "Открыть свою студию",
  barrier: "Нет опыта работы с приложениями",
  resource: "Коллега готова посмотреть мои первые проекты",
  minutes: 120,
};

const titles = [
  "Ваша жизнь сейчас",
  "Значимые события прошлого",
  "Ваши привычки и обстоятельства",
  "Амбиции и цели",
  "Ограничения и возможности",
  "Желаемое будущее",
];
const review = titles.length;
const priorities = [
  "Карьера",
  "Близкие",
  "Самостоятельность",
  "Обучение",
  "Творчество",
  "Отдых",
  "Движение",
  "Другое",
];
const occupations = [
  "Работа",
  "Учёба",
  "Свой проект",
  "Поиск работы",
  "Забота о близких",
];

type Field = Exclude<keyof Profile, "age" | "minutes" | "priorities">;

function validField(text = "") {
  return !/[<>]/.test(text);
}

export default function Onboarding({
  commercial = false,
  canSend = false,
  draft,
  previousId,
  onDone,
  exit,
}: {
  draft: Draft | null;
  canSend?: boolean;
  commercial?: boolean;
  previousId?: string;
  onDone: (id: string) => void;
  exit: () => void;
}) {
  const [external, choose] = useState(false);
  const [p, set] = useState(draft?.profile ?? blankProfile);
  const [step, go] = useState(draft?.step ?? 0);
  const [saving, status] = useState("");
  const [error, warn] = useState("");
  const [busy, lock] = useState(false);
  const [original, setOriginal] = useState<Profile | null>(null);
  const [editing, setEditing] = useState(false);
  const invalidAge = p.age !== 0 && (p.age < 18 || p.age > 120);
  const invalidFields = [
    [p.name, p.occupation],
    [p.past],
    [p.routine],
    [p.goal],
    [p.barrier, p.resource],
    [p.dream],
  ].map((row) => row.some((value) => !validField(value)));
  const canSave =
    !invalidAge && p.minutes <= 10080 && !invalidFields.includes(true);
  const keepDraft =
    !!original &&
    Object.values(original).some((v) =>
      Array.isArray(v) ? v.length > 0 : Boolean(v),
    );
  const saveTimer = useRef<number>(undefined);
  const queue = useRef(Promise.resolve());
  const dirty = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const generation = useRef<{ body: string; id: string } | null>(null);

  function change(part: Partial<Profile>) {
    dirty.current = true;
    set((p) => ({ ...p, ...part }));
    status("");
    warn("");
  }
  function showStep(to: number) {
    go(to);
    window.scrollTo({ top: 0, behavior: "instant" });
    requestAnimationFrame(() =>
      heading.current?.focus({ preventScroll: true }),
    );
  }
  function fail(text: string) {
    warn(text);
    requestAnimationFrame(() => alert.current?.focus());
  }
  function persist(profile: Profile, step: number) {
    const save = queue.current
      .catch(() => {})
      .then(async () => {
        await api("/onboarding/draft", { profile, step }, "PUT");
      });
    queue.current = save;
    return save;
  }

  useEffect(() => {
    if (!dirty.current || keepDraft || !canSave) return;
    let active = true;
    saveTimer.current = window.setTimeout(() => {
      status("Сохраняем…");
      persist(p, step)
        .then(() => {
          if (active) status("Сохранено");
        })
        .catch(() => {
          if (active) status("Черновик не сохранился");
        });
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(saveTimer.current);
    };
  }, [p, step, keepDraft, canSave]);

  async function toggleExample() {
    if (busy) return;
    if (!original && !canSave) {
      fail(
        invalidAge
          ? "Укажите возраст от 18 до 120 лет."
          : "Проверьте ответы. Уберите угловые скобки.",
      );
      return;
    }
    window.clearTimeout(saveTimer.current);
    lock(true);
    try {
      if (!original && dirty.current) await persist(p, 0);
      set(original ?? example);
      setOriginal(original ? null : p);
      setEditing(false);
      dirty.current = true;
      status("");
      warn("");
      showStep(original ? 0 : review);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }

  async function move(to: number, edit = false) {
    if (busy) return;
    if (to < 0) {
      if (dirty.current && canSave) {
        window.clearTimeout(saveTimer.current);
        lock(true);
        try {
          await persist(p, 0);
        } catch (e) {
          fail(message(e));
          return;
        } finally {
          lock(false);
        }
      }
      exit();
      return;
    }
    const checks = [
      invalidAge ? "Укажите возраст от 18 до 120 лет." : "",
      "",
      "",
      [...p.goal.trim()].length < 3
        ? "Опишите цель хотя бы в нескольких словах."
        : !p.priorities.length
          ? "Выберите хотя бы одну тему."
          : "",
      p.minutes > 10080 ? "Укажите не больше 10 080 минут в неделю." : "",
      "",
    ].map((text, index) =>
      invalidFields[index] ? "Уберите угловые скобки из ответа." : text,
    );
    const invalid = checks.findIndex((text, index) => text && index < to);
    if (invalid >= 0 && to > step) {
      go(invalid);
      fail(checks[invalid]);
      return;
    }
    if (!canSave && to < step) {
      showStep(to);
      warn("");
      return;
    }
    window.clearTimeout(saveTimer.current);
    lock(true);
    warn("");
    try {
      if (!keepDraft || to > review) {
        await persist(p, Math.min(to, review));
        status("Сохранено");
      }
      dirty.current = false;
      if (to > review) {
        const input = {
          profile: p,
          externalVersion: canSend && external ? "deepseek-v1" : undefined,
          correct: !!previousId,
          previousId: previousId || undefined,
        };
        const body = JSON.stringify(input);
        if (generation.current?.body !== body)
          generation.current = { body, id: crypto.randomUUID() };
        const data = await api<{ id: string }>(
          "/analyses",
          input,
          "POST",
          generation.current.id,
        );
        onDone(data.id);
      } else {
        setEditing(edit);
        showStep(to);
      }
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  const input = (
    key: Field,
    label: string,
    placeholder: string,
    maxLength = 160,
  ) => (
    <label>
      {label}
      <input
        type="text"
        name={key}
        maxLength={maxLength}
        value={p[key] ?? ""}
        autoComplete="off"
        onChange={(e) => change({ [key]: e.target.value })}
        placeholder={placeholder}
      />
    </label>
  );
  const summaries = [
    [p.name, p.age || "", p.occupation],
    [p.past],
    [p.routine],
    [p.goal, ...p.priorities],
    [p.barrier, p.resource, p.minutes ? p.minutes + " мин в неделю" : ""],
    [p.dream],
  ].map((row) => row.filter(Boolean).join(" · ") || "Пропущено");

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        void move(step + 1);
      }}
    >
      <div className={styles.bar}>
        <button
          className={styles.back}
          type="button"
          aria-label="Назад"
          disabled={busy}
          onClick={() =>
            original && (step === review || step === 0)
              ? toggleExample()
              : move(editing ? review : step - 1)
          }
        >
          <ArrowLeft size={20} aria-hidden />
        </button>
        <span>
          {step === review ? "Проверка" : "Шаг " + (step + 1) + " из " + review}
        </span>
        <span role="status">
          {!keepDraft && saving === "Сохранено" && (
            <CloudCheck size={18} aria-hidden />
          )}
          {keepDraft ? "Пример" : saving}
        </span>
      </div>
      <div className={styles.track} aria-hidden="true">
        {titles.map((title, i) => (
          <span key={title} data-done={step >= i} />
        ))}
      </div>
      <small>Создание персональной модели жизни</small>
      <h1 tabIndex={-1} ref={heading}>
        {titles[step] ?? "Проверьте ответы"}
      </h1>
      <fieldset disabled={busy} className={styles.fields}>
        {step === 0 && (
          <>
            <p>
              Этот шаг можно пропустить.{" "}
              {commercial
                ? "Псевдонима достаточно."
                : "Используйте вымышленные данные."}
            </p>
            <div className={styles.pair}>
              {input("name", "Как к вам обращаться?", "Псевдоним…", 32)}
              <label>
                Сколько вам лет?
                <input
                  name="age"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="18+"
                  value={p.age || ""}
                  onChange={(e) =>
                    change({
                      age: Number(
                        e.target.value.replace(/\D/g, "").slice(0, 3),
                      ),
                    })
                  }
                />
              </label>
            </div>
            <div>
              {input(
                "occupation",
                "Чем вы занимаетесь?",
                "Профессия или занятие…",
                60,
              )}
              <div className={styles.choices} role="group" aria-label="Занятие">
                {occupations.map((item) => (
                  <button
                    type="button"
                    key={item}
                    aria-pressed={p.occupation === item}
                    onClick={() =>
                      change({ occupation: item === p.occupation ? "" : item })
                    }
                  >
                    {p.occupation === item && <Check size={16} aria-hidden />}
                    {item}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {step === 1 && (
          <>
            {input(
              "past",
              "Что повлияло на то, как вы живёте сейчас?",
              "Например, переезд или смена работы…",
            )}
            <small>
              Достаточно одного события. Имена и точные даты можно опустить.
            </small>
          </>
        )}
        {step === 2 && (
          <>
            {input(
              "routine",
              "Как проходит ваша обычная неделя?",
              "По вечерам учусь, а выходные провожу с семьёй…",
              150,
            )}
            <small>
              Вспомните, что повторяется каждую неделю и когда появляется
              свободное время.
            </small>
          </>
        )}
        {step === 3 && (
          <>
            {input(
              "goal",
              "Что вы хотите изменить за ближайший год?",
              "Опишите цель своими словами…",
              140,
            )}
            <div>
              <p id="priorities-label">
                Выберите до трёх тем. Начните с главной.
              </p>
              <div
                role="group"
                aria-labelledby="priorities-label"
                className={styles.choices}
              >
                {priorities.map((item) => {
                  const on = p.priorities.includes(item);
                  return (
                    <button
                      type="button"
                      key={item}
                      disabled={!on && p.priorities.length === 3}
                      aria-pressed={on}
                      onClick={() =>
                        change({
                          priorities: on
                            ? p.priorities.filter((t) => t !== item)
                            : [...p.priorities, item],
                        })
                      }
                    >
                      {on && <Check size={16} aria-hidden />}
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
        {step === 4 && (
          <>
            {input(
              "barrier",
              "Что мешает вам сейчас?",
              "Например, мало опыта в новой сфере…",
            )}
            {input(
              "resource",
              "Что уже может помочь?",
              "Навыки, знания или поддержка коллег…",
            )}
            <div>
              <label>
                Сколько минут в неделю есть на цель?
                <input
                  name="minutes"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Например, 90…"
                  value={p.minutes || ""}
                  onChange={(e) =>
                    change({
                      minutes: Number(
                        e.target.value.replace(/\D/g, "").slice(0, 5),
                      ),
                    })
                  }
                />
              </label>
              <div
                className={styles.choices}
                role="group"
                aria-label="Минуты в неделю"
              >
                {[15, 30, 60, 120].map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={p.minutes === m}
                    onClick={() => change({ minutes: p.minutes === m ? 0 : m })}
                  >
                    {m} мин
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {step === 5 && (
          <>
            {input(
              "dream",
              "Какой вы видите свою жизнь через пять лет?",
              "Представьте один обычный день…",
            )}
            <small>
              Что стало возможным к тому времени? Что хочется сохранить из
              сегодняшней жизни?
            </small>
          </>
        )}
        {step === review && (
          <div>
            {original && (
              <p>
                Это вымышленная история Ани. Вы можете изменить любой ответ.{" "}
                {keepDraft && "Ваш черновик сохранится до подтверждения."}
              </p>
            )}
            {titles.map((title, i) => (
              <button
                type="button"
                key={title}
                className={styles.row}
                onClick={() => move(i, true)}
              >
                <span>
                  <small>{title}</small>
                  {summaries[i]}
                </span>
                <Pencil size={17} aria-hidden />
              </button>
            ))}
          </div>
        )}
        {canSend && step === review && (
          <ExternalChoice checked={external} change={choose} />
        )}
        {error && (
          <p ref={alert} tabIndex={-1} role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={styles.submit}>
          {busy
            ? "Сохраняем…"
            : step === review
              ? "Получить анализ"
              : "Продолжить"}
          <ArrowRight size={20} aria-hidden />
        </button>
        {editing && step < review - 1 && (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => move(review)}
          >
            К сводке
          </button>
        )}
        {(step === 1 || step === 4) && !editing && (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => move(step === 1 ? 3 : review)}
          >
            {step === 1 ? "Сразу к целям" : "Перейти к сводке"}
          </button>
        )}
        {step === 0 && !previousId && !original && (
          <button
            type="button"
            className={styles.example}
            onClick={toggleExample}
            aria-label="Попробовать историю Ани"
            aria-describedby="example-note"
          >
            <Route size={22} aria-hidden />
            <span>
              Попробовать историю Ани
              <small id="example-note">
                Вымышленный пример смены профессии
              </small>
            </span>
            <ArrowRight size={18} aria-hidden />
          </button>
        )}
        {original && step === review && (
          <button
            type="button"
            className={styles.secondary}
            onClick={toggleExample}
          >
            Вернуться к своей анкете
          </button>
        )}
      </fieldset>
    </form>
  );
}

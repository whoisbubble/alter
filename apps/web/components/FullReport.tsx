"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Check, LockKeyholeOpen } from "lucide-react";
import Checkout from "./Checkout";
import CalendarPlan from "./CalendarPlan";
import { milestones } from "@/lib/calendar";
import CompareTime, { duration } from "./CompareTime";
import { Price, rub } from "./Price";
import s from "./Offer.module.css";
import { api, message, type Report } from "@/lib/api";
type Expanded = {
  paths: {
    title: string;
    condition: string;
    year: string;
    later: string;
    cost: string;
  }[];
  steps: string[];
};
type Order = { id: string; amount: number; demo: boolean };
export default function FullReport({
  id,
  data,
  orderId,
  clearOrder,
  share,
  onUnlock,
}: {
  id: string;
  orderId?: string;
  clearOrder?: () => void;
  data: Report;
  share: () => void;
  onUnlock: () => void;
}) {
  const [order, setOrder] = useState<Order>(),
    [full, setFull] = useState<Expanded>(),
    [choice, select] = useState(1),
    [err, warn] = useState(""),
    [busy, lock] = useState(false);
  const path = full?.paths[choice];
  useEffect(() => {
    if (!data.unlocked || full) return;
    let alive = true;
    api<Expanded>("/analyses/" + id + "/full")
      .then((x) => {
        if (alive) setFull(x);
      })
      .catch((e) => {
        if (alive) warn(message(e));
      });
    return () => {
      alive = false;
    };
  }, [data.unlocked, id, full]);
  async function proceed() {
    lock(true);
    warn("");
    try {
      if (!order && !data.unlocked) {
        setOrder(
          await api<Order>(
            "/orders",
            { analysisId: id, sku: "LIFE_REPORT" },
            "POST",
            crypto.randomUUID(),
          ),
        );
        return;
      }
      if (order && !data.unlocked) {
        await api("/orders/" + order.id + "/demo-confirm", { demo: true });
        onUnlock();
        return;
      }
      setFull(await api<Expanded>("/analyses/" + id + "/full"));
    } catch (e) {
      warn(message(e));
    } finally {
      lock(false);
    }
  }
  if (path && full)
    return (
      <section className="offer expanded">
        <h2>Полный анализ</h2>
        <p>Выберите сценарий, чтобы сравнить, как может сложиться ваш год.</p>
        <div className="chips mt-4" role="group" aria-label="Сценарий">
          {full.paths.map((x, i) => (
            <button
              key={x.title}
              aria-pressed={i === choice}
              onClick={() => select(i)}
            >
              {i === choice && <Check size={16} aria-hidden />}
              {x.title}
            </button>
          ))}
        </div>
        <div className="split" aria-live="polite">
          <ol className="timeline">
            <li>
              <strong>Через год</strong>
              <p>{path.year}</p>
            </li>
            <li>
              <strong>Через три года</strong>
              <p>{path.later}</p>
            </li>
          </ol>
          <div>
            <h3>С чего начать</h3>
            <p>{path.condition}</p>
            <div className={s.caution}>
              <h3>Что учесть</h3>
              <p>{path.cost}</p>
            </div>
          </div>
        </div>
        <CompareTime initial={data.profile.minutes} />
        <button className="secondary full" onClick={share}>
          Открыть стили карточек
        </button>
        <h2>План на 90 дней</h2>
        {full.steps.map((text, i) => (
          <details key={i} open={i === 0}>
            <summary>
              <span>Первые {milestones[i]} дней</span>
            </summary>
            <p>{text}</p>
          </details>
        ))}
        <CalendarPlan steps={full.steps} />
      </section>
    );
  if (data.unlocked) {
    return (
      <section className="offer stack">
        <h2>Полный анализ</h2>
        {err ? (
          <>
            <p role="alert">{err}</p>
            <button
              type="button"
              disabled={busy}
              className="secondary"
              onClick={proceed}
            >
              Повторить загрузку
            </button>
          </>
        ) : (
          <p role="status">Загружаем сценарии…</p>
        )}
      </section>
    );
  }
  if (data.result?.headline === "Уточните цель") return null;
  const minutes = data.profile.minutes;
  const amount = order?.amount ?? data.price;
  const offer =
    data.offer && data.offer.amount === amount
      ? data.offer
      : { amount, regular: amount };
  return (
    <section className={"offer stack " + s.pitch}>
      <div className={s.kicker}>ALTER · Полный анализ</div>
      <h2>
        {order
          ? "Открыть все три сценария?"
          : minutes
            ? "Что можно успеть за " + duration(minutes * 52) + "?"
            : "Какой из трёх путей вам подойдёт?"}
      </h2>
      {!order && (
        <>
          <p>
            {minutes
              ? "Столько наберётся за год в вашем ритме. Посчитайте, как изменится план, если пропустить несколько недель."
              : "Сравните, как может пройти год, если оставить всё как есть, заниматься понемногу или взяться за проект."}
          </p>
          {data.result?.year && (
            <div className={s.goal}>
              <small>Ваша цель</small>
              <strong>{data.profile.goal}</strong>
              {minutes > 0 && (
                <span>
                  За первые 13 недель — {duration(minutes * 13)} в вашем ритме.
                </span>
              )}
            </div>
          )}
          <div className={s.preview}>
            <svg
              viewBox="0 0 124 100"
              width="124"
              height="100"
              aria-hidden="true"
            >
              {[
                "M6 50 C52 50 42 13 111 13",
                "M6 50 H111",
                "M6 50 C52 50 42 87 111 87",
              ].map((d, i) => (
                <g key={d}>
                  <path
                    d={d}
                    stroke={["#6652e8", "#608be5", "#30978e"][i]}
                    strokeWidth="2"
                    fill="none"
                  />
                  <circle
                    cx="111"
                    cy={13 + i * 37}
                    r="5"
                    stroke="white"
                    fill={["#6652e8", "#608be5", "#30978e"][i]}
                  />
                </g>
              ))}
              <circle
                cx="7"
                cy="50"
                r="6"
                fill="#6652e8"
                stroke="white"
                strokeWidth="2"
              />
            </svg>
            <div>
              <b>Привычный ритм</b>
              <b>Маленькие шаги</b>
              <b>Пробный проект</b>
            </div>
          </div>
          <p>
            Сравните три варианта и узнайте, что может помешать в каждом.
            Сохраните план на 7, 30 и 90 дней в календарь. Для карточек
            откроются ещё три стиля.
          </p>
        </>
      )}
      {order && (
        <p>
          Три сценария, расчёт времени и план на 90 дней для этого отчёта.
          Разовый доступ без подписки.
        </p>
      )}
      {data.plategaCheckout ? (
        <Checkout
          analysis={id}
          offer={offer}
          current={data.current}
          pending={orderId || data.plategaOrderId}
          clearOrder={clearOrder}
          onUnlock={onUnlock}
        />
      ) : data.demoCheckout ? (
        <>
          {!order ? (
            <Price offer={offer} />
          ) : (
            <p role="status">
              {amount !== data.price &&
                "Для этого отчёта сохранена другая цена. "}
              Цена разбора <strong>{rub(amount)}</strong>
            </p>
          )}
          <small className={s.disclaimer}>
            Сейчас доступ бесплатный. Деньги не спишутся.
          </small>
          {order && (
            <a
              className="link"
              href="/legal/refunds"
              target="_blank"
              rel="noreferrer"
            >
              Оплата и возвраты
            </a>
          )}
          {err && <p role="alert">{err}</p>}
          <button disabled={busy} className="primary" onClick={proceed}>
            {busy ? (
              "Проверяем…"
            ) : order ? (
              <>
                <LockKeyholeOpen size={18} aria-hidden />
                Открыть без списания
              </>
            ) : (
              <>
                Открыть полный разбор <ArrowRight size={18} aria-hidden />
              </>
            )}
          </button>
          {order && (
            <button
              className="link"
              onClick={() => {
                setOrder(undefined);
                warn("");
              }}
            >
              Вернуться к бесплатному отчёту
            </button>
          )}
        </>
      ) : (
        <small>
          Купить разбор можно из текущей версии в разделе «Мой путь».
        </small>
      )}
    </section>
  );
}

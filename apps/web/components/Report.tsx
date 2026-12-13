"use client";
import { useEffect, useEffectEvent, useState } from "react";
import { BookOpen, CalendarCheck, SquarePen, Images } from "lucide-react";
import { api, message, type Report as Data } from "@/lib/api";
import { PlanCheck } from "./PlanCheck";
import { topicFor } from "@/lib/resolutions";
import { Context } from "./Context";
import { ModelOverview } from "./ModelOverview";
import { Study } from "./Study";
import Processing from "./Processing";
import FullReport from "./FullReport";
import { Sources } from "./Sources";
export default function Report({
  id,
  edit,
  orderId,
  clearOrder,
  share,
}: {
  id: string;
  orderId?: string;
  clearOrder?: () => void;
  edit: (d: Data) => void;
  share: (d: Data) => void;
}) {
  const [data, set] = useState<Data>(),
    [err, warn] = useState(""),
    [run, repeat] = useState(0);
  useEffect(() => {
    let done = false,
      timer: ReturnType<typeof setTimeout>,
      ms = 550;
    async function poll() {
      try {
        const response = await api<Data>("/analyses/" + id);
        if (done) return;
        set(response);
        warn("");
        if (response.status === "queued" || response.status === "working") {
          timer = setTimeout(poll, ms);
          ms = Math.min(ms * 1.5, 5000);
        }
      } catch (e) {
        if (!done) warn(message(e));
      }
    }
    void poll();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [id, run]);
  const returned = useEffectEvent(() => {
    document.getElementById("versions")?.scrollIntoView({ block: "start" });
    if (data?.unlocked) clearOrder?.();
  });
  useEffect(() => {
    if (orderId && data?.status === "ready") returned();
  }, [orderId, data?.status, data?.unlocked]);
  async function retry() {
    try {
      if (data?.status === "failed")
        await api("/analyses/" + id + "/retry", {});
      repeat(run + 1);
    } catch (e) {
      warn(message(e));
    }
  }
  if (err || data?.status === "failed")
    return (
      <div className="panel stack">
        <p role="alert">
          {err ||
            "Не удалось проверить результат. Попробуйте ещё раз или уточните ответы."}
        </p>
        <button className="primary" onClick={retry}>
          Повторить
        </button>
        {data && (
          <button className="link" onClick={() => edit(data)}>
            Изменить ответы
          </button>
        )}
      </div>
    );
  if (!data?.result) return <Processing stage={data?.stage} />;
  const a = data.result;
  if (a.safety)
    return (
      <div className="panel stack">
        <h1>Сейчас важнее ваша безопасность</h1>
        <p>
          Если вам или кому-то рядом грозит опасность, обратитесь в местную
          экстренную службу. По возможности перейдите в безопасное место и
          свяжитесь с человеком, которому доверяете. ALTER не оказывает
          экстренную помощь.
        </p>
        <button className="link" onClick={() => edit(data)}>
          Вернуться к анкете
        </button>
      </div>
    );

  const p = data.profile;
  const sourceCount =
    a.sources.length +
    (topicFor(p.priorities[0]) && !a.sources.some((s) => s.id === "resolutions")
      ? 1
      : 0);
  const stats = a.sources.find((s) => s.id === "course" || s.id === "holiday");
  const clarify = a.headline === "Уточните цель";
  return (
    <div className="panel wide report">
      <div className="summaryHead">
        <small>
          {!data.current
            ? "Сохранённая версия отчёта"
            : a.fixture
              ? "Сценарий по правилам ALTER"
              : "Разбор с DeepSeek"}
        </small>
        <h1>{a.headline.replace(/^Ваша цель — /, "")}</h1>
        {!data.current && (
          <p>Здесь ваши прежние ответы. Новый разбор во вкладке «Мой путь».</p>
        )}
      </div>
      {!clarify && (
        <ModelOverview profile={p} result={a}>
          <div className="actions">
            <button className="primary" onClick={() => share(data)}>
              <Images size={20} aria-hidden />
              Создать карточку
            </button>
            <a className="link" href="#evidence">
              <BookOpen size={18} aria-hidden />
              Источники ({sourceCount})
            </a>
            <a className="link" href="#versions">
              {data.unlocked ? "К трём сценариям" : "Что в полном анализе"}
            </a>
          </div>
        </ModelOverview>
      )}
      {!clarify && <PlanCheck profile={p} />}
      <div className="split">
        <div>
          <h2>Что влияет на решение</h2>
          {a.observations.map((o, i) => (
            <details key={o.title} open={i === 0}>
              <summary>
                <span>{o.title}</span>
              </summary>
              <p>{o.text}</p>
            </details>
          ))}
        </div>
        <div className="step">
          <h2>
            <CalendarCheck size={23} aria-hidden />
            {clarify ? "Что уточнить" : "Первый шаг"}
          </h2>
          <p>{a.step}</p>
          {a.portrait && <p>{a.portrait.fallback}</p>}
        </div>
      </div>
      {data.current && (
        <button className="link" onClick={() => edit(data)}>
          <SquarePen size={18} aria-hidden />
          Изменить ответы
        </button>
      )}
      <div id="versions">
        <FullReport
          orderId={orderId}
          clearOrder={clearOrder}
          id={id}
          data={data}
          onUnlock={() => set({ ...data, unlocked: true })}
          share={() => share({ ...data, unlocked: true })}
        />
      </div>
      <section id="evidence">
        <h2>
          <BookOpen size={22} aria-hidden />
          Основания анализа
        </h2>
        <Sources items={a.sources} />
        {!clarify && <Context priority={p.priorities[0]} />}
        {stats && (
          <details>
            <summary>
              <span>Как изучали планирование</span>
            </summary>
            <Study id={stats.id} />
          </details>
        )}
      </section>
    </div>
  );
}

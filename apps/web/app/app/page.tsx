"use client";
import { useState, useEffect, useRef, useEffectEvent } from "react";
import { useRouter } from "next/navigation";

import dynamic from "next/dynamic";
import {
  ArrowRight,
  Route,
  UserRound,
  BookOpen,
  LogOut,
  Download,
} from "lucide-react";
import {
  api,
  ApiError,
  message,
  saveFile,
  type Config,
  type Draft,
  type Account,
  type Report as Data,
} from "@/lib/api";
import { platform } from "@/lib/platform";
import { Brand } from "@/components/Brand";
import QuickStart from "@/components/QuickStart";
import Onboarding from "@/components/Onboarding";
import Report from "@/components/Report";
const Appearance = dynamic(() =>
  import("@/components/Appearance").then((m) => m.Appearance),
);
const Card = dynamic(() => import("@/components/Card"));
type View =
  | "loading"
  | "login"
  | "form"
  | "report"
  | "card"
  | "profile"
  | "daily"
  | "error";
export default function App() {
  const [view, set] = useState<View>("loading"),
    [account, user] = useState<Account>(),
    [draft, restore] = useState<Draft | null>(null),
    [err, warn] = useState(""),
    [busy, lock] = useState(false),
    [remove, confirm] = useState(false);
  const [canSend, allowExternal] = useState(false);
  const [archive, readArchive] = useState("");
  const [source, cardData] = useState<Data>();
  const router = useRouter();
  const host = useRef<Awaited<ReturnType<typeof platform>> | null>(null),
    boot = useRef(false);
  function show(next: View) {
    set(next);
    warn("");
    confirm(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  async function open() {
    const u = await api<Account>("/me");
    user(u);
    if (!u.consent) {
      show("login");
      return;
    }
    if (u.analysis) {
      show("report");
      return;
    }
    const saved = await api<Draft | null>("/onboarding/draft");
    restore(saved);
    show(saved ? "form" : "login");
  }
  async function start() {
    try {
      const c = await api<Config>("/config");

      allowExternal(c.externalVersion === "deepseek-v1");
      host.current = await platform(c);
      try {
        await open();
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 401) throw e;
        if (host.current.channel === "web") {
          show("login");
          return;
        }
        await host.current.login();
        await open();
      }
    } catch (e) {
      show("error");
      warn(message(e));
    }
  }
  const startup = useEffectEvent(start);
  useEffect(() => {
    if (!boot.current) {
      boot.current = true;
      void startup();
    }
  }, []);
  useEffect(() => {
    if (!account?.analysis || view === "report") return;
    return host.current?.back(() => show("report"));
  }, [view, account]);
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn(message(e));
    } finally {
      lock(false);
    }
  }
  function fromReport(d: Data, next: View) {
    if (next === "card") cardData(d);
    restore({ profile: d.profile, step: next === "form" ? 6 : 0 });
    show(next);
  }
  function logout(deleting: boolean) {
    void act(async () => {
      if (deleting) await api("/me", { confirm: true }, "DELETE");
      else await api("/auth/logout", {});
      location.replace("/");
    });
  }
  return (
    <main className="shell">
      <header className="wrap top">
        <Brand />
      </header>
      {err && (
        <div className="error" role="alert">
          {err}{" "}
          <button className="link" onClick={start}>
            Повторить
          </button>
        </div>
      )}
      {view === "loading" && (
        <div role="status" className="panel">
          Открываем ALTER…
        </div>
      )}
      {view === "login" && (
        <QuickStart
          canSend={canSend}
          resume={open}
          consent={account?.consent}
        />
      )}
      {view === "form" && (
        <Onboarding
          canSend={canSend}
          draft={draft}
          previousId={account?.analysis}
          exit={() => (account?.analysis ? show("report") : router.push("/"))}
          onDone={(id) => {
            if (account) user({ ...account, analysis: id });
            show("report");
          }}
        />
      )}
      {view === "report" && account && (
        <Report
          key={archive || account.analysis}
          id={archive || account.analysis}
          edit={(d) => fromReport(d, "form")}
          share={(d) => fromReport(d, "card")}
        />
      )}
      {view === "card" && account && draft && (
        <Card
          key={archive || account.analysis}
          id={archive || account.analysis}
          profile={draft.profile}
          portrait={source?.result?.portrait}
          unlocked={!!source?.unlocked}
          close={() => show("report")}
        />
      )}
      {view === "profile" && (
        <div className="panel stack">
          <h1>Профиль</h1>
          <details>
            <summary>
              <span>Подобрать оформление по фото</span>
            </summary>
            <Appearance />
          </details>
          {account?.purchases?.length ? (
            <div>
              <h2>Открытые отчёты</h2>
              {account.purchases.map((p) => (
                <button
                  key={p.id}
                  className="editrow"
                  onClick={() => {
                    readArchive(p.id);
                    show("report");
                  }}
                >
                  {p.headline}
                  <ArrowRight size={18} aria-hidden />
                </button>
              ))}
            </div>
          ) : null}
          <p>
            Скачайте свои ответы и отчёты, если хотите сохранить их после
            выхода.
          </p>
          <button
            className="secondary"
            onClick={() =>
              act(async () =>
                saveFile(
                  new Blob(
                    [JSON.stringify(await api("/me/export", {}), null, 2)],
                    { type: "application/json" },
                  ),
                  "alter.json",
                ),
              )
            }
          >
            <Download size={18} aria-hidden />
            Экспорт данных
          </button>
          <button className="secondary" onClick={() => logout(false)}>
            <LogOut size={18} aria-hidden />
            Выйти из профиля
          </button>
          <small>
            После выхода доступ к гостевому профилю пропадёт. Если хотите
            стереть ответы, сначала удалите профиль.
          </small>
          {remove ? (
            <>
              <p>
                Анкета, результат и сессия будут удалены без возможности
                восстановления.
              </p>
              <button className="link danger" onClick={() => logout(true)}>
                Подтвердить удаление
              </button>
              <button className="link" onClick={() => confirm(false)}>
                Отмена
              </button>
            </>
          ) : (
            <button className="link danger" onClick={() => confirm(true)}>
              Отозвать согласие и удалить профиль
            </button>
          )}
        </div>
      )}
      {view === "daily" && (
        <section className="panel stack">
          <h1>Дневник</h1>
          <p>
            В ALTER Daily можно будет отмечать события дня и пересматривать
            сценарии с учётом перемен. Планируемая цена за 30 дней — 339 ₽.
            Подписка пока недоступна.
          </p>
          <button className="link" onClick={() => show("report")}>
            К моему пути
          </button>
        </section>
      )}
      {account?.analysis && ["profile", "report", "daily"].includes(view) && (
        <nav className="bottom" aria-label="Личный кабинет">
          {(
            [
              ["report", "Мой путь", Route],
              ["daily", "Дневник", BookOpen],
              ["profile", "Профиль", UserRound],
            ] as const
          ).map(([v, label, Icon]) => (
            <button
              key={v}
              aria-pressed={v === view}
              onClick={() => {
                readArchive("");
                if (v === "profile") {
                  void act(async () => {
                    user(await api<Account>("/me"));
                    show(v);
                  });
                } else show(v);
              }}
            >
              <Icon size={20} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
      )}
    </main>
  );
}

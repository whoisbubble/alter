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
import EmailLogin from "@/components/EmailLogin";
import QuickStart from "@/components/QuickStart";
import Onboarding from "@/components/Onboarding";
import Report from "@/components/Report";
const Appearance = dynamic(() =>
  import("@/components/Appearance").then((m) => m.Appearance),
);
const Card = dynamic(() => import("@/components/Card"));
type View =
  | "paymentLogin"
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
  const [cfg, configure] = useState<Config>();
  const [loginDialog, dialog] = useState(false);
  const verify = useRef<((verified: boolean) => void) | null>(null);
  const [orderId, setOrderId] = useState("");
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
  function authenticate() {
    return new Promise<boolean>((resolve) => {
      verify.current = resolve;
      dialog(true);
    });
  }
  async function completeLogin(ok: boolean) {
    dialog(false);
    const resolve = verify.current;
    verify.current = null;
    if (resolve) {
      resolve(ok);
      return;
    }
    if (ok)
      await act(async () =>
        open(
          !orderId && new URLSearchParams(location.search).get("start") === "1",
        ),
      );
  }
  function cleanStart() {
    if (new URLSearchParams(location.search).has("start"))
      window.history.replaceState(window.history.state, "", "/app");
  }
  async function open(fresh = false, payment = orderId) {
    const u = await api<Account>("/me");
    user(u);
    if (!fresh) cleanStart();
    if (payment && (!u.consent || !u.analysis)) {
      show("paymentLogin");
      return;
    }
    if (!u.consent) {
      show("login");
      return;
    }
    if (fresh) {
      restore(u.analysis ? null : await api<Draft | null>("/onboarding/draft"));
      show("login");
      return;
    }
    if (payment && u.analysis) {
      try {
        const receipt = await api<{ analysisId: string }>("/orders/" + payment);
        readArchive(
          receipt.analysisId === u.analysis ? "" : receipt.analysisId,
        );
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 404) throw e;
        show("paymentLogin");
        return;
      }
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

      configure(c);
      const query = new URLSearchParams(location.search);
      const fresh = query.get("start") === "1";
      const requested = query.get("order") ?? "";
      const returned =
        !!c.platega &&
        /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requested);
      if (returned) setOrderId(requested);
      allowExternal(c.externalVersion === "deepseek-v1");
      host.current = await platform(c);
      try {
        await open(!returned && fresh, returned ? requested : "");
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 401) throw e;
        if (host.current.channel === "web") {
          show(returned ? "paymentLogin" : "login");
          if (returned && c.email) dialog(true);
          return;
        }
        await host.current.login();
        await open(!returned && fresh, returned ? requested : "");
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
  function clearOrder() {
    setOrderId("");
    window.history.replaceState(window.history.state, "", "/app");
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
        {view === "login" && cfg?.email && !account && (
          <button className="login" onClick={() => dialog(true)}>
            Войти по почте
          </button>
        )}
        {(view === "login" || view === "form") &&
          account &&
          cfg?.email &&
          !account.analysis && (
            <button className="login" onClick={() => show("profile")}>
              Профиль
            </button>
          )}
        {view === "login" && account?.analysis && (
          <button className="login" onClick={() => act(() => open())}>
            Мой разбор
          </button>
        )}
      </header>
      {loginDialog && (
        <EmailLogin
          onVerified={() => completeLogin(true)}
          onCancel={() => void completeLogin(false)}
        />
      )}
      {err && (
        <div className="error" role="alert">
          {err}{" "}
          <button className="link" onClick={start}>
            Повторить
          </button>
        </div>
      )}
      {view === "paymentLogin" && (
        <section className="panel stack">
          <h1>Вернуться к заказу</h1>
          <p>
            {account ? "В этом профиле заказ не найден. " : ""}Войдите с почтой,
            которую указали перед оплатой.
          </p>
          <button className="primary" onClick={() => dialog(true)}>
            {account ? "Сменить почту" : "Войти по почте"}
          </button>
          <a
            className="link"
            href="/legal/contacts"
            target="_blank"
            rel="noreferrer"
          >
            Написать в поддержку
          </a>
          <button
            type="button"
            className="link"
            onClick={() => location.replace("/app")}
          >
            Закрыть заказ
          </button>
        </section>
      )}
      {view === "loading" && (
        <div role="status" className="panel">
          Открываем ALTER…
        </div>
      )}
      {view === "login" && (
        <QuickStart
          canSend={canSend}
          authenticate={authenticate}
          signedIn={user}
          commercial={!!cfg?.email}
          previous={account?.analysis}
          existingDraft={!!draft}
          resume={() => open()}
          review={(u, d) => {
            user(u);
            restore(d);
            cleanStart();
            show("form");
          }}
          consent={account?.consent}
        />
      )}
      {view === "form" && (
        <Onboarding
          commercial={!!cfg?.email}
          canSend={canSend}
          draft={draft}
          previousId={account?.analysis}
          exit={() => (account?.analysis ? show("report") : router.push("/"))}
          onDone={(id) => {
            if (orderId) clearOrder();
            readArchive("");
            cleanStart();
            if (account) user({ ...account, analysis: id });
            show("report");
          }}
        />
      )}
      {view === "report" && account && (
        <Report
          key={archive || account.analysis}
          id={archive || account.analysis}
          orderId={orderId}
          clearOrder={clearOrder}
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
          {!account?.analysis && (
            <button className="link" onClick={() => act(() => open())}>
              Вернуться к анкете
            </button>
          )}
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
          {account?.channel === "email" ? (
            <small>
              Чтобы вернуться к своим отчётам, войдите с той же почтой.
            </small>
          ) : (
            <small>
              После выхода доступ к гостевому профилю пропадёт. Если хотите
              стереть ответы, сначала удалите профиль.
            </small>
          )}
          {remove ? (
            <>
              <p>
                Анкета, результат и сессия будут удалены без возможности
                восстановления. Доступ к оплаченным отчётам пропадёт. Если
                платёж ещё обрабатывается, дождитесь результата.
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
                if (orderId) clearOrder();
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

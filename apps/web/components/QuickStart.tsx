"use client";

import { useRef, useState } from "react";
import { ArrowRight, ListTree } from "lucide-react";
import {
  api,
  ApiError,
  message,
  type Profile,
  type Config,
  type Account,
  type Draft,
} from "@/lib/api";
import { platform } from "@/lib/platform";
import { GlassButton } from "@/components/liquid-glass";
import s from "./Start.module.css";
import { ExternalChoice } from "./ExternalChoice";
import { blankProfile } from "./Onboarding";
import styles from "./Onboarding.module.css";

type Model = { profile: Profile; question: string };

const structure = (text: string) =>
  api<Model>("/onboarding/structure", { text });

export default function QuickStart({
  resume,
  authenticate,
  signedIn,
  commercial,
  previous,
  existingDraft,
  review,
  consent = false,
  canSend = false,
}: {
  resume: () => Promise<void>;
  signedIn: (user: Account) => void;
  authenticate: () => Promise<boolean>;
  commercial: boolean;
  previous?: string;
  existingDraft: boolean;
  review: (account: Account, d: Draft) => void;
  consent?: boolean;
  canSend?: boolean;
}) {
  const [minutes, setMinutes] = useState(0);
  const [custom, setCustom] = useState(false);
  const [external, choose] = useState(false);
  const [text, write] = useState("");
  const [model, setModel] = useState<Model>();
  const [answer, setAnswer] = useState("");
  const [status, progress] = useState("");
  const [error, warn] = useState("");
  const [approved, markApproved] = useState(consent);
  const input = useRef<HTMLTextAreaElement>(null);
  const goal = useRef<HTMLInputElement>(null);
  const generation = useRef<{ body: string; id: string } | null>(null);
  const busy = Boolean(status);

  async function send(details: boolean) {
    if (busy) return;
    const story = text.trim();
    const clarification = answer.trim();
    if ((!details && !story) || (story && [...story].length < 3)) {
      warn("Напишите хотя бы одну фразу или перейдите к подробным вопросам.");
      input.current?.focus();
      return;
    }
    if (model && (!details || clarification) && [...clarification].length < 3) {
      warn("Уточните цель хотя бы в нескольких словах.");
      goal.current?.focus();
      return;
    }
    progress("Открываем профиль…");
    warn("");
    try {
      const cfg = await api<Config>("/config");
      let account: Account;
      try {
        account = await api<Account>("/me");
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        if (cfg.email) {
          if (!(await authenticate())) return;
        } else await (await platform(cfg)).login();
        account = await api<Account>("/me");
        if (cfg.email) signedIn(account);
      }
      if (!account.consent) {
        // Expiry must not turn a previous session's consent into a new one.
        if (approved) {
          markApproved(false);
          warn("Сеанс истёк. Подтвердите согласие ещё раз.");
          return;
        }
        await api("/me/consents", {
          adult: true,
          accepted: true,
          version: cfg.consent,
        });
      }
      markApproved(true);
      const hasDraft = async () =>
        !!(await api<Draft | null>("/onboarding/draft"));
      if (previous && account.analysis !== previous) {
        warn(
          "В другой вкладке изменился отчёт. Откройте «Мой разбор», чтобы посмотреть новую версию.",
        );
        return;
      }

      let profile = blankProfile;
      if (story) {
        progress("Разбираем ваш рассказ…");
        const parsed = model ?? (await structure(story));
        profile = parsed.profile;
        if (!profile.goal && clarification) {
          // Send the answer separately so a 900-character story is never truncated.
          const reply = await structure(
            /^хочу(?:\s|$)/iu.test(clarification)
              ? clarification
              : "Хочу " + clarification,
          );
          if (!reply.profile.goal) {
            warn(
              "Опишите одно изменение, которое вы хотите увидеть через год.",
            );
            requestAnimationFrame(() => goal.current?.focus());
            return;
          }
          profile = {
            ...profile,
            goal: reply.profile.goal,
            priorities: reply.profile.priorities,
          };
        } else if (!profile.goal && !details) {
          setModel(parsed);
          requestAnimationFrame(() => goal.current?.focus());
          return;
        }
      }

      if (minutes > 0) profile = { ...profile, minutes };
      if (details) {
        progress("Сохраняем черновик…");
        if (account.analysis) {
          review(account, {
            profile,
            step: story ? (profile.goal ? 6 : 3) : 0,
          });
          return;
        }
        if (!(await hasDraft())) {
          await api(
            "/onboarding/draft",
            { profile, step: story ? (profile.goal ? 6 : 3) : 0 },
            "PUT",
          );
        }
      } else {
        progress("Создаём модель…");
        if (!profile.priorities.length)
          profile = { ...profile, priorities: ["Другое"] };
        const submission = {
          profile,
          ...(account.analysis
            ? { correct: true, previousId: account.analysis }
            : {}),
          externalVersion: canSend && external ? "deepseek-v1" : undefined,
        };
        const body = JSON.stringify(submission);
        if (generation.current?.body !== body)
          generation.current = { body, id: crypto.randomUUID() };
        await api("/analyses", submission, "POST", generation.current.id);
      }
      await resume();
    } catch (error) {
      warn(message(error));
    } finally {
      progress("");
    }
  }

  return (
    <form
      className={styles.form + " " + s.start}
      onSubmit={(e) => {
        e.preventDefault();
        void send(
          (e.nativeEvent as SubmitEvent).submitter?.getAttribute("name") ===
            "details",
        );
      }}
    >
      <div className={s.prelude} aria-hidden="true">
        <svg viewBox="0 0 310 78" preserveAspectRatio="none">
          <defs>
            <linearGradient id="arc">
              <stop stopColor="#613aff" />
              <stop offset="1" stopColor="#00a799" />
            </linearGradient>
            <radialGradient id="pearl" cx="30%" cy="20%" r="80%">
              <stop stopColor="#fff" />
              <stop offset=".34" stopColor="#c6d9ff" />
              <stop offset=".83" stopColor="#7554ff" />
              <stop offset="1" stopColor="#3a2eb9" />
            </radialGradient>
          </defs>
          {Array.from({ length: 18 }, (_, i) => (
            <path
              key={i}
              d={`M-8 ${65 - i * 1.9} C 64 ${96 - i * 3.1}, 115 ${-26 + i * 4.5}, 183 39 S275 ${83 - i * 4},338 ${21 + i * 2.7}`}
              fill="none"
              stroke="url(#arc)"
              strokeWidth=".8"
              opacity=".48"
            />
          ))}
          <circle cx="183" cy="39" r="13" fill="url(#pearl)" stroke="#fff" />
          <circle cx="72" cy="46" r="5" fill="url(#pearl)" />
        </svg>
        <span>ALTER / 2027</span>
      </div>
      <h1>Что хочется изменить в 2027-м?</h1>
      <p className={styles.lead}>
        Выберите идею или напишите свою. Покажем, с чего начать в январе и к
        чему вы можете прийти к декабрю.
      </p>
      {existingDraft && (
        <button
          className="link"
          type="button"
          onClick={() => resume().catch((e) => warn(message(e)))}
        >
          Продолжить черновик
        </button>
      )}
      <fieldset disabled={busy} className={styles.fields}>
        <div className={s.suggestions} role="group" aria-label="Начать с идеи">
          {[
            ["Сменить работу", "Хочу сменить работу"],
            ["Научиться рисовать", "Хочу научиться рисовать"],
            ["Быть с семьёй", "Хочу проводить больше времени с семьёй"],
          ].map(([label, idea]) => (
            <button
              type="button"
              key={label}
              aria-pressed={text === idea}
              disabled={custom}
              onClick={() => {
                setMinutes(0);
                write(text === idea ? "" : idea);
                setModel(undefined);
                setAnswer("");
                warn("");
                input.current?.focus();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className={styles.story}>
          Ваша цель
          <textarea
            ref={input}
            name="life"
            rows={3}
            maxLength={900}
            value={text}
            autoComplete="off"
            placeholder="Например, хочу перейти в аналитику. Могу учиться по два часа в неделю…"
            onChange={(e) => {
              if (!e.target.value.trim()) setMinutes(0);
              setCustom(!!e.target.value);
              write(e.target.value);
              setModel(undefined);
              setAnswer("");
              warn("");
            }}
          />
          <span className={styles.counter} aria-hidden="true">
            {text.length} / 900
          </span>
        </label>
        {text.trim().length >= 3 && (
          <section className={s.time}>
            <strong>Сколько времени есть в неделю?</strong>
            <div
              className={s.suggestions}
              role="group"
              aria-label="Время на цель"
            >
              {[15, 30, 60, 120].map((m) => (
                <button
                  type="button"
                  key={m}
                  aria-pressed={minutes === m}
                  onClick={() => setMinutes(minutes === m ? 0 : m)}
                >
                  {m < 60 ? m + " мин" : m / 60 + " ч"}
                </button>
              ))}
            </div>
            <small aria-live="polite">
              {minutes ? (
                <>
                  За 52 недели получится <b>{(minutes * 52) / 60} ч</b>. Это
                  время учтём в разборе.
                </>
              ) : (
                "Необязательно. Если время есть в тексте, возьмём его оттуда."
              )}
            </small>
          </section>
        )}
        {model && (
          <label>
            {model.question || "Что вы хотите изменить за ближайший год?"}
            <input
              ref={goal}
              type="text"
              name="goal"
              value={answer}
              maxLength={140}
              autoComplete="off"
              placeholder="Например, сменить профессию…"
              onChange={(e) => {
                setAnswer(e.target.value);
                warn("");
              }}
            />
          </label>
        )}
        <small>
          {commercial
            ? "Оставьте за рамками имена, контакты и сведения о здоровье."
            : "Используйте вымышленные данные. Не указывайте контакты."}{" "}
          <a target="_blank" rel="noreferrer" href="/legal/privacy">
            Как хранятся ответы
          </a>
        </small>
        {!approved && (
          <div>
            <label className={styles.check}>
              <input type="checkbox" name="adult" required />
              Мне исполнилось 18 лет
            </label>
            <label className={styles.check}>
              <input type="checkbox" name="consent" required />
              <span>
                Даю{" "}
                <a href="/legal/consent" target="_blank" rel="noreferrer">
                  согласие на обработку
                </a>{" "}
                моих ответов
              </span>
            </label>
          </div>
        )}
        {canSend && <ExternalChoice checked={external} change={choose} />}
        {error && <p role="alert">{error}</p>}
        <GlassButton
          material="tinted"
          className={"bg-[#6046df] text-white w-full " + s.go}
          size="lg"
          type="submit"
          disabled={busy}
        >
          <span aria-live="polite">{status || "Начать анализ"}</span>
          <ArrowRight size={20} aria-hidden />
        </GlassButton>
        <button
          className={styles.secondary}
          type="submit"
          name="details"
          aria-describedby="details-hint"
        >
          <ListTree size={19} aria-hidden /> Заполнить подробнее
        </button>
        <small id="details-hint" className={styles.hint}>
          {text.trim()
            ? "Проверьте и дополните ответы из рассказа."
            : "К вопросам можно перейти без рассказа."}
        </small>
      </fieldset>
    </form>
  );
}

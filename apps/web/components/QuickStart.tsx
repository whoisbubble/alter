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
import { ExternalChoice } from "./ExternalChoice";
import { blankProfile } from "./Onboarding";
import styles from "./Onboarding.module.css";

type Model = { profile: Profile; question: string };

const structure = (text: string) =>
  api<Model>("/onboarding/structure", { text });

export default function QuickStart({
  resume,
  consent = false,
  canSend = false,
}: {
  resume: () => Promise<void>;
  consent?: boolean;
  canSend?: boolean;
}) {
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
        await (await platform(cfg)).login();
        account = await api<Account>("/me");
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
      if (account.analysis || (await hasDraft())) {
        await resume();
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

      if (details) {
        progress("Сохраняем черновик…");
        if (
          !story ||
          (!(await api<Account>("/me")).analysis && !(await hasDraft()))
        ) {
          await api(
            "/onboarding/draft",
            {
              profile,
              step: story ? (profile.goal ? 6 : 3) : 0,
            },
            "PUT",
          );
        }
      } else {
        progress("Создаём модель…");
        if (!profile.priorities.length)
          profile = { ...profile, priorities: ["Другое"] };
        const submission = {
          profile,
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
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        void send(
          (e.nativeEvent as SubmitEvent).submitter?.getAttribute("name") ===
            "details",
        );
      }}
    >
      <div className={styles.orbit} aria-hidden="true">
        <svg width="98" height="44" viewBox="0 0 98 44" fill="none">
          <path d="M1 22H30C56 22 58 6 80 6H89" stroke="#998cf6" />
          <path d="M1 22H90" stroke="#6652e8" />
          <path d="M1 22H30C56 22 58 38 80 38H89" stroke="#50ad9c" />
          <circle cx="89" cy="6" r="3" fill="#b5a7ff" />
          <circle cx="89" cy="22" r="3" fill="#6652e8" />
          <circle cx="89" cy="38" r="3" fill="#60cdb4" />
          <circle cx="31" cy="22" r="12" fill="#6652e8" fillOpacity=".08" />
          <circle
            cx="31"
            cy="22"
            r="6"
            fill="#6652e8"
            stroke="#fff"
            strokeWidth="2"
          />
        </svg>
      </div>
      <h1>Создание персональной модели жизни</h1>
      <p className={styles.lead}>Начните с одной фразы.</p>
      <fieldset disabled={busy} className={styles.fields}>
        <label className={styles.story}>
          Расскажите о себе и своих планах
          <textarea
            ref={input}
            name="life"
            rows={4}
            maxLength={900}
            value={text}
            autoComplete="off"
            placeholder="Работаю в продажах. Хочу перейти в аналитику, но пока не знаю, хватит ли опыта…"
            onChange={(e) => {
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
          Используйте вымышленные данные. Не указывайте контакты.{" "}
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
        <button className={styles.submit} type="submit">
          <span aria-live="polite">{status || "Начать анализ"}</span>
          <ArrowRight size={20} aria-hidden />
        </button>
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

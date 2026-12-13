"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, MailOpen, Mail, X } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { api, ApiError } from "@/lib/api";
import styles from "./EmailLogin.module.css";

type Props = {
  onVerified: () => Promise<void>;
  onCancel: () => void;
};

const cooldown = 30;

export default function EmailLogin({ onVerified, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [email, setEmail] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [verified, setVerified] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    field.current?.focus();
  }, [challenge]);

  useEffect(() => {
    if (!challenge) return;
    const until = Date.now() + cooldown * 1000;
    const tick = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setRemaining(left);
      if (!left) window.clearInterval(tick);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [challenge]);

  function close() {
    if (pending.current) return;
    dialog.current?.close();
    onCancel();
  }

  async function run(send: boolean) {
    if (pending.current) return;
    if (!send && !verified && code.length !== 8) {
      setError("В коде восемь цифр. Проверьте письмо.");
      field.current?.focus();
      return;
    }
    pending.current = true;
    setBusy(send ? "Отправляем…" : "Открываем профиль…");
    setError("");
    let authenticated = verified;
    try {
      if (send) {
        const address = email.trim();
        const { challengeId } = await api<{ challengeId: string }>(
          "/auth/email/start",
          { email: address },
        );
        setEmail(address);
        setCode("");
        setRemaining(cooldown);
        setChallenge(challengeId);
        return;
      }
      if (!authenticated) {
        await api("/auth/email/verify", { challengeId: challenge, code });
        authenticated = true;
        setVerified(true);
        setCode("");
      }
      await onVerified();
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (authenticated)
        setError(
          "Вход выполнен. Не удалось открыть профиль. Попробуйте ещё раз.",
        );
      else if (status === 429)
        setError("Слишком много попыток. Попробуйте через минуту.");
      else if (status === 400 && send)
        setError("Проверьте адрес почты, включая часть после @.");
      else if (status === 401 || status === 400) {
        setCode("");
        setError(
          "Код не подошёл или истёк. Проверьте последнее письмо или запросите новый код.",
        );
      } else
        setError(
          "Не удалось связаться с сервером. Проверьте интернет и повторите попытку.",
        );
      requestAnimationFrame(() => field.current?.focus());
    } finally {
      pending.current = false;
      setBusy("");
    }
  }

  if (typeof document === "undefined") return null;
  const heading = verified
    ? "Вы вошли"
    : challenge
      ? "Проверьте почту"
      : "Войти по почте";
  const submit =
    busy ||
    (verified ? "Открыть профиль" : challenge ? "Войти" : "Получить код");
  return createPortal(
    <dialog
      ref={dialog}
      className={styles.sheet}
      aria-labelledby="email-title"
      aria-describedby="email-note"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void run(!challenge);
        }}
        aria-busy={!!busy}
      >
        <div className={styles.top}>
          <span className={styles.seal} aria-hidden>
            {challenge ? <MailOpen size={24} /> : <Mail size={24} />}
          </span>
          <button
            type="button"
            className={styles.close}
            disabled={!!busy}
            aria-label="Закрыть окно входа"
            onClick={close}
          >
            <X size={21} aria-hidden />
          </button>
        </div>
        <h2 id="email-title">{heading}</h2>
        <p id="email-note" aria-live="polite">
          {verified ? (
            "Теперь можно вернуться к своему разбору."
          ) : challenge ? (
            <>
              Код для <b>{email}</b> действует 10 минут. Если письма нет,
              проверьте спам.
            </>
          ) : (
            "Пришлём код из восьми цифр. Используйте ту же почту, чтобы позже открыть свой разбор."
          )}
        </p>
        {!verified &&
          (challenge ? (
            <label>
              Код из письма
              <input
                key="code"
                ref={field}
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                enterKeyHint="go"
                dir="ltr"
                spellCheck={false}
                required
                readOnly={!!busy}
                value={code}
                aria-invalid={!!error}
                aria-describedby={error ? "email-error" : "email-note"}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 8));
                  setError("");
                }}
              />
            </label>
          ) : (
            <label>
              Электронная почта
              <input
                key="email"
                ref={field}
                name="email"
                type="email"
                required
                autoComplete="email"
                autoCapitalize="none"
                inputMode="email"
                enterKeyHint="send"
                dir="ltr"
                maxLength={254}
                spellCheck={false}
                readOnly={!!busy}
                value={email}
                placeholder="name@example.ru"
                aria-invalid={!!error}
                aria-describedby={error ? "email-error" : "email-note"}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError("");
                }}
              />
            </label>
          ))}
        {error && (
          <p id="email-error" role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <GlassButton
          type="submit"
          material="tinted"
          size="lg"
          className="bg-[#6046df] text-white w-full"
          aria-label={submit}
          disabled={!!busy}
          icon={<ArrowRight aria-hidden />}
        >
          {submit}
        </GlassButton>
        {challenge && !verified ? (
          <div className={styles.links}>
            <button
              type="button"
              disabled={!!busy || remaining > 0}
              onClick={() => void run(true)}
            >
              {remaining > 0
                ? "Новый код через " + remaining + " с"
                : "Отправить ещё раз"}
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                setChallenge("");
                setCode("");
                setRemaining(0);
                setError("");
              }}
            >
              Изменить почту
            </button>
          </div>
        ) : (
          !verified && (
            <small>
              <a href="/legal/privacy" target="_blank" rel="noreferrer">
                Как мы храним данные
              </a>
            </small>
          )
        )}
      </form>
    </dialog>,
    document.body,
  );
}

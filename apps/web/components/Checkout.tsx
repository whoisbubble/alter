"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowUpRight, LockKeyhole } from "lucide-react";
import { api, ApiError, message, type Offer } from "@/lib/api";
import { GlassButton } from "@/components/liquid-glass";
import { Price, rub } from "./Price";
import s from "./Checkout.module.css";

type Order = {
  id: string;
  analysisId: string;
  amount: number;
  currency: "RUB";
  provider: "platega";
  status: "pending" | "review" | "revoked" | "fulfilled" | "canceled";
  unlocked: boolean;
  redirect?: string;
};

function paymentLink(order?: Order) {
  if (order?.status !== "pending" || order.unlocked || !order.redirect) return;
  try {
    const url = new URL(order.redirect);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash
    )
      return url.href;
  } catch {
    return;
  }
}

export default function Checkout({
  analysis,
  pending,
  offer,
  current,
  clearOrder,
  onUnlock,
}: {
  analysis: string;
  pending?: string;
  offer: Offer;
  current: boolean;
  clearOrder?: () => void;
  onUnlock: () => void;
}) {
  const [id, track] = useState(pending);
  const [order, update] = useState<Order>();
  const [busy, lock] = useState(false);
  const [expired, expire] = useState(false);
  function handleError(e: unknown) {
    if (e instanceof ApiError && e.status === 401) expire(true);
    warn(message(e));
  }
  const [error, warn] = useState("");
  const [cycle, restart] = useState(0);
  const key = useRef("");
  const inFlight = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  function receive(next: Order, expected?: string) {
    if (
      !next.id ||
      (expected && next.id !== expected) ||
      next.analysisId !== analysis ||
      next.provider !== "platega" ||
      next.currency !== "RUB" ||
      !Number.isSafeInteger(next.amount) ||
      next.amount <= 0
    )
      throw new ApiError(
        409,
        "Заказ не совпал с этим отчётом. Напишите в поддержку.",
      );
    if (next.unlocked && next.status === "fulfilled") {
      onUnlock();
      return;
    }
    update(next);
    if (next.status === "canceled") {
      lock(false);
      key.current = "";
      track(undefined);
      clearOrder?.();
    } else track(next.id);
  }
  const observe = useEffectEvent(receive);
  useEffect(() => {
    if (!id) return;
    let done = false,
      timer: ReturnType<typeof setTimeout>;
    let checks = 0;
    async function refresh(payment: string) {
      lock(true);
      warn("");
      try {
        const next = await api<Order>("/orders/" + payment);
        if (done) return;
        observe(next, payment);
        if (next.status === "pending" && ++checks < 12)
          timer = setTimeout(() => void refresh(payment), 4000);
      } catch (e) {
        if (!done) handleError(e);
      } finally {
        if (!done) lock(false);
      }
    }
    // The creation response is already a fresh snapshot. Avoid a second
    // request during navigation to the payment form.
    timer = setTimeout(
      () => void refresh(id),
      cycle === 0 && key.current ? 4000 : 0,
    );
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [id, cycle]);

  async function create() {
    if (inFlight.current || id) return;
    inFlight.current = true;
    lock(true);
    warn("");
    key.current ||= crypto.randomUUID();
    try {
      const next = await api<Order>(
        "/orders",
        { analysisId: analysis, sku: "LIFE_REPORT" },
        "POST",
        key.current,
      );
      if (!active.current) return;
      receive(next);
      const url = paymentLink(next);
      // A changed quote always requires another explicit click.
      if (url && next.amount === offer.amount) location.assign(url);
    } catch (e) {
      if (active.current) handleError(e);
    } finally {
      inFlight.current = false;
      if (active.current) lock(false);
    }
  }
  const url = paymentLink(order);
  const changed =
    order && order.amount !== offer.amount && order.status !== "canceled";
  return (
    <div className={s.checkout}>
      <Price
        offer={
          changed ? { amount: order.amount, regular: order.amount } : offer
        }
      />
      {error && <p role="alert">{error}</p>}
      {expired ? (
        <button
          className="primary"
          type="button"
          onClick={() => location.assign(id ? "/app?order=" + id : "/app")}
        >
          Войти снова
        </button>
      ) : id ? (
        <>
          <p role="status">
            {!order
              ? "Проверяем оплату…"
              : order.status === "revoked"
                ? "Подтверждён полный или частичный возврат. Доступ к этому разбору закрыт."
                : order.status === "review"
                  ? "Платёж на проверке. Не оплачивайте повторно. Передайте номер заказа поддержке."
                  : order.redirect && !url
                    ? "Не удалось проверить ссылку на оплату. Напишите в поддержку."
                    : changed
                      ? "Цена изменилась. Проверьте сумму перед переходом к оплате."
                      : "Ждём подтверждения от Platega. Если деньги уже списались, не платите повторно."}
          </p>
          {url && (
            <a className="primary" rel="noreferrer" href={url}>
              К оплате за {rub(order!.amount)}{" "}
              <ArrowUpRight size={18} aria-hidden />
            </a>
          )}
          {order?.status !== "revoked" && (
            <button
              className="secondary"
              type="button"
              disabled={busy}
              onClick={() => restart((x) => x + 1)}
            >
              Проверить оплату
            </button>
          )}
          <small>Заказ {id}</small>
          <a
            href="/legal/contacts"
            className="link"
            target="_blank"
            rel="noreferrer"
          >
            Связаться с поддержкой
          </a>
        </>
      ) : current ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          {order?.status === "canceled" && (
            <p role="status">
              Платёж отменён. Если деньги списались,{" "}
              <a href="/legal/contacts" target="_blank" rel="noreferrer">
                напишите в поддержку
              </a>{" "}
              до повторной оплаты.
            </p>
          )}
          <small>
            Один платёж за этот отчёт. Без подписки. Для оплаты передадим
            Platega вашу почту и номер профиля.
          </small>
          <label>
            <input type="checkbox" required />
            <span>
              Принимаю{" "}
              <a href="/legal/offer" target="_blank" rel="noreferrer">
                оферту
              </a>{" "}
              и{" "}
              <a href="/legal/refunds" target="_blank" rel="noreferrer">
                условия возврата
              </a>
            </span>
          </label>
          <GlassButton
            type="submit"
            material="tinted"
            className="bg-[#5941de] text-white w-full"
            size="lg"
            disabled={busy}
          >
            <LockKeyhole size={17} aria-hidden />
            {busy ? "Открываем Platega…" : "Оплатить " + rub(offer.amount)}
          </GlassButton>
        </form>
      ) : (
        <p>
          Платёж отменён. В разделе «Мой путь» можно купить актуальный разбор.
        </p>
      )}
    </div>
  );
}

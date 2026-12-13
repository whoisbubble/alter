import type { Offer } from "@/lib/api";
import { Snowflake } from "lucide-react";
import s from "./Offer.module.css";
const money = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 0,
});
export const rub = (n: number) => money.format(n / 100);
export function holiday(o?: Offer) {
  if (
    !o?.endsAt ||
    o.amount <= 0 ||
    o.amount >= o.regular ||
    !Number.isFinite(Date.parse(o.endsAt))
  )
    return;
  const change = Date.parse(o.endsAt);
  const options = {
    day: "numeric",
    month: "long",
    timeZone: "Asia/Vladivostok",
  } as const;
  return {
    until: new Intl.DateTimeFormat("ru-RU", {
      ...options,
      year: "numeric",
    }).format(change - 1),
    from: new Intl.DateTimeFormat("ru-RU", options).format(change),
  };
}
export function Price({ offer }: { offer: Offer }) {
  const promo = holiday(offer);
  return (
    <div className={s.price}>
      {promo && (
        <span className={s.snow}>
          <Snowflake size={16} aria-hidden />
          Новогодняя цена
        </span>
      )}
      <div>
        <strong>{rub(offer.amount)}</strong> за один разбор
      </div>
      {promo && (
        <small>
          По {promo.until} включительно.
          <br />С {promo.from} — {rub(offer.regular)} (время Владивостока).
        </small>
      )}
    </div>
  );
}

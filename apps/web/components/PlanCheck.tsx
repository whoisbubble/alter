import { ArrowRight } from "lucide-react";
import type { Profile } from "@/lib/api";
import { planCheck } from "@/lib/plan-check";
import s from "./PlanCheck.module.css";

export function PlanCheck({ profile }: { profile: Profile }) {
  const { heading, items } = planCheck(profile);
  return (
    <section className={s.section} aria-label={heading}>
      <h2 className={s.heading}>
        <svg
          width="35"
          height="35"
          viewBox="0 0 36 36"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="18" cy="18" r="15" stroke="#9584ee" />
          <circle cx="18" cy="18" r="10" stroke="#725dd8" strokeWidth="1.5" />
          <path
            d="M1 18h10M25 18h10M18 1v10m0 14v10"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <circle cx="18" cy="18" r="4" fill="#ffbf59" stroke="#985707" />
        </svg>
        {heading}
      </h2>
      <div className={s.items}>
        {items.map(({ title, detail, action }) => (
          <div className={s.item} key={title}>
            <h3>{title}</h3>
            <p>{detail}</p>
            <p className={s.action}>
              <ArrowRight size={18} aria-hidden />
              {action}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

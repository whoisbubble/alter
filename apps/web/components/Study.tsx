import { stats } from "@/lib/stats";
import { ArrowUpRight } from "lucide-react";
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
export function Study({
  id = "course",
  compact = false,
}: {
  id?: string;
  compact?: boolean;
}) {
  const s = stats.find((x) => x.id === id);
  if (!s) return null;
  return (
    <div className="study">
      {compact ? <h4>{s.title}</h4> : <h3>{s.title}</h3>}
      <div className="figures tabular-nums">
        {[
          [s.percent, s.group],
          [s.comparison, s.control],
        ].map(([amount, label]) => (
          <div key={label}>
            <strong>{number.format(Number(amount))}%</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      {!compact && (
        <>
          <small>
            {s.sample} {s.limitation}
          </small>
          <a
            href={"https://doi.org/" + s.doi}
            className="link"
            target="_blank"
            rel="noreferrer"
          >
            Открыть статью ({s.year}) <ArrowUpRight size={16} aria-hidden />
          </a>
        </>
      )}
    </div>
  );
}

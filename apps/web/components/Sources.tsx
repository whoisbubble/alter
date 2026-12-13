import { ExternalLink } from "lucide-react";
import type { Source } from "@/lib/api";
import { topics } from "@/lib/research";
import { bibliography } from "@/lib/bibliography";
export function Sources({ items }: { items: Source[] }) {
  return items.length ? (
    <>
      {items.map((s) => (
        <details key={s.id}>
          <summary>
            <span>
              {topics[s.id] || s.title} ({s.year})
            </span>
          </summary>
          <small>
            {bibliography[s.id]?.author}, {bibliography[s.id]?.journal}
          </small>
          <p>
            {s.summary} {s.limitation}
          </p>
          <a
            className="link"
            href={"https://doi.org/" + s.doi}
            target="_blank"
            rel="noreferrer"
          >
            {s.title}
            <ExternalLink size={16} aria-hidden />
          </a>
        </details>
      ))}
    </>
  ) : (
    <p>Для этого разбора мы использовали только ваши ответы.</p>
  );
}

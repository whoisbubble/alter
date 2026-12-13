"use client";
import { useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import type { Source } from "@/lib/api";
import { topics } from "@/lib/research";
import { Study } from "./Study";
import { bibliography } from "@/lib/bibliography";
export default function Library({ items }: { items: Source[] }) {
  const [query, search] = useState("");
  const terms = query.trim().toLocaleLowerCase("ru").split(/\s+/);
  const results = items.filter((s) => {
    const ref = bibliography[s.id];
    const content = [
      s.title,
      s.doi,
      s.summary,
      topics[s.id],
      s.year,
      ref?.author,
      ref?.journal,
      ref?.kind,
    ]
      .join(" ")
      .toLocaleLowerCase("ru");
    return terms.every((t) => content.includes(t));
  });
  return (
    <>
      <label className="search">
        <Search size={20} aria-hidden />
        <input
          aria-label="Поиск исследований"
          name="research"
          autoComplete="off"
          placeholder="Тема, автор, год или DOI…"
          value={query}
          type="search"
          maxLength={100}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 aria-live="polite" className="count">
          {query ? "Результаты поиска" : "Публикации"} ({results.length})
        </h2>
        {query && (
          <button className="link" onClick={() => search("")}>
            Сбросить
          </button>
        )}
      </div>
      {!results.length && (
        <p>
          Ничего не нашли. Попробуйте другую тему или введите фамилию автора
          латиницей.
        </p>
      )}
      {results.map((s) => {
        const ref = bibliography[s.id];
        return (
          <article className="paper" key={s.id} id={s.id}>
            <small>
              {[ref?.kind, topics[s.id], s.year].filter(Boolean).join(" · ")}
            </small>
            <h3>{s.title}</h3>
            {ref && (
              <p className="citation">
                {ref.author}, {ref.journal}
              </p>
            )}
            <p>{s.summary}</p>
            <Study id={s.id} compact />
            <p>
              <strong>Ограничения. </strong>
              {s.limitation}
            </p>
            <a
              target="_blank"
              rel="noreferrer"
              className="link"
              href={"https://doi.org/" + s.doi}
            >
              DOI {s.doi}
              <ArrowUpRight size={18} aria-hidden />
            </a>
          </article>
        );
      })}
    </>
  );
}

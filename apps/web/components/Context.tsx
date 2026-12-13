import { ArrowUpRight } from "lucide-react";
import { resolutionDOI, resolutions, topicFor } from "@/lib/resolutions";
import s from "./Offer.module.css";

const sites = [
  ["hh.ru", "https://hh.ru/"],
  ["Хабр Карьера", "https://career.habr.com/vacancies"],
  ["Яндекс", "https://yandex.ru/jobs/vacancies"],
  ["Ozon", "https://career.ozon.ru/vacancy/"],
];

export function Context({ priority }: { priority?: string }) {
  const topic = topicFor(priority);
  if (!topic) return null;
  const chosen = resolutions[topic];
  return (
    <>
      <aside className={s.study}>
        <h3>Как часто выбирали похожую тему?</h3>
        <p>
          В исследовании новогодних обещаний у{" "}
          <strong>{chosen.percent}%</strong> из 1 062 участников первая цель
          относилась к категории «{chosen.label}».
        </p>
        <small>
          Участники сами вызвались на исследование. По частоте темы нельзя
          судить о вашем будущем или сходстве с конкретным человеком.
        </small>
        <a
          className="link"
          href={"https://doi.org/" + resolutionDOI}
          target="_blank"
          rel="noreferrer"
        >
          Oscarsson и др., 2020 · Рис. 1 <ArrowUpRight size={17} aria-hidden />
        </a>
      </aside>
      {priority === "Карьера" && (
        <aside className={s.jobs}>
          <h3>Где посмотреть вакансии</h3>
          <p>
            Сравните три вакансии. Выберите один навык, который нужен во всех
            трёх, и попробуйте его в небольшом проекте.
          </p>
          <div>
            {sites.map(([name, url]) => (
              <a target="_blank" rel="noreferrer" href={url} key={name}>
                {name}
                <ArrowUpRight size={16} aria-hidden />
              </a>
            ))}
          </div>
          <small>
            Ссылки на внешние сайты. ALTER не передаёт им ваши ответы.
          </small>
        </aside>
      )}
    </>
  );
}

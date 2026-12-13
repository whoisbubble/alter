import type { Metadata } from "next";
import Link from "next/link";
import { siteDomain } from "@/lib/site";
import {
  BookOpenText,
  Fingerprint,
  Orbit,
  Route,
  ScanSearch,
  Flag,
  ArrowUpRight,
  ChevronDown,
  ShieldCheck,
} from "lucide-react";
import { Brand } from "@/components/Brand";
import { Study } from "@/components/Study";
import { Intro, SavedPath } from "@/components/Intro";
import { Price, holiday, rub } from "@/components/Price";
import type { Offer } from "@/lib/api";
import { published, topics } from "@/lib/research";
import s from "./home.module.css";
const moduleIcons = [Fingerprint, BookOpenText, Orbit, Route, ScanSearch, Flag];
export const dynamic = "force-dynamic";
export function generateMetadata(): Metadata {
  const url = "https://" + siteDomain() + "/";
  return {
    alternates: { canonical: url },
    openGraph: { type: "website", url, siteName: "ALTER by bostoncrew" },
  };
}

async function catalog(): Promise<Offer | undefined> {
  try {
    const res = await fetch(
      (process.env.API_INTERNAL_URL || "http://127.0.0.1:8080") +
        "/api/v1/config",
      { cache: "no-store", signal: AbortSignal.timeout(2200) },
    );
    if (res.ok) return (await res.json()).offer;
  } catch {
    /* Suppress pricing when the API is offline. */
  }
}
export default async function Home() {
  const [items, offer] = await Promise.all([published(), catalog()]);
  const commercial = process.env.APP_ENV === "production";
  const promo = holiday(offer);
  const showCourse = items?.some((i) => i.id === "course");
  return (
    <main className="landing">
      <a className="skip" href="#start">
        К началу анализа
      </a>
      {offer && promo && (
        <a className={s.ribbon} href="#prices">
          Новогодняя цена <span>{rub(offer.amount)} за полный разбор</span>
          <ArrowUpRight aria-hidden size={16} />
        </a>
      )}
      <header className="wrap top">
        <Brand />
        <nav className="desktop" aria-label="Разделы">
          <a href="#method">Как это работает</a>
          <Link href="/research">Исследования</Link>
          <a href="#prices">Стоимость</a>
          <a href="#faq">Вопросы</a>
        </nav>
        <SavedPath />
      </header>
      <Intro />
      <section className={s.method} id="method">
        <div className="wrap">
          <h2>Как ALTER строит сценарии</h2>
          <p>
            Допустим, вы ведёте проекты и хотите перейти в аналитику. На учёбу
            есть два часа в неделю.
          </p>
          <ol className={s.modules}>
            {[
              [
                "PROFILE",
                "Ваши данные",
                "У вас уже есть опыт работы с проектами. Вспомните решение, для которого вам не хватало данных.",
              ],
              [
                "RESEARCH",
                "Исследовательская база",
                "Ищем работы о планировании учёбы. Проверяем, кого изучали, как измеряли результат и можно ли применить вывод к вашей задаче.",
              ],
              [
                "ENGINE",
                "Оценка времени",
                "Если на урок уйдёт 40 минут, у вас останется час и 20 минут, чтобы разобрать таблицу и построить график.",
              ],
              [
                "TIMELINE",
                "Альтернативные сценарии",
                "За год можно пройти курс или собрать портфолио. Какой из этих вариантов пригодится вам через три года?",
              ],
              [
                "INSIGHTS",
                "Личные наблюдения",
                "Преимущество знакомого проекта в том, что вы знаете его историю. Если на графике заметен скачок, вы можете вспомнить, что тогда произошло.",
              ],
              [
                "PATH",
                "Персональные рекомендации",
                "Выберите открытый набор данных о заказах. Постройте график по дням недели и попробуйте объяснить, чем выделяется один из дней.",
              ],
            ].map(([label, title, text], i) => {
              const Icon = moduleIcons[i];
              return (
                <li key={label}>
                  <details open={i === 0}>
                    <summary>
                      <i aria-hidden>
                        <Icon size={20} />
                      </i>
                      <span translate="no">ALTER {label}</span>
                      <b>{title}</b>
                      <ChevronDown size={20} aria-hidden />
                    </summary>
                    <p>{text}</p>
                  </details>
                </li>
              );
            })}
          </ol>
        </div>
      </section>
      <section id="research" className={s.evidence}>
        <div className="wrap">
          <div className={s.columns}>
            <div>
              <h2>Откуда берутся рекомендации</h2>
              <p>
                {showCourse &&
                  "Поможет ли план занятий закончить онлайн-курс? На трёх курсах HarvardX части слушателей предложили записать свой план и сравнили результаты обеих групп. "}
                В личном разборе можно открыть каждую использованную статью и
                проверить, к кому применимы её выводы.
              </p>
              <Link className="link" href="/research">
                Библиотека ALTER {items?.length ? "(" + items.length + ")" : ""}
                <ArrowUpRight size={18} aria-hidden />
              </Link>
            </div>
            {showCourse ? (
              <Study />
            ) : (
              <p>Примеры из библиотеки сейчас недоступны.</p>
            )}
          </div>
          <div className={s.papers}>
            {["future", "habit", "time"].map((id) => {
              const paper = items?.find((i) => i.id === id);
              return (
                paper && (
                  <Link key={id} href={"/research#" + id}>
                    {topics[id]}, {paper.year}
                    <ArrowUpRight size={16} aria-hidden />
                  </Link>
                )
              );
            })}
          </div>
        </div>
      </section>
      <section className={"wrap " + s.prices} id="prices">
        <h2>Что входит в анализ</h2>
        <dl>
          <div>
            <dt>Первый анализ</dt>
            <dd>
              Профиль, один возможный сценарий, источники и карточка, которую
              можно сохранить.
            </dd>
            <dd>Бесплатно</dd>
          </div>
          <div>
            <dt>Полный анализ</dt>
            <dd>
              Сравните три сценария и узнайте, сколько времени останется, если
              часть недель выпадет. Получите план на 7, 30 и 90 дней и ещё три
              стиля карточек.
            </dd>
            <dd>
              {offer ? <Price offer={offer} /> : "Цена временно недоступна"}
            </dd>
          </div>
          <div>
            <dt>ALTER Daily</dt>
            <dd>
              Дневник событий и пересмотр сценариев с учётом новых
              обстоятельств. Подписка в разработке.
            </dd>
            <dd>339 ₽ за 30 дней</dd>
          </div>
        </dl>
        {commercial ? (
          <p>
            Разовая оплата через Platega. Без подписки.{" "}
            <Link className="link" href="/legal/offer">
              Условия покупки
            </Link>
          </p>
        ) : (
          <p>Сейчас полный разбор можно открыть без оплаты.</p>
        )}
        <Link href="/app?start=1" className="primary">
          Начать бесплатно
        </Link>
      </section>
      <section id="faq" className="wrap section">
        <h2>Частые вопросы</h2>
        {[
          [
            "Насколько точны сценарии?",
            "Это предположения о том, что может измениться при заданных условиях. Проценты в публикациях относятся к участникам исследований. Личную вероятность успеха мы не рассчитываем.",
          ],
          [
            "Какие данные нужны?",
            "Достаточно одной фразы о цели. Например, «Хочу сменить работу, на учёбу есть два часа в неделю». В профиле можно отдельно разобрать фото и подобрать оформление карточки.",
          ],
          [
            "Кто увидит мои ответы?",
            "Ответы хранятся на сервере ALTER. Обычно сценарий строится по правилам. Для разбора с DeepSeek нужно отдельное согласие. В профиле можно скачать свои ответы или удалить их.",
          ],
          [
            "Как показать результат друзьям?",
            "Откройте карточку, проверьте подписи и сохраните её или отправьте через меню телефона. Полный текст разбора останется в вашем профиле.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <ChevronDown size={20} aria-hidden />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
      <footer className="wrap flex items-center justify-between flex-wrap gap-4">
        <Brand />
        <Link className="link" href="/legal/privacy">
          <ShieldCheck size={18} aria-hidden />
          Приватность и условия
        </Link>
        {commercial && (
          <>
            <Link className="link" href="/legal/contacts">
              Поддержка
            </Link>
            <Link className="link" href="/legal/offer">
              Оферта
            </Link>
          </>
        )}
      </footer>
    </main>
  );
}

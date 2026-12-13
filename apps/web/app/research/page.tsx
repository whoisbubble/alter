import { Brand } from "@/components/Brand";
import { published } from "@/lib/research";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Library from "@/components/Library";
export const dynamic = "force-dynamic";
export default async function Research() {
  const data = await published();
  return (
    <main className="reader">
      <header className="flex items-center justify-between gap-3 flex-wrap">
        <Brand />
        <Link className="link" href="/app">
          В приложение <ArrowRight size={17} aria-hidden />
        </Link>
      </header>
      <h1>Библиотека исследований</h1>
      <p>
        Что помогает закончить онлайн-курс? Сколько времени уходит на новую
        привычку? В каждой записи есть вывод, ограничения и ссылка на
        публикацию. Проценты показывают результаты участников исследования.
      </p>
      {data ? (
        <Library items={data} />
      ) : (
        <a className="link" href="/research">
          Не удалось загрузить библиотеку. Попробовать ещё раз
        </a>
      )}
    </main>
  );
}

import Link from "next/link";
import { ArrowUpRight, Waypoints } from "lucide-react";
import { Trajectory } from "./Trajectory";
import s from "./Intro.module.css";
export function Intro() {
  return (
    <section id="start" className={s.hero}>
      <div className={s.lead}>
        <div className={s.badge} translate="no">
          <Waypoints size={16} aria-hidden />
          LIFE SIMULATION<span>2027</span>
        </div>
        <h1>
          У вашей жизни <br />
          больше одного будущего.
        </h1>
        <p>
          Назовите одну цель на 2027 год. ALTER покажет, как вписать её в вашу
          неделю и что может измениться к декабрю.
        </p>
        <Link href="/app" className="primary">
          Исследовать своё будущее
          <ArrowUpRight size={21} aria-hidden />
        </Link>
        <small>Первый анализ бесплатно</small>
      </div>
      <Trajectory />
    </section>
  );
}

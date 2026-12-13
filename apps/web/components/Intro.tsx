"use client";
import { GlassButton } from "@/components/liquid-glass";
import { ArrowUpRight, Waypoints, CircleUserRound } from "lucide-react";
import { Trajectory } from "./Trajectory";
import s from "./Intro.module.css";
export function Intro() {
  return (
    <section id="start" className={s.hero}>
      <div className={s.lead}>
        <div className={s.badge} translate="no">
          <Waypoints size={16} aria-hidden />
          СЦЕНАРИИ НА ГОД<span>2027</span>
        </div>
        <h1>
          У вашей жизни <br />
          больше одного будущего.
        </h1>
        <p>
          Два часа в неделю — это 104 часа за год. Расскажите, на что хотите их
          потратить. ALTER покажет, как может выглядеть ваш декабрь.
        </p>
        <GlassButton
          asChild
          size="lg"
          material="tinted"
          className="bg-[#5941de] text-white"
          icon={<ArrowUpRight size={21} aria-hidden />}
        >
          <a href="/app?start=1">Исследовать своё будущее</a>
        </GlassButton>
        <small>Первый анализ бесплатно</small>
      </div>
      <Trajectory />
    </section>
  );
}
export function SavedPath() {
  return (
    <GlassButton
      size="md"
      material="clear"
      asChild
      iconPosition="start"
      icon={<CircleUserRound aria-hidden />}
    >
      <a href="/app">Мой путь</a>
    </GlassButton>
  );
}

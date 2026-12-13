"use client";

import { Camera, Check, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { AppearanceResult, Frame } from "@/lib/appearance";
import { useCover } from "./CoverContext";
import s from "./Appearance.module.css";

const frames = [
  ["none", "Без очков"],
  ["oval", "Овал"],
  ["square", "Прямоугольник"],
] as const;

export function Appearance() {
  const { preview } = useCover();
  // Changing the file discards the old canvases, worker and result together.
  return <Portrait key={preview} />;
}

function Portrait() {
  const { preview, selectFile, problem } = useCover();
  const image = useRef<HTMLImageElement>(null);
  const oval = useRef<HTMLCanvasElement>(null);
  const square = useRef<HTMLCanvasElement>(null);
  const cancel = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [result, setResult] = useState<AppearanceResult>();
  const [frame, setFrame] = useState<Frame | "none">("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => cancel.current?.abort(), []);

  async function analyse() {
    if (busy || problem) return;
    const controller = new AbortController();
    cancel.current = controller;
    setBusy(true);
    setError("");
    const timeout = setTimeout(() => controller.abort("timeout"), 45000);
    try {
      const { inspectPortrait } = await import("@/lib/appearance");
      if (!image.current || !oval.current || !square.current) return;
      const data = await inspectPortrait(
        image.current,
        oval.current,
        square.current,
        controller.signal,
      );
      if (typeof data === "string") setError(data);
      else {
        setResult(data);
        setFrame(data.frame);
        heading.current?.focus({ preventScroll: true });
        heading.current?.scrollIntoView({ block: "nearest" });
      }
    } catch {
      setError(
        "Разбор не загрузился. Проверьте соединение и повторите попытку. Если ошибка останется, откройте страницу в другом браузере.",
      );
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  }

  return (
    <section aria-label="Разбор внешности" className={s.panel}>
      <div className={s.layout} data-selected={!!preview}>
        <div className={s.heading}>
          <h3 tabIndex={-1} ref={heading}>
            {result ? "Что видно на фото" : "Разбор внешности"}
          </h3>
          {!result && (
            <p>
              По форме лица и изгибу бровей подберём оправу. Её можно примерить
              прямо на снимке.
            </p>
          )}
        </div>

        {preview && (
          <div className={s.figure}>
            <div className={s.image}>
              <Image
                ref={image}
                unoptimized
                fill
                src={preview}
                alt="Выбранный портрет"
              />
              <canvas ref={oval} hidden={frame !== "oval"} aria-hidden="true" />
              <canvas
                ref={square}
                hidden={frame !== "square"}
                aria-hidden="true"
              />
            </div>
            {result && (
              <div
                className={s.switches}
                role="group"
                aria-label="Примерка оправы"
              >
                {frames.map(([value, name]) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={frame === value}
                    onClick={() => setFrame(value)}
                  >
                    {frame === value && <Check size={16} aria-hidden="true" />}
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className={s.content}>
          <div role="status" aria-atomic="true">
            {busy && <p>Загружаем модель и проверяем снимок…</p>}
            {result && (
              <>
                <p>{result.contour}</p>
                <p>{result.eyebrows}</p>
                <p>{result.hairstyle}</p>
                <small>
                  {result.angled
                    ? "Лицо повёрнуто. Для более точной примерки возьмите фото анфас."
                    : "Ракурс и свет могут изменить видимые пропорции лица."}
                </small>
              </>
            )}
          </div>
          {!result && (
            <small>
              Выберите свой портрет анфас, без очков и других людей в кадре.
              Только для взрослых. JPG, PNG или WebP до 5 МБ.
            </small>
          )}
          {(problem || error) && (
            <p role="alert" className={s.error}>
              {problem || error}
            </p>
          )}
          <div className={s.actions}>
            {preview && !result && (
              <button
                type="button"
                className={s.primary}
                aria-disabled={busy || !!problem}
                onClick={analyse}
              >
                Разобрать моё фото
              </button>
            )}
            <label className={preview && !result ? s.link : s.primary}>
              <Camera size={19} aria-hidden="true" />
              {preview ? "Заменить" : "Выбрать фото"}
              <input
                className="sr-only"
                name="localPortrait"
                aria-label="Выбрать фото для разбора внешности"
                type="file"
                accept="image/png,image/webp,image/jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void selectFile(f);
                  e.target.value = "";
                }}
              />
            </label>
            {preview && (
              <button
                type="button"
                className={s.link}
                onClick={() => void selectFile()}
              >
                <X size={18} aria-hidden="true" /> Убрать снимок
              </button>
            )}
          </div>
          <small>
            Снимок остаётся на устройстве.{" "}
            {result
              ? "Примерка не повлияет на сценарии жизни и не появится в карточке."
              : "При первом разборе браузер загрузит около 19 МБ."}
          </small>
        </div>
      </div>
    </section>
  );
}

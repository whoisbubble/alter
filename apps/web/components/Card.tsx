"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import {
  topicFor,
  resolutions,
  resolutionDOI,
  type Resolution,
} from "@/lib/resolutions";
import { photoSlot } from "@/lib/card-photo";
const Appearance = dynamic(() =>
  import("./Appearance").then((m) => m.Appearance),
);
import { Download, Share2, ArrowLeft, ImagePlus, Check } from "lucide-react";
import {
  saveFile,
  type Profile,
  type Portrait,
  type CardCopy,
  type CardTemplate,
} from "@/lib/api";

import { useCover } from "./CoverContext";
const templates: CardTemplate[] = ["chapter", "letter", "vector", "timeline"];
async function compose(
  layer: Blob,
  background: Blob,
  format: string,
  pan: number,
  zoom: number,
) {
  if (
    background.size > 5_000_000 ||
    !["image/jpeg", "image/webp", "image/png"].includes(background.type)
  )
    throw Error();
  const [ink, art] = await Promise.all([
    createImageBitmap(layer),
    createImageBitmap(background),
  ]);
  try {
    const w = ink.width,
      h = ink.height;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d");
    if (!c) throw Error();
    const { x, y, size } = photoSlot(format);
    const scale = Math.max(size / art.width, size / art.height) * zoom;
    const aw = art.width * scale,
      ah = art.height * scale;
    c.drawImage(art, x + (size - aw) * pan, y + (size - ah) * pan, aw, ah);
    c.drawImage(ink, 0, 0);
    return await new Promise<Blob>((ok, no) =>
      canvas.toBlob((b) => (b ? ok(b) : no()), "image/png"),
    );
  } finally {
    ink.close();
    art.close();
  }
}
export default function Card({
  id,
  profile,
  portrait,
  unlocked,
  close,
}: {
  id: string;
  profile: Profile;
  portrait?: Portrait;
  unlocked: boolean;
  close: () => void;
}) {
  const cover = useCover();
  const suggested = topicFor(profile.priorities[0]);
  const [metrics, selectMetrics] = useState<"time" | "survey" | "none">(
    profile.minutes > 0 ? "time" : suggested === "work" ? "survey" : "none",
  );
  const [resolution, setResolution] = useState<Resolution | undefined>(
    suggested,
  );
  const [minutes, setMinutes] = useState(profile.minutes);
  const [format, kind] = useState("story"),
    [horizon, year] = useState(9),
    [show, toggle] = useState(false),
    [name, rename] = useState(profile.name.slice(0, 32)),
    [custom, include] = useState(false),
    [text, edit] = useState(profile.goal.slice(0, 84)),
    [selectedPhoto, pick] = useState<string>(),
    [fitPhoto, fit] = useState(false),
    [err, warn] = useState(""),
    [retry, refresh] = useState(0),
    [palette, paint] = useState(0),
    [template, style] = useState<CardTemplate>("chapter"),
    [pan, move] = useState(0.5),
    [zoom, scale] = useState(1),
    [wording, display] = useState(!!portrait),
    [edits, update] = useState<Partial<Record<CardTemplate, CardCopy>>>({}),
    [tags, tagEdit] = useState(portrait?.tags ?? []);
  const [ink, setInk] = useState<{ blob: Blob; key: string }>();
  const [png, set] = useState<{
    blob: Blob;
    url: string;
    key: string;
    photo?: File;
  }>();
  const copy = edits[template] ??
    portrait?.cards?.[template] ?? {
      title: portrait?.title ?? "Моё будущее",
      line: portrait?.line ?? "",
    };
  function editCopy(changes: Partial<CardCopy>) {
    update((prev) => ({ ...prev, [template]: { ...copy, ...changes } }));
  }
  const photo = selectedPhoto === cover.preview ? cover.file : undefined;
  const request = JSON.stringify({
    id,
    format,
    horizon,
    name: show ? name : "",
    text: custom ? text : "",
    template,
    layer: true,
    weeklyMinutes: metrics === "time" && minutes > 0 ? minutes : undefined,
    resolution: metrics === "survey" ? resolution : undefined,
    palette,
    photo: !!photo,
    title: wording ? copy.title : "",
    line: wording && !custom ? copy.line : "",
    tags: wording ? tags.filter((t) => t.trim()) : [],
  });
  const key = JSON.stringify([request, pan, zoom]);
  const active =
    !(
      (metrics === "time" && !minutes) ||
      (metrics === "survey" && !resolution)
    ) &&
    !cover.pending &&
    png?.key === key &&
    photo === png.photo
      ? png
      : undefined;
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      warn("");
      try {
        const res = await fetch("/card", {
          method: "POST",
          headers: { "X-Alter": "1", "Content-Type": "application/json" },
          body: request,
          signal: ctrl.signal,
        });
        if (!res.ok) {
          if (!ctrl.signal.aborted)
            warn(
              res.status === 422
                ? "Сократите текст или уберите один из тегов."
                : "Не удалось собрать карточку. Повторите попытку.",
            );
          return;
        }
        const blob = await res.blob();
        if (!ctrl.signal.aborted) setInk({ blob, key: request });
      } catch {
        if (!ctrl.signal.aborted)
          warn("Не удалось загрузить оформление. Проверьте соединение.");
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [request, retry]);
  useEffect(() => {
    if (!ink || ink.key !== request) return;
    const ctrl = new AbortController();
    let url = "";
    const task = setTimeout(async () => {
      warn("");
      try {
        const blob = photo
          ? await compose(ink.blob, photo, format, pan, zoom)
          : ink.blob;
        if (ctrl.signal.aborted) return;
        url = URL.createObjectURL(blob);
        set({ url, blob, key, photo });
      } catch {
        if (!ctrl.signal.aborted)
          warn(
            "Не удалось прочитать фото. Выберите JPEG, PNG или WebP до 5 МБ.",
          );
      }
    }, 50);
    return () => {
      clearTimeout(task);
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [ink, request, photo, key, pan, zoom, format, retry]);
  function changePhoto(preview?: string) {
    move(0.5);
    scale(1);
    pick(preview);
    warn("");
  }
  const filename =
    "ALTER-" + (2026 + horizon) + "-" + template + "-" + format + ".png";
  async function share() {
    if (!active) return;
    const files = [new File([active.blob], filename, { type: "image/png" })];
    if (!navigator.canShare?.({ files })) {
      saveFile(active.blob, filename);
      return;
    }
    try {
      await navigator.share({ files });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        warn("Не удалось поделиться. Сохраните PNG.");
    }
  }
  return (
    <div className="panel wide cardEditor">
      <button className="link" onClick={close}>
        <ArrowLeft size={18} aria-hidden />К результату
      </button>

      <h1>Карточка для публикации</h1>
      <div className="editor">
        <div
          className="picture"
          style={{ aspectRatio: format === "story" ? "9/16" : "4/5" }}
        >
          {active ? (
            <Image
              src={active.url}
              alt="Итоговая карточка ALTER"
              unoptimized
              width={1080}
              height={format === "story" ? 1920 : 1350}
            />
          ) : (
            <span role="status">
              {metrics === "time" && !minutes
                ? "Укажите время на неделю."
                : metrics === "survey" && !resolution
                  ? "Выберите тему для сравнения."
                  : err || "Готовим карточку…"}
            </span>
          )}
        </div>
        <div className="stack tools">
          {unlocked && (
            <div
              className="chips layouts"
              role="group"
              aria-label="Стиль карточки"
            >
              {templates.map((t, i) => (
                <button
                  type="button"
                  key={t}
                  aria-pressed={template === t}
                  onClick={() => style(t)}
                >
                  {["Моё будущее", "Три сценария", "Мой вектор", "Таймлайн"][i]}
                </button>
              ))}
            </div>
          )}
          <div className="chips" role="group" aria-label="Год на карточке">
            {[1, 4, 9, 19].map((x) => (
              <button
                type="button"
                key={x}
                aria-pressed={horizon === x}
                onClick={() => year(x)}
              >
                {2026 + x}
              </button>
            ))}
          </div>
          <div className="metricTools">
            <div className="chips" role="group" aria-label="Цифры на карточке">
              {(["time", "survey", "none"] as const).map((x, i) => (
                <button
                  type="button"
                  aria-pressed={x === metrics}
                  key={x}
                  onClick={() => selectMetrics(x)}
                >
                  {["Моё время", "Исследование", "Без цифр"][i]}
                </button>
              ))}
            </div>
            {metrics === "time" && (
              <div>
                <label>
                  Минут в неделю
                  <input
                    inputMode="numeric"
                    name="cardMinutes"
                    autoComplete="off"
                    value={minutes || ""}
                    placeholder="От 1 до 10 080"
                    onChange={(e) =>
                      setMinutes(
                        Math.min(
                          10080,
                          Number(e.target.value.replace(/\D/g, "").slice(0, 5)),
                        ),
                      )
                    }
                  />
                </label>
                <small>
                  Доля всей недели и итог за 52 недели. Меняется только
                  карточка.
                </small>
              </div>
            )}
            {metrics === "survey" && (
              <div>
                <label>
                  Тема новогодней цели
                  <select
                    value={resolution ?? ""}
                    onChange={(e) =>
                      setResolution(e.target.value as Resolution)
                    }
                  >
                    <option value="" disabled>
                      Выберите тему
                    </option>
                    {Object.entries(resolutions).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  Доля участников по теме первой цели.{" "}
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={"https://doi.org/" + resolutionDOI}
                  >
                    Источник и выборка
                  </a>
                </small>
              </div>
            )}
          </div>
          <div className="arts">
            {["Лаванда", "Голубой", "Мята"].map((v, i) => (
              <button
                type="button"
                className="swatch"
                aria-label={v}
                key={v}
                data-palette={i}
                aria-pressed={palette === i}
                onClick={() => paint(i)}
              >
                {palette === i && <Check size={18} aria-hidden />}
              </button>
            ))}
            {cover.file && !photo ? (
              <button
                className="upload"
                type="button"
                onClick={() => changePhoto(cover.preview)}
              >
                <ImagePlus size={19} aria-hidden />
                Добавить выбранное фото
              </button>
            ) : (
              <label className="upload">
                <ImagePlus size={19} aria-hidden />
                {photo ? "Сменить" : "Своё фото"}
                <input
                  className="sr-only"
                  type="file"
                  name="cover"
                  accept="image/png,image/webp,image/jpeg"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void cover.selectFile(f, changePhoto);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
          {cover.problem && <p role="alert">{cover.problem}</p>}
          {photo && (
            <>
              <button
                className="link"
                onClick={() => {
                  changePhoto();
                  void cover.selectFile();
                }}
              >
                Убрать фото
              </button>
              <details>
                <summary>
                  <span>Кадрировать фото</span>
                </summary>
                <label>
                  Масштаб
                  <input
                    type="range"
                    min={1}
                    max={2.5}
                    step={0.05}
                    name="zoom"
                    autoComplete="off"
                    value={zoom}
                    onChange={(e) => scale(Number(e.target.value))}
                  />
                </label>
                <label>
                  Положение
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    name="crop"
                    autoComplete="off"
                    value={pan}
                    onChange={(e) => move(Number(e.target.value))}
                  />
                </label>
              </details>
            </>
          )}
          <div className="chips">
            {["story", "post"].map((x, i) => (
              <button
                key={x}
                aria-pressed={format === x}
                onClick={() => kind(x)}
              >
                {i ? "Пост 4:5" : "История 9:16"}
              </button>
            ))}
          </div>
          {err && (
            <p role="alert">
              {err}{" "}
              <button className="link" onClick={() => refresh(retry + 1)}>
                Повторить
              </button>
            </p>
          )}
          <button
            disabled={!active}
            className="primary full"
            onClick={() => active && saveFile(active.blob, filename)}
          >
            <Download size={19} aria-hidden />
            Скачать PNG
          </button>
          <button disabled={!active} className="secondary full" onClick={share}>
            <Share2 size={18} aria-hidden />
            Поделиться или сохранить
          </button>

          <small>
            Проверьте текст перед отправкой. Фото добавляется на этом
            устройстве. Имя и цель скрыты, пока вы сами их не включите.
          </small>
          <details>
            <summary>
              <span>Изменить подпись и имя</span>
            </summary>
            <label className="check">
              <input
                type="checkbox"
                checked={wording}
                onChange={(e) => display(e.target.checked)}
              />
              Текст по моим ответам
            </label>
            {wording && (
              <>
                <label>
                  Заголовок
                  <input
                    name="title"
                    autoComplete="off"
                    value={copy.title}
                    maxLength={36}
                    onChange={(e) => editCopy({ title: e.target.value })}
                  />
                </label>
                {!custom && (
                  <label>
                    Фраза
                    <input
                      name="line"
                      autoComplete="off"
                      value={copy.line}
                      maxLength={120}
                      onChange={(e) => editCopy({ line: e.target.value })}
                    />
                  </label>
                )}
                {tags.map((t, i) => (
                  <label key={i}>
                    Тег {i + 1}
                    <input
                      name={"tag-" + i}
                      autoComplete="off"
                      value={t}
                      maxLength={22}
                      placeholder="Можно убрать…"
                      onChange={(e) =>
                        tagEdit(
                          tags.map((item, k) =>
                            k === i ? e.target.value : item,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              </>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={custom}
                onChange={(e) => include(e.target.checked)}
              />
              Добавить мою цель
            </label>
            {custom && (
              <label>
                Подпись на карточке
                <input
                  maxLength={84}
                  name="caption"
                  autoComplete="off"
                  value={text}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={show}
                onChange={(e) => toggle(e.target.checked)}
              />
              Показать имя
            </label>
            {show && (
              <label>
                Имя на карточке
                <input
                  maxLength={32}
                  name="name"
                  autoComplete="off"
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
            )}
          </details>
          <details onToggle={(e) => fit(e.currentTarget.open)}>
            <summary>
              <span>Подобрать оформление по фото</span>
            </summary>
            {fitPhoto && <Appearance />}
          </details>
        </div>
      </div>
    </div>
  );
}

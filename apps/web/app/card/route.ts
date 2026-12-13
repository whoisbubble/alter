import { cardPng, type Poster } from "./poster";
import { isResolution } from "@/lib/resolutions";
export const runtime = "nodejs";
const headers = {
  "Cache-Control": "private, no-store",
  "Content-Type": "image/png",
  "X-Content-Type-Options": "nosniff",
};

const allowedFields = new Set([
  "id",
  "name",
  "text",
  "title",
  "line",
  "tags",
  "layer",
  "photo",
  "weeklyMinutes",
  "resolution",
  "palette",
  "template",
  "horizon",
  "format",
]);
const clean = (s: unknown, n: number) =>
  typeof s === "string" &&
  s.length <= n &&
  !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff\ufffe\uffff\u202a-\u202e\u2066-\u2069]/u.test(
    s,
  );
export async function POST(req: Request) {
  if (req.headers.get("x-alter") !== "1" || !req.body)
    return new Response(null, { status: 403 });
  const reader = req.body.getReader();
  let payload = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    payload += Buffer.from(value).toString("latin1");
    if (payload.length > 2048) return new Response(null, { status: 413 });
  }

  let p;
  try {
    p = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        Buffer.from(payload, "latin1"),
      ),
    );
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    !p ||
    Object.keys(p).some((key) => !allowedFields.has(key)) ||
    typeof p.id !== "string" ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(p.id) ||
    !clean(p.name, 32) ||
    !clean(p.text, 84) ||
    !clean(p.title ?? "", 36) ||
    !clean(p.line ?? "", 120) ||
    (p.tags !== undefined &&
      (!Array.isArray(p.tags) ||
        p.tags.length > 3 ||
        p.tags.some((t: unknown) => !clean(t, 22)))) ||
    (p.layer !== undefined && typeof p.layer !== "boolean") ||
    (p.weeklyMinutes !== undefined &&
      (!Number.isInteger(p.weeklyMinutes) ||
        p.weeklyMinutes < 1 ||
        p.weeklyMinutes > 10080)) ||
    (p.resolution !== undefined &&
      (!isResolution(p.resolution) || p.weeklyMinutes !== undefined)) ||
    (p.photo !== undefined && typeof p.photo !== "boolean") ||
    (p.palette !== undefined && ![0, 1, 2].includes(p.palette)) ||
    !["chapter", "letter", "vector", "timeline"].includes(
      p.template ?? "chapter",
    ) ||
    ![1, 3, 4, 9, 19].includes(p.horizon) ||
    !["story", "post"].includes(p.format)
  )
    return new Response(null, { status: 400 });
  const auth = await fetch(
    (process.env.API_INTERNAL_URL || "http://127.0.0.1:8080") +
      "/api/v1/analyses/" +
      p.id +
      "/card",
    {
      method: "POST",
      headers: {
        cookie: req.headers.get("cookie") || "",
        origin: req.headers.get("origin") || "",
        "x-alter": "1",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    },
  ).catch(() => null);
  if (!auth) return new Response(null, { status: 503 });
  if (!auth.ok) return new Response(null, { status: auth.status });

  const templates = (await auth.json().catch(() => null))?.templates;
  const style = p.template ?? "chapter";
  if (!Array.isArray(templates) || !templates.includes(style))
    return new Response(null, { status: 403 });
  // Do not fetch the profile or accept file bytes or user-provided artwork.
  const poster: Poster = {
    format: p.format,
    template: style,
    year: 2026 + p.horizon,
    palette: p.palette ?? 0,
    title: (p.title ?? "").trim(),
    text: p.text.trim() || p.line?.trim() || "",
    tags: (p.tags ?? []).map((tag: string) => tag.trim()).filter(Boolean),
    name: p.name.trim(),
    weeklyMinutes: p.weeklyMinutes,
    resolution: p.resolution,
    photo: !!p.photo && !!p.layer,
  };
  const image = await cardPng(poster);
  if (!image) return new Response(null, { status: 422 });
  return new Response(new Uint8Array(image), { headers });
}

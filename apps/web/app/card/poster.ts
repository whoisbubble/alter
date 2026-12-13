import { Resvg, renderAsync } from "@resvg/resvg-js";
import path from "node:path";
import { siteDomain } from "../../lib/site";
import { photoSlot } from "../../lib/card-photo";
import {
  resolutions,
  resolutionDOI,
  type Resolution,
} from "../../lib/resolutions";
import { art, gradientDefs, ink, palettes } from "./trajectory";

export type Poster = {
  format: "post" | "story";
  template: "chapter" | "letter" | "vector" | "timeline";
  palette: 0 | 1 | 2;
  year: number;
  photo: boolean;
  name: string;
  title: string;
  text: string;
  tags: string[];
  weeklyMinutes?: number;
  resolution?: Resolution;
};

const categories = {
  chapter: "MY FUTURE",
  letter: "THREE POSSIBLE LIVES",
  vector: "MY PERSONAL VECTOR",
  timeline: "ALTERNATIVE TIMELINE",
};
const options = {
  font: {
    fontFiles: ["Manrope-500.ttf", "Manrope-800.ttf", "Emoji.ttf"].map((f) =>
      path.join(process.cwd(), "public", f),
    ),
    defaultFontFamily: "Manrope",
    loadSystemFonts: false,
  },
};
const xml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const graphemes = new Intl.Segmenter("ru", { granularity: "grapheme" });

function text(
  x: number,
  y: number,
  str: string,
  size: number,
  bold = true,
  fill = ink,
  anchor = "start",
) {
  return `<text x="${x}" y="${y}" font-family="Manrope" font-size="${size}" font-weight="${bold ? 800 : 500}" fill="${fill}" text-anchor="${anchor}">${xml(str)}</text>`;
}

// One measurement per word, only within a single render. Do not retain user
// strings in a shared font cache. Split long words on complete graphemes.
function fit(
  str: string | string[],
  target: number,
  bold: boolean,
  maxLines: number,
) {
  const width = (word: string) =>
    new Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="16000" height="180">${text(0, 120, word, 100, bold)}</svg>`,
      options,
    ).getBBox()?.width ?? 0;
  const separator = Array.isArray(str) ? " • " : " ";
  const gap = Array.isArray(str) ? 84 : 25;
  const tokens = (Array.isArray(str) ? str : str.split(/\s+/))
    .filter(Boolean)
    .map((s) => ({ s, w: width(s) }));
  for (let size = target; size >= 28; size -= 2) {
    const limit = (900 * 100) / size;
    const rows: string[] = [];
    let row = "",
      w = 0;
    for (const word of tokens) {
      if (word.w > limit) {
        if (row) rows.push(row);
        const chars = Array.from(graphemes.segment(word.s), (x) => x.segment);
        const n = Math.max(1, Math.floor((chars.length * limit) / word.w));
        while (chars.length > n) rows.push(chars.splice(0, n).join(""));
        row = chars.join("");
        w = word.w;
      } else if (row && w + word.w + gap > limit) {
        rows.push(row);
        row = word.s;
        w = word.w;
      } else {
        w += word.w + (row ? gap : 0);
        row += (row ? separator : "") + word.s;
      }
    }
    if (row) rows.push(row);
    if (rows.length <= maxLines) {
      const actual = Math.max(...rows.map(width), 1);
      const finalSize = Math.min(size, Math.floor((905 * 100) / actual));
      if (finalSize >= 28) return { rows, size: finalSize };
    }
  }
  return null;
}

const minutesPerWeek = 7 * 24 * 60;
const weeks = 52;
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

function duration(minutes: number) {
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  return [h && number.format(h) + " ч", m && m + " мин"]
    .filter(Boolean)
    .join(" ");
}

export function timeBudget(minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > minutesPerWeek)
    throw new RangeError();
  const fraction = (100 * minutes) / minutesPerWeek;
  const share =
    fraction < 0.1
      ? "<0,1%"
      : minutes < minutesPerWeek && fraction >= 99.95
        ? "<100%"
        : number.format(fraction) + "%";
  const annual = minutes * weeks;
  return {
    share,
    annual: duration(annual),
    condition: `Если выделять по ${duration(minutes)} каждую из ${weeks} недель`,
    totals: Array.from({ length: weeks }, (_, i) => minutes * (i + 1)),
  };
}

// The central scale is cumulative time, independent of how small the share
// is. Each bar starts at zero and grows by one weekly allocation.
function budgetGraphic(p: Poster, minutes: number) {
  const { light } = palettes[p.palette];
  const values = timeBudget(minutes);
  const story = p.format === "story";
  const h = story ? 246 : 166;
  const depth = story ? 76 : 50;
  const bottom = story ? 103 : 69;
  const maximum = values.totals[weeks - 1];
  const bars = values.totals
    .map((total, index) => {
      const height = (depth * total) / maximum;
      return `<rect x="${371 + index * 6}" y="${bottom - height}" width="4.3" height="${height}" rx="1.5" fill="${index % 13 === 12 ? "#fff" : light}" />`;
    })
    .join("");
  const value = (x: number, v: string, description: string) => {
    const size = Math.min(
      story ? 78 : 58,
      Math.floor(496 / Math.max(1, v.length)),
    );
    return (
      text(x, bottom, v, size, true, "white", "middle") +
      text(
        x,
        bottom + (story ? 48 : 36),
        description,
        story ? 37 : 30,
        false,
        "#ffffff",
        "middle",
      )
    );
  };
  return `${value(218, values.share, "недели")}
  ${bars}
  ${text(368, bottom + (story ? 45 : 33), "1 нед.", story ? 30 : 25, false, "white")}
  ${text(684, bottom + (story ? 45 : 33), "52 нед.", story ? 30 : 25, false, "white", "end")}
  ${value(843, values.annual, "за год")}
  ${text(540, h - (story ? 33 : 19), values.condition, story ? 36 : 30, false, "white", "middle")}`;
}

export function resolutionNote(topic: Resolution) {
  const { label, percent } = resolutions[topic];
  return {
    label,
    percent,
    finding: `Тема первой новогодней цели у ${percent}% опрошенных.`,
    source: `n = 1 062  •  doi.org/${resolutionDOI}`,
  };
}

function resolutionGraphic(story: boolean, topic: Resolution) {
  const { label, percent, finding, source } = resolutionNote(topic);
  const cx = story ? 181 : 173,
    cy = story ? 123 : 83;
  const radius = story ? 81 : 61;
  const length = 2 * Math.PI * radius;
  const portion = (length * percent) / 100;
  const x = story ? 295 : 275;
  // A butt cap keeps even a 1% arc proportional to the published share.
  return `<g fill="none" stroke="white" stroke-width="${story ? 13 : 10}">
  <circle cx="${cx}" cy="${cy}" r="${radius}" opacity=".21"/>
  <circle cx="${cx}" cy="${cy}" r="${radius}" transform="rotate(-90 ${cx} ${cy})"
     stroke-dasharray="${portion} ${length - portion}"/>
 </g>
 ${text(cx, cy + (story ? 23 : 16), percent + "%", story ? 66 : 46, true, "white", "middle")}
 ${text(x, story ? 77 : 54, label, story ? 53 : 42, true, "white")}
 ${text(x, story ? 141 : 102, finding, story ? 28 : 29, false, "white")}
 ${text(x, story ? 200 : 144, source, story ? 28 : 27, false, "#e3e9ff")}`;
}

function metricGraphic(p: Poster, top: number) {
  const { accent, line } = palettes[p.palette];
  const story = p.format === "story";
  const h = story ? 246 : 166;
  const content =
    p.resolution !== undefined
      ? resolutionGraphic(story, p.resolution)
      : p.weeklyMinutes !== undefined
        ? budgetGraphic(p, p.weeklyMinutes)
        : "";
  if (!content) return "";
  return `<g transform="translate(0 ${top})">
  <defs><linearGradient id="glass" x1="0" x2="1" y1="0" y2="1"><stop stop-color="${accent}"/><stop offset="1" stop-color="#202544"/></linearGradient></defs>
  <rect x="68" width="944" height="${h}" rx="${story ? 42 : 32}" fill="url(#glass)"/>
  <rect x="71" y="3" width="938" height="${h - 6}" rx="${story ? 39 : 29}" stroke="${line}" stroke-width="2" fill="none" opacity=".6"/>
${content}
 </g>`;
}

function copy(p: Poster, bottom: number, hasMetrics: boolean) {
  const story = p.format === "story";
  const compact = !story && hasMetrics;
  const title = fit(p.title, story ? 86 : compact ? 64 : 73, true, 2);
  const body = fit(p.text, story ? 48 : compact ? 36 : 42, false, 4);
  const name = fit(p.name, compact ? 32 : 38, true, 2);
  const tags = fit(
    hasMetrics ? p.tags : p.tags.join(" • "),
    compact ? 30 : 36,
    true,
    3,
  );
  if (tags)
    tags.rows = tags.rows.map((line) => line.replace(/^•\s+|\s+•$/gu, ""));
  if (!title || !body || !name || !tags) return null;
  const middle = p.template === "chapter" || p.template === "vector";
  const x = middle ? 540 : 82,
    align = middle ? "middle" : "start";
  let y = bottom,
    svg = "";
  const blocks = [
    [tags, true, palettes[p.palette].accent, 34],
    [body, false, "#35405b", 32],
    [title, true, ink, 16],
    [name, true, palettes[p.palette].accent, 12],
  ] as const;
  const total = blocks.reduce(
    (sum, [block, bold, , space]) =>
      block.rows.length
        ? sum + space + block.rows.length * block.size * (bold ? 1.12 : 1.26)
        : sum,
    0,
  );
  const available = hasMetrics ? (story ? 590 : 361) : story ? 720 : 477;
  const scale = Math.min(1, available / Math.max(total, 1));
  for (const [block, bold, color, space] of blocks) {
    if (!block.rows.length) continue;
    if (svg) y -= space * scale;
    const size = Math.max(28, Math.floor(block.size * scale));
    for (const line of block.rows.slice().reverse()) {
      svg += text(x, y, line, size, bold, color, align);
      y -= size * (bold ? 1.12 : 1.26);
    }
  }
  return { svg, top: y };
}

export async function cardPng(p: Poster) {
  const story = p.format === "story";
  const height = story ? 1920 : 1350;
  const { x, y, size } = photoSlot(p.format);
  const pitch = story ? 1644 : 1205;

  const metricTop = pitch - (story ? 340 : 235);
  const metrics = metricGraphic(p, metricTop);
  const content = copy(
    p,
    metrics ? metricTop - (story ? 54 : 36) : pitch - (story ? 128 : 110),
    !!metrics,
  );
  if (!content) return null;
  const start = y + size + 18;
  const end = content.top - (story ? 35 : 18);
  if (end - start < 275) return null;
  const accent = palettes[p.palette].accent;
  const domain = siteDomain();
  const header =
    text(81, y + 74, "ALTER", 66) +
    text(301, y + 73, "by bostoncrew", 30, false, "#454e69") +
    text(84, y + 137, categories[p.template], 35, true, accent);
  const footer =
    text(82, pitch, "А каким может быть твоё будущее?", 44, true) +
    text(82, pitch + 58, "Один из моих сценариев", 29, false, "#4c546d") +
    text(
      998,
      pitch + 58,
      domain,
      Math.min(30, Math.floor(590 / domain.length)),
      true,
      accent,
      "end",
    );
  // The portrait slot is a transparent cutout. Its pixels exist only in the
  // browser. Even the artist's default export is independent of the file.
  const cx = x + size / 2,
    cy = y + size / 2,
    r = size / 2;
  const clip = p.photo
    ? `<clipPath id="window"><path clip-rule="evenodd" d="M0 0H1080V${height}H0Z M${cx - r} ${cy}a${r} ${r} 0 1 0 ${size} 0a${r} ${r} 0 1 0 -${size} 0Z"/></clipPath>`
    : "";
  const rim = p.photo
    ? `<circle cx="${cx}" cy="${cy}" r="${r + 4}" stroke="white" stroke-width="8" fill="none"/>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${height}" font-family="Manrope" fill="${ink}">
   <defs>${gradientDefs(p.palette)}${clip}</defs>
   <g ${p.photo ? 'clip-path="url(#window)"' : ""}>
     <rect width="1080" height="${height}" fill="url(#base)"/>
     <ellipse cx="820" cy="${start + 100}" rx="880" ry="820" fill="url(#mist)"/>
     <ellipse cx="0" cy="${end - 20}" rx="780" ry="760" fill="url(#mist2)"/>
     ${art(p, start, end)}${header}${rim}${content.svg}${metrics}${footer}
   </g>
 </svg>`;
  return (await renderAsync(svg, options)).asPng();
}

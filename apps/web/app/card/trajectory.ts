import type { Poster } from "./poster";

export const ink = "#151724";
export const palettes = [
  {
    accent: "#5038bd",
    line: "#6652e8",
    light: "#b5a7ff",
    sky: "#c5d8ff",
    edge: "#b6e9da",
  },
  {
    accent: "#254da5",
    line: "#4678dd",
    light: "#a2c6ff",
    sky: "#c5e8ff",
    edge: "#b5a7ff",
  },
  {
    accent: "#176263",
    line: "#198984",
    light: "#83d6ca",
    sky: "#b6e9da",
    edge: "#c5d8ff",
  },
];

export function gradientDefs(index: number) {
  const { accent, line, light, sky, edge } = palettes[index];
  const mist = (id: string, color: string) =>
    `<radialGradient id="${id}"><stop stop-color="${color}" stop-opacity=".85"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
  return `<linearGradient id="base" x2="0.15" y2="1"><stop stop-color="#f7f8fc"/><stop offset=".45" stop-color="${sky}"/><stop offset=".76" stop-color="#f7f8fc"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
  ${mist("mist", light)}${mist("mist2", sky)}${mist("halo", "#ffffff")}
  <radialGradient id="bead" cx=".35" cy=".2" r=".82">
    <stop stop-color="white"/><stop offset=".18" stop-color="${sky}"/><stop offset=".47" stop-color="${light}"/>
    <stop offset=".76" stop-color="${line}"/><stop offset=".88" stop-color="${accent}"/><stop offset="1" stop-color="${edge}"/>
  </radialGradient>
  <linearGradient id="flow" x1="0" x2="1" y1=".5" y2=".5">
   <stop stop-color="${accent}"/><stop offset=".24" stop-color="${line}"/><stop offset=".46" stop-color="#ffffff"/>
   <stop offset=".59" stop-color="${edge}"/><stop offset=".78" stop-color="${line}"/><stop offset="1" stop-color="${light}"/>
  </linearGradient>
  <linearGradient id="metal" x1=".12" x2=".82" y1="0" y2="1">
   <stop stop-color="#ffffff"/><stop offset=".22" stop-color="${sky}"/><stop offset=".4" stop-color="${line}"/>
   <stop offset=".54" stop-color="#ffffff"/><stop offset=".78" stop-color="${accent}"/><stop offset="1" stop-color="${edge}"/>
  </linearGradient>
  <linearGradient id="date" x1=".2" x2=".8" y1=".05" y2=".95">
   <stop stop-color="${ink}"/><stop offset="1" stop-color="${accent}"/>
  </linearGradient>`;
}

function node(x: number, y: number, r: number) {
  return `<circle cx="${x}" cy="${y}" r="${r * 3.1}" fill="url(#halo)"/>
 <circle cx="${x}" cy="${y}" r="${r}" fill="url(#bead)" stroke="white" stroke-width="2"/>`;
}
function label(
  x: number,
  y: number,
  value: string,
  size: number,
  anchor = "middle",
  color = ink,
) {
  return `<text x="${x}" y="${y}" font-family="Manrope" font-weight="800" text-anchor="${anchor}" fill="${color}" font-size="${size}" letter-spacing="${-size * 0.042}">${value}</text>`;
}

function series(count: number, fn: (t: number) => string) {
  return Array.from({ length: count }, (_, i) => fn(i / (count - 1))).join("");
}
function stroke(path: string, color: string, width: number, opacity = 1) {
  return `<path d="${path}" stroke="${color}" stroke-width="${width}" opacity="${opacity}" stroke-linecap="round" fill="none"/>`;
}

// Each design uses the same horizontal scale. Lines flex vertically with
// the amount of copy, while dates, labels and beads keep their aspect ratio.
export function art(p: Poster, start: number, end: number) {
  const h = end - start;
  const y = (t: number) => start + h * t;
  const { accent } = palettes[p.palette];
  const year = String(p.year);
  const middle = y(0.5);
  const dateSize = Math.min(368, h * 0.62);

  if (p.template === "chapter") {
    const wave = (t: number) =>
      `M-100 ${y(0.58 + t * 0.22)} C240 ${y(0.1 + t * 0.65)} 510 ${y(1.44 - t * 0.39)} 1180 ${y(0.16 - t * 0.14)}`;
    const band = series(58, (t) => stroke(wave(t), "url(#flow)", 2.6, 0.45));
    const horizon = series(39, (t) =>
      stroke(
        `M-80 ${y(0.33 + t * 0.18)} C320 ${y(0.68 + t * 0.43)} 696 ${y(-0.38 + t * 0.7)} 1140 ${y(0.46 - t * 0.22)}`,
        "white",
        1.5,
        0.57,
      ),
    );
    return `<ellipse cx="530" cy="${middle}" rx="640" ry="${h * 0.52}" fill="url(#halo)"/>
     ${horizon}${label(529, y(0.52) + dateSize * 0.34, year, dateSize, "middle", "url(#date)")}
     ${band}${stroke(wave(0), "white", 5, 0.92)}${node(850, y(0.629), 25)}`;
  }
  if (p.template === "letter") {
    const labels = ["Привычный ритм", "Маленькие шаги", "Пробный проект"];
    const split = 278;
    let track = stroke(`M-20 ${middle} H${split}`, accent, 10);
    for (const [i, name] of labels.entries()) {
      const target = y(0.5 + (i - 1) * 0.33);
      const path = (t: number) =>
        `M${split} ${middle} C${430 + t * 155} ${middle} ${445 - t * 102} ${target + t * 24} 612 ${target}`;
      track +=
        series(24, (t) => stroke(path(t), "url(#flow)", 4, 0.68)) +
        stroke(path(0.35), "white", 3) +
        node(610, target, 18) +
        label(649, target + 11, name, 38, "start");
    }
    return (
      series(28, (t) =>
        stroke(
          `M-50 ${y(0.5 + t * 0.12)} C420 ${y(0.34 - t * 0.32)} 811 ${y(0.9 + t * 0.48)} 1150 ${y(0.38 + t * 0.03)}`,
          "#fff",
          2,
          0.5,
        ),
      ) +
      label(84, y(0.36), "2026", 68, "start", accent) +
      label(
        76,
        y(0.5) + Math.min(201, h * 0.39),
        year,
        Math.min(156, h * 0.32),
        "start",
        "url(#date)",
      ) +
      track +
      node(split, middle, 42)
    );
  }
  if (p.template === "vector") {
    const radius = Math.min(276, h * 0.39);
    // Successive tilted planes make a single woven orbit, like a gyroscope.
    const ring = (t: number) =>
      `<ellipse rx="${radius * (1.1 + t * 0.35)}" ry="${radius * (0.37 + 0.39 * t)}" transform="rotate(${-56 + t * 112})" stroke="url(#metal)" stroke-width="3.1" fill="none" opacity=".8"/>`;
    return `${stroke(`M50 ${y(0.88)} L996 ${y(0.12)}`, "white", 3, 0.9)}
    <g transform="translate(540 ${middle})">
     <circle r="${radius * 1.52}" fill="url(#halo)"/>
     ${series(83, ring)}
     <circle r="${radius * 0.72}" fill="url(#bead)" stroke="white" stroke-width="4"/>
     ${label(0, radius * 0.14, year, radius * 0.48, "middle", ink)}
   </g>
   ${node(140, y(0.81), 24)}
   ${node(941, y(0.164), 32)}`;
  }
  const dates = [2026, 2027, 2030, 2035, 2045];
  if (p.year === 2029) dates[2] = 2029;
  const stops = [0.83, 0.64, 0.59, 0.3, 0.23];
  const positions = [126, 334, 532, 736, 928];
  const path = (t: number) =>
    `M-50 ${y(0.8 - t * 0.1)} C58 ${y(0.82 + t * 0.1)} 75 ${y(0.83)} 126 ${y(0.83)} S240 ${y(0.64 - t * 0.17)} 334 ${y(0.64)} S440 ${y(0.59 + t * 0.13)} 532 ${y(0.59)} S644 ${y(0.3 + t * 0.22)} 736 ${y(0.3)} S854 ${y(0.23 - t * 0.16)} 928 ${y(0.23)} S1040 ${y(0.24 + t * 0.3)} 1140 ${y(0.1)}`;
  return (
    series(44, (t) => stroke(path(t), "url(#flow)", 3, 0.68)) +
    stroke(path(0), accent, 6) +
    stroke(path(0.1), "white", 3) +
    dates
      .map((date, i) => {
        const selected = p.year === date,
          size = selected ? 78 : 43;
        const px = positions[i],
          py = y(stops[i]);
        return (
          node(px, py, selected ? 35 : 18) +
          label(
            px + (selected ? (i === 2 ? -24 : i === 3 ? 24 : 0) : 0),
            py + (i === 0 || i === 2 ? -49 : size + 46),
            String(date),
            size,
            "middle",
            selected ? accent : ink,
          )
        );
      })
      .join("")
  );
}

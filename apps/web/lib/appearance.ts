type Point = { x: number; y: number; z: number };
export type Frame = "oval" | "square";
export type AppearanceResult = {
  contour: string;
  eyebrows: string;
  hairstyle: string;
  frame: Frame;
  angled: boolean;
};

export const NO_FACE =
  "Лицо не видно. Выберите портрет крупным планом, где хорошо видны глаза и подбородок.";
export const GROUP = "В кадре несколько лиц. Выберите фото, где только вы.";
export const ANGLE =
  "Попробуйте снимок анфас, где видны обе скулы, лоб и подбородок.";

type Shape = { points: Point[]; width: number; height: number };

// Use the same units on all axes. MediaPipe z is scaled like x. The extra
// dimension limits foreshortening from slight turns. It is not a depth sensor.
function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function arch(start: Point, peak: Point, end: Point) {
  // Distance from the middle brow landmark to the chord, divided by its span.
  const a = distance(start, peak),
    b = distance(peak, end),
    c = distance(start, end);
  const x = (a * a + c * c - b * b) / (2 * c);
  return Math.sqrt(Math.max(a * a - x * x, 0)) / c;
}

export function describe({
  points: p,
  width,
  height,
}: Shape): AppearanceResult | string {
  const cheeks = distance(p[234], p[454]);
  const turn = Math.abs(p[454].z - p[234].z) / cheeks;
  if (cheeks < 105) return NO_FACE;
  if (
    !Number.isFinite(turn) ||
    turn > 0.62 ||
    [10, 152, 33, 263].some(
      (i) => p[i].x < 0 || p[i].x > width || p[i].y < 0 || p[i].y > height,
    )
  )
    return ANGLE;

  // Copy describes an approximate silhouette in this picture. The cutoffs
  // select styling ideas, not population norms or classifications of people.
  const ratio = distance(p[10], p[152]) / cheeks;
  const jaw = distance(p[172], p[397]) / cheeks;
  const curve =
    (arch(p[107], p[105], p[70]) + arch(p[336], p[334], p[300])) / 2;
  if (![ratio, jaw, curve].every(Number.isFinite)) return ANGLE;

  const outline =
    ratio < 1.12
      ? "Длина и ширина лица почти совпадают."
      : ratio > 1.32
        ? "Овал лица заметно вытянут."
        : "Овал лица слегка вытянут.";
  const chin =
    jaw < 0.8
      ? "От скул к подбородку лицо заметно сужается."
      : jaw > 0.89
        ? "Ширина лица у скул и по линии челюсти почти одинакова."
        : "От скул к подбородку контур плавно сужается.";

  return {
    contour: outline + " " + chin,
    eyebrows:
      curve > 0.13
        ? "У бровей заметный изгиб. Овальная оправа повторяет эту дугу."
        : "Линия бровей почти прямая. Примерьте оправу с ровным верхним краем.",
    hairstyle:
      ratio > 1.32
        ? "Попробуйте уложить пряди от лица на высоте скул. Так по бокам появится объём."
        : jaw > 0.89
          ? "Чтобы подчеркнуть линию челюсти, соберите волосы в низкий хвост и откройте уши."
          : jaw < 0.8
            ? "Попробуйте завить концы прядей у подбородка. Так у нижней части лица появится объём."
            : "Чтобы выделить скулы, сделайте боковой пробор и заправьте волосы за одно ухо.",
    frame: curve > 0.13 ? "oval" : "square",
    angled: turn > 0.29,
  };
}

function drawFrame(
  { points: p, width, height }: Shape,
  canvas: HTMLCanvasElement,
  shape: Frame,
) {
  // A transparent layer contains only the drawn frame. Never rasterise the
  // portrait into it. Centre lenses on eye corners, not on gaze direction.
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error();
  const x1 = (p[33].x + p[133].x) / 2,
    y1 = (p[33].y + p[133].y) / 2;
  const x2 = (p[263].x + p[362].x) / 2,
    y2 = (p[263].y + p[362].y) / 2;
  const scale = Math.hypot(x2 - x1, y2 - y1) / 100;
  const tilt = Math.atan2(y2 - y1, x2 - x1);
  ctx.translate((x1 + x2) / 2, (y1 + y2) / 2);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);
  const oval = shape === "oval";
  const border = oval ? "#17365b" : "#151724";
  const glass = ctx.createLinearGradient(0, -32, 0, 38);
  glass.addColorStop(0, oval ? "#358fa959" : "#7249c466");
  glass.addColorStop(0.65, "#ffffff08");
  glass.addColorStop(1, "#e0c3ff40");
  ctx.strokeStyle = border;
  ctx.lineWidth = oval ? 4 : 5;
  for (const [temple, sign] of [
    [127, -1],
    [356, 1],
  ]) {
    const dx = p[temple].x - (x1 + x2) / 2,
      dy = p[temple].y - (y1 + y2) / 2;
    const tx = (dx * Math.cos(tilt) + dy * Math.sin(tilt)) / scale;
    const ty = (dy * Math.cos(tilt) - dx * Math.sin(tilt)) / scale;
    if (sign * tx > 98) {
      ctx.beginPath();
      ctx.moveTo(sign * 96, -9);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
  }
  ctx.beginPath();
  ctx.moveTo(-9, -7);
  ctx.quadraticCurveTo(0, -14, 9, -7);
  ctx.stroke();
  for (const sign of [-1, 1]) {
    ctx.save();
    ctx.scale(sign, 1);
    ctx.translate(50, 1);
    ctx.fillStyle = glass;
    ctx.beginPath();
    if (oval) ctx.ellipse(0, 0, 42, 33, 0, 0, Math.PI * 2);
    else ctx.roundRect(-42, -30, 84, 59, 13);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = border;
    ctx.fillRect(40, -13, 8, 7);
    ctx.fillStyle = "#c5d8ff";
    ctx.fillRect(42, -11, 4, 2);
    ctx.restore();
  }
}

async function landmarks(bitmap: ImageBitmap, signal: AbortSignal) {
  const worker = new Worker("/appearance/worker.js");
  try {
    return await new Promise<Point[][]>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
      worker.onerror = () => reject(Error());
      worker.onmessage = ({ data }: MessageEvent<Point[][] | null>) => {
        if (data) resolve(data);
        else reject(Error());
      };
      worker.postMessage(bitmap, [bitmap]);
    });
  } finally {
    worker.terminate();
  }
}

export async function inspectPortrait(
  image: HTMLImageElement,
  oval: HTMLCanvasElement,
  square: HTMLCanvasElement,
  signal: AbortSignal,
): Promise<AppearanceResult | string> {
  if (
    typeof OffscreenCanvas === "undefined" ||
    typeof Worker === "undefined" ||
    typeof createImageBitmap === "undefined"
  )
    return "Для разбора нужен современный браузер. Откройте страницу в Chrome или Safari.";
  await image.decode();
  const size = Math.min(
    1,
    1152 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const width = Math.round(image.naturalWidth * size);
  const height = Math.round(image.naturalHeight * size);
  if (width < 105 || height < 105) return NO_FACE;
  const bitmap = await createImageBitmap(image, {
    resizeWidth: width,
    resizeHeight: height,
  });
  try {
    signal.throwIfAborted();
    const faces = await landmarks(bitmap, signal);
    if (!faces.length) return NO_FACE;
    if (faces.length > 1) return GROUP;
    const points = faces[0].map(({ x, y, z }) => ({
      x: x * width,
      y: y * height,
      z: z * width,
    }));
    const shape = { points, width, height };
    const result = describe(shape);
    if (typeof result === "string") return result;
    drawFrame(shape, oval, "oval");
    drawFrame(shape, square, "square");
    return result;
  } finally {
    bitmap.close();
  }
}

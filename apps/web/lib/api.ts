export type Profile = {
  name: string;
  age: number;
  past?: string;
  occupation: string;
  routine: string;
  priorities: string[];
  goal: string;
  dream: string;
  barrier: string;
  resource: string;
  minutes: number;
};
export type Draft = { profile: Profile; step: number };
export type Account = {
  purchases: { id: string; headline: string }[];
  analysis: string;
  channel: string;
  consent: boolean;
};
export type Source = {
  id: string;
  title: string;
  year: number;
  summary: string;
  limitation: string;
  doi: string;
  version: number;
};
export type CardTemplate = "chapter" | "letter" | "vector" | "timeline";
export type CardCopy = { title: string; line: string };
export type Portrait = {
  cards?: Record<CardTemplate, CardCopy>;
  title: string;
  line: string;
  tags: string[];
  insight: string;
  fallback: string;
};
export type Year = {
  title: string;
  january: string;
  spring: string;
  december: string;
};
export type Preview = {
  year?: Year;
  portrait?: Portrait;
  headline: string;
  observations: { title: string; text: string; facts: string[] }[];
  timeline: { months: number; text: string }[];
  step: string;
  sources: Source[];
  safety: boolean;
  fixture: boolean;
};
export type Offer = { amount: number; regular: number; endsAt?: string };
export type Report = {
  offer?: Offer;
  current: boolean;
  unlocked: boolean;
  demoCheckout: boolean;
  plategaCheckout?: boolean;
  plategaOrderId?: string;
  price: number;
  status: "ready" | "working" | "queued" | "failed";
  stage: string;
  result: Preview | null;
  profile: Profile;
};
export type Config = {
  externalVersion?: string;
  offer?: Offer;
  telegram: boolean;
  max: boolean;
  dev: boolean;
  email?: boolean;
  platega?: boolean;
  consent: string;
};
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  url: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  key?: string,
): Promise<T> {
  const res = await fetch("/api/v1" + url, {
    method,
    headers: {
      "X-Alter": "1",
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(14000),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new ApiError(
      res.status,
      error.message || "Сервис временно недоступен.",
    );
  }
  return res.json();
}
export const message = (e: unknown) =>
  e instanceof ApiError
    ? e.message
    : "Связь прервалась. Проверьте подключение и повторите попытку.";
export function saveFile(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

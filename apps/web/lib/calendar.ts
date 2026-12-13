// RFC 5545, sections 3.1, 3.3.11 and 3.6.1. Count octets, never split a UTF-8 character.
const encoder = new TextEncoder();
function fold(line: string) {
  let bytes = 0,
    result = "";
  for (const char of line) {
    const len = encoder.encode(char).length;
    if (bytes + len > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    bytes += len;
    result += char;
  }
  return result;
}
const escapeText = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[\\,;]/g, (c) => "\\" + c)
    .replace(/\r\n?|\n/g, "\\n");
export const milestones = [7, 30, 90] as const;
export function calendar(steps?: string[], now = new Date()) {
  const stamp =
    now.toISOString().replaceAll("-", "").replaceAll(":", "").slice(0, 15) +
    "Z";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//bostoncrew//ALTER//RU",
    "CALSCALE:GREGORIAN",
  ];
  for (const [index, delta] of milestones.entries()) {
    const date = new Date(now);
    date.setDate(now.getDate() + delta);
    const local = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((x) => String(x).padStart(2, "0"))
      .join("");
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + crypto.randomUUID() + "@bostoncrew.ru",
      "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + local,
      "TRANSP:TRANSPARENT",
      "CLASS:PRIVATE",
      "SUMMARY:ALTER · " +
        ["Первая неделя", "Первый месяц", "Итоги 90 дней"][index],
    );
    if (steps?.[index]) lines.push("DESCRIPTION:" + escapeText(steps[index]));
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// RFC 5545 calendar export. Times are floating (trip-local), since the app stores local times.
import type { Item } from "./trip-view.js";

export function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

const compact = (d: string) => d.replace(/-/g, "");
const compactTime = (t: string) => `${t.replace(":", "")}00`;

function addMinutes(date: string, time: string, minutes: number): { date: string; time: string } {
  const [h, m] = time.split(":").map(Number);
  const d = new Date(Date.parse(`${date}T00:00:00Z`) + (h * 60 + m + minutes) * 60_000);
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) };
}

export function toIcs(opts: { tripTitle: string; dayDates: Map<string, string>; items: Item[]; now: Date }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Travel Planner//EN", "CALSCALE:GREGORIAN"];
  const stamp = opts.now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  for (const item of opts.items) {
    const date = item.dayId ? opts.dayDates.get(item.dayId) : undefined;
    if (!date) continue; // unscheduled items are not calendar events
    const summary = escapeText(itemTitle(item));
    lines.push("BEGIN:VEVENT", `UID:${item.id}@travel-planner`, `DTSTAMP:${stamp}`, `SUMMARY:${summary}`);
    if (item.startTime) {
      const end = addMinutes(date, item.startTime, item.durationMinutes ?? 60);
      lines.push(`DTSTART:${compact(date)}T${compactTime(item.startTime)}`, `DTEND:${compact(end.date)}T${compactTime(end.time)}`);
    } else {
      const next = addMinutes(date, "00:00", 24 * 60);
      lines.push(`DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(next.date)}`);
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  // RFC 5545 requires lines longer than 75 octets to be folded.
  return lines.map(fold).join("\r\n") + "\r\n";
}

function fold(line: string): string {
  if (Buffer.byteLength(line, "utf8") <= 75) return line;
  const out: string[] = [];
  let chunk = "";
  for (const ch of line) {
    if (Buffer.byteLength(chunk + ch, "utf8") > (out.length === 0 ? 75 : 74)) {
      out.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  out.push(chunk);
  return out.join("\r\n ");
}

export function itemTitle(item: Item): string {
  const d = item.data as Record<string, unknown>;
  if (item.type === "place") return String(d.name ?? "Place");
  if (item.type === "flight") return `Flight ${String(d.carrier ?? "")}${String(d.flightNumber ?? "")}`.trim();
  if (item.type === "hotel") return `Hotel: ${String(d.name ?? "")}`;
  return String(d.text ?? "Note");
}

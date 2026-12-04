import { describe, expect, it } from "vitest";
import { escapeText, toIcs } from "../../src/domain/ics.js";

const base = {
  id: "11111111-1111-4111-8111-111111111111",
  tripId: "22222222-2222-4222-8222-222222222222",
  dayId: "33333333-3333-4333-8333-333333333333",
  type: "place" as const,
  position: "a0",
  startTime: "09:30",
  endTime: null,
  durationMinutes: 90,
  costAmount: null,
  costCurrency: null,
  data: { name: "Museum, Old Town; Main" },
  version: 0,
  deletedAt: null,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

describe("ICS export", () => {
  it("escapes RFC 5545 special characters", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });

  it("writes timed events with start and end from duration", () => {
    const ics = toIcs({ tripTitle: "T", dayDates: new Map([[base.dayId, "2026-05-02"]]), items: [base], now: new Date("2026-01-01T00:00:00Z") });
    expect(ics).toContain("DTSTART:20260502T093000");
    expect(ics).toContain("DTEND:20260502T110000");
    expect(ics).toContain("SUMMARY:Museum\\, Old Town\\; Main");
    expect(ics.startsWith("BEGIN:VCALENDAR")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("writes all-day events for untimed items and skips unscheduled ones", () => {
    const untimed = { ...base, startTime: null, durationMinutes: null };
    const unscheduled = { ...base, id: "44444444-4444-4444-8444-444444444444", dayId: null };
    const ics = toIcs({ tripTitle: "T", dayDates: new Map([[base.dayId, "2026-05-02"]]), items: [untimed, unscheduled], now: new Date() });
    expect(ics).toContain("DTSTART;VALUE=DATE:20260502");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it("folds lines longer than 75 octets", () => {
    const long = { ...base, data: { name: "x".repeat(200) } };
    const ics = toIcs({ tripTitle: "T", dayDates: new Map([[base.dayId, "2026-05-02"]]), items: [long], now: new Date() });
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
  });
});

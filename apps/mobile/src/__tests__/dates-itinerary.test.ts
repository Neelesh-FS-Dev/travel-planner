import { monthWeeks, tapDay } from "@/lib/dates";
import { validateTimes } from "@/lib/itinerary";

describe("calendar maths", () => {
  it("lays out a month Sunday-first with blanks at both ends", () => {
    // 1 May 2027 is a Saturday.
    const weeks = monthWeeks(2027, 4);
    expect(weeks[0].slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(weeks[0][6]).toEqual({ iso: "2027-05-01", day: 1 });
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("handles leap-year February", () => {
    expect(monthWeeks(2028, 1).flat().filter(Boolean)).toHaveLength(29);
  });

  it("first tap sets the start, second sets the end", () => {
    let r = tapDay({ start: null, end: null }, "2027-05-03");
    expect(r).toEqual({ start: "2027-05-03", end: null });
    r = tapDay(r, "2027-05-07");
    expect(r).toEqual({ start: "2027-05-03", end: "2027-05-07" });
  });

  it("a tap before the start moves the start; a tap after a full range starts again", () => {
    expect(tapDay({ start: "2027-05-03", end: null }, "2027-05-01")).toEqual({ start: "2027-05-01", end: null });
    expect(tapDay({ start: "2027-05-01", end: "2027-05-05" }, "2027-06-01")).toEqual({ start: "2027-06-01", end: null });
  });
});

describe("itinerary times", () => {
  it("accepts empty, valid and ordered times", () => {
    expect(validateTimes("", "")).toBeNull();
    expect(validateTimes("09:30", "11:00")).toBeNull();
    expect(validateTimes("09:30", "")).toBeNull();
  });

  it("rejects malformed times and an end before the start", () => {
    expect(validateTimes("9:30", "")).toMatch(/Start time/);
    expect(validateTimes("", "25:00")).toMatch(/End time/);
    expect(validateTimes("11:00", "09:00")).toMatch(/before the start/);
  });
});

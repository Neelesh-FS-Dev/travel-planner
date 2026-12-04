// Calendar maths in UTC, so a date string never shifts with the device time zone.
export const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export interface DayCell {
  iso: string;
  day: number;
}

/** Weeks of a month, Sunday first. Leading and trailing blanks are null. */
export function monthWeeks(year: number, month: number): (DayCell | null)[][] {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (DayCell | null)[] = [...Array(first).fill(null)];
  for (let d = 1; d <= days; d++) cells.push({ iso: iso(year, month, d), day: d });
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (DayCell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export interface Range {
  start: string | null;
  end: string | null;
}

/**
 * Tap rules: first tap sets the start; the next tap sets the end (or moves the start if it is earlier);
 * a tap after a complete range starts a new one.
 */
export function tapDay(range: Range, day: string): Range {
  if (!range.start || range.end) return { start: day, end: null };
  if (day < range.start) return { start: day, end: null };
  return { start: range.start, end: day };
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

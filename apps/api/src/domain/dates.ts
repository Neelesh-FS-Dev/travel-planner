import { daysBetween, MAX_TRIP_DAYS } from "@travel/contract";

export { daysBetween, MAX_TRIP_DAYS };

export interface DayDiff {
  keep: string[];
  add: string[];
  remove: string[];
}

/** Compares existing day dates with the new range. `remove` dates hold items that must move to the unscheduled list. */
export function diffDays(existing: string[], startDate: string, endDate: string): DayDiff {
  const target = daysBetween(startDate, endDate);
  const have = new Set(existing);
  const want = new Set(target);
  return {
    keep: target.filter((d) => have.has(d)),
    add: target.filter((d) => !have.has(d)),
    remove: existing.filter((d) => !want.has(d)),
  };
}

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

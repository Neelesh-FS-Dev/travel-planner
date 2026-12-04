import { generateKeyBetween } from "fractional-indexing";
import type { ItemView, PendingOp, TripView } from "./types";

/** Applies one pending op to a local item list (optimistic view). Pure. */
export function applyOp(items: ItemView[], op: PendingOp): ItemView[] {
  if (op.entity !== "item") return items;
  if (op.kind === "create") {
    if (items.some((i) => i.id === op.id)) return items;
    const p = op.payload ?? {};
    const created: ItemView = {
      id: op.id,
      tripId: op.tripId,
      type: (p.type as ItemView["type"]) ?? "note",
      dayId: (p.dayId as string | null) ?? null,
      position: (p.position as string) ?? "a0",
      startTime: (p.startTime as string | null) ?? null,
      endTime: (p.endTime as string | null) ?? null,
      durationMinutes: (p.durationMinutes as number | null) ?? null,
      cost: (p.cost as ItemView["cost"]) ?? null,
      data: (p.data as ItemView["data"]) ?? {},
      version: 0,
      deleted: false,
      updatedAt: new Date(op.createdAt).toISOString(),
    };
    return [...items, created];
  }
  return items.map((item) => {
    if (item.id !== op.id) return item;
    if (op.kind === "delete") return { ...item, deleted: true, version: op.baseVersion + 1 };
    if (op.kind === "move") {
      const p = op.payload ?? {};
      return { ...item, dayId: p.dayId === undefined ? item.dayId : (p.dayId as string | null), position: (p.position as string | undefined) ?? item.position, version: op.baseVersion + 1 };
    }
    const edits = pickEditable(op.payload ?? {});
    // Data edits merge into the existing payload, matching the server's partial-update rule.
    if (edits.data) edits.data = { ...item.data, ...(edits.data as object) } as ItemView["data"];
    return { ...item, ...edits, version: op.baseVersion + 1 };
  });
}

const EDITABLE = ["startTime", "endTime", "durationMinutes", "cost", "data"] as const;
function pickEditable(p: Record<string, unknown>): Partial<ItemView> {
  const out: Record<string, unknown> = {};
  for (const k of EDITABLE) if (k in p) out[k] = p[k];
  return out as Partial<ItemView>;
}

/** Server state plus everything still waiting in the outbox: what the user should see. */
export function composeTrip(server: TripView, pending: PendingOp[]): TripView {
  const ops = pending.filter((o) => o.tripId === server.id && o.entity === "item").sort((a, b) => a.createdAt - b.createdAt);
  return ops.reduce((trip, op) => ({ ...trip, items: applyOp(trip.items, op) }), server);
}

/** Visible items for a day (or the unscheduled list when dayId is null), in order. */
export function itemsForDay(items: ItemView[], dayId: string | null): ItemView[] {
  return items
    .filter((i) => !i.deleted && i.dayId === dayId)
    .sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
}

/** Position that places `item` at `index` in the target list, using neighbours only. */
export function positionAt(list: ItemView[], movingId: string, index: number): string {
  const others = list.filter((i) => i.id !== movingId);
  const before = index > 0 ? others[index - 1]?.position ?? null : null;
  const after = others[index]?.position ?? null;
  return generateKeyBetween(before, after);
}

/** Groups visible items by day (null = unscheduled). */
export function groupByDay(items: ItemView[]): Map<string | null, ItemView[]> {
  const map = new Map<string | null, ItemView[]>();
  for (const item of items) {
    if (item.deleted) continue;
    const key = item.dayId ?? null;
    map.set(key, [...(map.get(key) ?? []), item]);
  }
  for (const [k, v] of map) map.set(k, v.sort((a, b) => (a.position < b.position ? -1 : 1)));
  return map;
}

export function dayLabel(date: string, locale = "en-US"): string {
  const d = new Date(`${date}T00:00:00Z`);
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
}

export function daysUntil(date: string, today: Date = new Date()): number {
  const target = Date.parse(`${date}T00:00:00Z`);
  const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((target - now) / 86_400_000);
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Checks an optional start and end time (HH:MM, 24h). Returns an error message, or null when valid. */
export function validateTimes(start: string, end: string): string | null {
  if (start && !HHMM.test(start)) return "Start time must look like 09:30.";
  if (end && !HHMM.test(end)) return "End time must look like 17:00.";
  if (start && end && end < start) return "End time is before the start time.";
  return null;
}

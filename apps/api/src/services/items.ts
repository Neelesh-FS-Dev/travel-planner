import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { parseItemData, type ItemCreate, type ItemPatch } from "@travel/contract";
import type { Db } from "../db/client.js";
import { days, items } from "../db/schema.js";
import { appendPosition } from "../domain/ordering.js";
import { decideDelete, decideMove, decideUpdate } from "../domain/sync.js";
import { presentItem, type Item } from "../domain/trip-view.js";
import { badRequest } from "../errors.js";
import type { TripRow } from "./trips.js";

export type ItemResult =
  | { kind: "applied"; item: ReturnType<typeof presentItem>; created?: boolean }
  | { kind: "conflict"; item: ReturnType<typeof presentItem> }
  | { kind: "gone" }
  | { kind: "missing" }
  | { kind: "noop"; item: ReturnType<typeof presentItem> };

async function assertDayInTrip(db: Db, tripId: string, dayId: string | null | undefined) {
  if (dayId === null || dayId === undefined) return;
  const [d] = await db.select({ id: days.id }).from(days).where(and(eq(days.id, dayId), eq(days.tripId, tripId))).limit(1);
  if (!d) throw badRequest("dayId does not belong to this trip", [{ path: "dayId", code: "not_in_trip" }]);
}

async function lastPosition(db: Db, tripId: string, dayId: string | null): Promise<string | null> {
  const dayCond = dayId === null ? isNull(items.dayId) : eq(items.dayId, dayId);
  const [row] = await db
    .select({ position: items.position })
    .from(items)
    .where(and(eq(items.tripId, tripId), dayCond, isNull(items.deletedAt)))
    .orderBy(desc(items.position))
    .limit(1);
  return row?.position ?? null;
}

const costColumns = (cost: ItemCreate["cost"] | null | undefined) => ({
  costAmount: cost ? cost.amount : null,
  costCurrency: cost ? cost.currency : null,
});

export async function createItem(db: Db, trip: TripRow, input: ItemCreate): Promise<{ item: ReturnType<typeof presentItem>; created: boolean }> {
  const parsed = parseItemData(input.type, input.data);
  if (!parsed.success) {
    throw badRequest("item data does not match its type", parsed.error.issues.map((i) => ({ path: `data.${i.path.join(".")}`, code: i.message })));
  }
  await assertDayInTrip(db, trip.id, input.dayId);
  const position = input.position ?? appendPosition(await lastPosition(db, trip.id, input.dayId ?? null));
  const [inserted] = await db
    .insert(items)
    .values({
      id: input.id,
      tripId: trip.id,
      dayId: input.dayId ?? null,
      type: input.type,
      position,
      startTime: input.startTime ?? null,
      endTime: input.endTime ?? null,
      durationMinutes: input.durationMinutes ?? null,
      data: parsed.data,
      ...costColumns(input.cost),
    })
    .onConflictDoNothing()
    .returning();
  if (inserted) return { item: presentItem(inserted as unknown as Item), created: true };

  // Same id already exists: idempotent replay (same trip) or an id collision (different trip).
  const [existing] = await db.select().from(items).where(eq(items.id, input.id)).limit(1);
  if (!existing || existing.tripId !== trip.id) throw badRequest("item id is already in use", [{ path: "id", code: "taken" }]);
  return { item: presentItem(existing as unknown as Item), created: false };
}

interface Changes {
  dayId?: string | null;
  position?: string;
  startTime?: string | null;
  endTime?: string | null;
  durationMinutes?: number | null;
  cost?: ItemCreate["cost"];
  data?: Record<string, unknown>;
}

/** Applies changes inside a transaction; `checkVersion` enables the optimistic-concurrency rule. */
async function mutate(
  db: Db,
  trip: TripRow,
  itemId: string,
  changes: Changes,
  rule: "update" | "move" | "delete",
  baseVersion: number,
): Promise<ItemResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(items).where(and(eq(items.id, itemId), eq(items.tripId, trip.id))).for("update").limit(1);
    const state = row ? { version: row.version, deleted: row.deletedAt !== null } : null;

    if (rule === "delete") {
      const d = decideDelete(state);
      if (d === "missing") return { kind: "missing" };
      if (d === "noop") return { kind: "noop", item: presentItem(row as unknown as Item) };
      const [gone] = await tx.update(items).set({ deletedAt: new Date(), version: sql`${items.version} + 1`, updatedAt: new Date() }).where(eq(items.id, itemId)).returning();
      return { kind: "applied", item: presentItem(gone as unknown as Item) };
    }

    const decision = rule === "move" ? decideMove(state) : decideUpdate(state, baseVersion);
    if (decision === "missing") return { kind: "missing" };
    if (decision === "gone") return { kind: "gone" };
    if (decision === "conflict") return { kind: "conflict", item: presentItem(row as unknown as Item) };

    const current = row as typeof row & { data: Record<string, unknown> };
    const set: Partial<typeof items.$inferInsert> = { version: current.version + 1, updatedAt: new Date() };
    if (changes.dayId !== undefined) set.dayId = changes.dayId;
    if (changes.position !== undefined) set.position = changes.position;
    if (changes.startTime !== undefined) set.startTime = changes.startTime;
    if (changes.endTime !== undefined) set.endTime = changes.endTime;
    if (changes.durationMinutes !== undefined) set.durationMinutes = changes.durationMinutes;
    if (changes.cost !== undefined) Object.assign(set, costColumns(changes.cost));
    if (changes.data !== undefined) {
      const merged = parseItemData(current.type as ItemCreate["type"], { ...current.data, ...changes.data });
      if (!merged.success) {
        throw badRequest("item data does not match its type", merged.error.issues.map((i) => ({ path: `data.${i.path.join(".")}`, code: i.message })));
      }
      set.data = merged.data;
    }
    const [updated] = await tx.update(items).set(set).where(and(eq(items.id, itemId), eq(items.version, current.version))).returning();
    if (!updated) {
      // Lost a race inside the transaction window; report as conflict with the latest row.
      const [latest] = await tx.select().from(items).where(eq(items.id, itemId)).limit(1);
      return { kind: "conflict", item: presentItem(latest as unknown as Item) };
    }
    return { kind: "applied", item: presentItem(updated as unknown as Item) };
  });
}

export async function patchItem(db: Db, trip: TripRow, itemId: string, patch: ItemPatch): Promise<ItemResult> {
  if (patch.dayId !== undefined) await assertDayInTrip(db, trip.id, patch.dayId);
  const { baseVersion, cost, ...rest } = patch;
  return mutate(db, trip, itemId, { ...rest, cost }, "update", baseVersion);
}

export async function moveItem(db: Db, trip: TripRow, itemId: string, move: { dayId: string | null; position?: string }): Promise<ItemResult> {
  await assertDayInTrip(db, trip.id, move.dayId);
  let position = move.position;
  if (!position) {
    // Append to the target list when no explicit position is given.
    position = appendPosition(await lastPosition(db, trip.id, move.dayId));
  }
  return mutate(db, trip, itemId, { dayId: move.dayId, position }, "move", 0);
}

export async function deleteItem(db: Db, trip: TripRow, itemId: string): Promise<ItemResult> {
  return mutate(db, trip, itemId, {}, "delete", 0);
}


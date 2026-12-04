import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { days, items, trips } from "../db/schema.js";
import { AppError, badRequest, notFound } from "../errors.js";
import { diffDays, daysBetween } from "../domain/dates.js";
import { presentItem, type Item } from "../domain/trip-view.js";
import type { TripCreate, TripPatch } from "@travel/contract";
import type { PlaceDetail } from "../providers/types.js";

export type TripRow = typeof trips.$inferSelect;

/** Loads a trip the user owns. Missing, deleted and other users' trips all look the same: 404. */
export async function getOwnedTrip(db: Db, userId: string, tripId: string): Promise<TripRow> {
  const [row] = await db
    .select()
    .from(trips)
    .where(and(eq(trips.id, tripId), eq(trips.ownerId, userId), isNull(trips.deletedAt)))
    .limit(1);
  if (!row) throw notFound("trip");
  return row;
}

export function parseIfMatch(header: unknown): number {
  const raw = typeof header === "string" ? header.trim() : "";
  const m = /^(?:W\/)?"?v?(\d+)"?$/.exec(raw);
  if (!m) throw badRequest("If-Match header with the trip version is required", [{ path: "header.if-match", code: "required" }]);
  return Number(m[1]);
}

export const tripEtag = (version: number) => `"v${version}"`;

export async function createTrip(db: Db, userId: string, input: TripCreate, destination: PlaceDetail): Promise<TripRow> {
  const id = input.id ?? randomUUID();
  return db.transaction(async (tx) => {
    const [trip] = await tx
      .insert(trips)
      .values({
        id,
        ownerId: userId,
        title: input.title,
        destination: destination as unknown as Record<string, unknown>,
        startDate: input.startDate,
        endDate: input.endDate,
        travelersAdults: input.travelers.adults,
        travelersChildren: input.travelers.children,
        budgetAmount: input.budget?.amount ?? null,
        budgetCurrency: input.budget?.currency ?? null,
        preferences: input.preferences ?? {},
      })
      .returning();
    const dayRows = daysBetween(input.startDate, input.endDate).map((date) => ({ tripId: id, date }));
    await tx.insert(days).values(dayRows);
    return trip;
  });
}

export async function updateTrip(db: Db, trip: TripRow, patch: TripPatch, expectedVersion: number): Promise<TripRow> {
  return db.transaction(async (tx) => {
    const startDate = patch.startDate ?? trip.startDate;
    const endDate = patch.endDate ?? trip.endDate;
    // version is a SQL expression (atomic increment), so the set object is typed loosely here.
    const set = { version: sql`${trips.version} + 1`, updatedAt: new Date() } as unknown as Partial<typeof trips.$inferInsert>;
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.startDate !== undefined || patch.endDate !== undefined) {
      set.startDate = startDate;
      set.endDate = endDate;
    }
    if (patch.travelers) {
      set.travelersAdults = patch.travelers.adults;
      set.travelersChildren = patch.travelers.children;
    }
    if (patch.budget !== undefined) {
      set.budgetAmount = patch.budget?.amount ?? null;
      set.budgetCurrency = patch.budget?.currency ?? null;
    }
    if (patch.preferences !== undefined) set.preferences = patch.preferences;

    // Optimistic concurrency: the update only applies to the version the client read.
    const [updated] = await tx
      .update(trips)
      .set(set)
      .where(and(eq(trips.id, trip.id), eq(trips.version, expectedVersion), isNull(trips.deletedAt)))
      .returning();
    if (!updated) throw new AppError(412, "precondition_failed", "trip changed since you read it; refetch and retry");

    if (patch.startDate !== undefined || patch.endDate !== undefined) {
      const existing = await tx.select({ id: days.id, date: days.date }).from(days).where(eq(days.tripId, trip.id));
      const diff = diffDays(existing.map((d) => d.date), startDate, endDate);
      if (diff.remove.length) {
        const removedIds = existing.filter((d) => diff.remove.includes(d.date)).map((d) => d.id);
        // Items on removed days move to the unscheduled list; nothing is lost.
        await tx.update(items).set({ dayId: null, updatedAt: new Date() }).where(inArray(items.dayId, removedIds));
        await tx.delete(days).where(inArray(days.id, removedIds));
      }
      if (diff.add.length) await tx.insert(days).values(diff.add.map((date) => ({ tripId: trip.id, date })));
    }
    return updated;
  });
}

export async function softDeleteTrip(db: Db, trip: TripRow, expectedVersion: number): Promise<void> {
  const [row] = await db
    .update(trips)
    .set({ deletedAt: new Date(), version: sql`${trips.version} + 1`, updatedAt: new Date() })
    .where(and(eq(trips.id, trip.id), eq(trips.version, expectedVersion), isNull(trips.deletedAt)))
    .returning({ id: trips.id });
  if (!row) throw new AppError(412, "precondition_failed", "trip changed since you read it; refetch and retry");
}

export async function loadTripView(db: Db, trip: TripRow) {
  const dayRows = await db.select().from(days).where(eq(days.tripId, trip.id)).orderBy(asc(days.date));
  const itemRows = await db
    .select()
    .from(items)
    .where(and(eq(items.tripId, trip.id), isNull(items.deletedAt)))
    .orderBy(asc(items.position));
  return presentTrip(trip, dayRows, itemRows as unknown as Item[]);
}

export function presentTrip(
  trip: TripRow,
  dayRows: { id: string; date: string; note: string | null; version: number }[],
  itemRows: Item[],
) {
  return {
    id: trip.id,
    title: trip.title,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    travelers: { adults: trip.travelersAdults, children: trip.travelersChildren },
    budget: trip.budgetAmount !== null && trip.budgetCurrency ? { amount: trip.budgetAmount, currency: trip.budgetCurrency } : null,
    preferences: trip.preferences,
    coverImage: trip.coverImage ?? null,
    version: trip.version,
    days: dayRows.map((d) => ({ id: d.id, date: d.date, note: d.note, version: d.version })),
    items: itemRows.map(presentItem),
    updatedAt: trip.updatedAt.toISOString(),
  };
}

// Keyset pagination on (startDate, id). Cursor is opaque base64url JSON.
const encodeCursor = (d: string, id: string) => Buffer.from(JSON.stringify({ d, id })).toString("base64url");
function decodeCursor(c: string | undefined): { d: string; id: string } | null {
  if (!c) return null;
  try {
    const v = JSON.parse(Buffer.from(c, "base64url").toString("utf8")) as { d: string; id: string };
    if (typeof v.d !== "string" || typeof v.id !== "string") throw new Error();
    return v;
  } catch {
    throw badRequest("invalid cursor", [{ path: "cursor", code: "invalid" }]);
  }
}

export async function listTrips(db: Db, userId: string, opts: { status: "upcoming" | "past" | "all"; today: string; cursor?: string; limit: number }) {
  const cur = decodeCursor(opts.cursor);
  const conds: SQL[] = [eq(trips.ownerId, userId), isNull(trips.deletedAt)];
  const upcoming = opts.status === "upcoming";
  if (opts.status === "upcoming") conds.push(gte(trips.endDate, opts.today));
  if (opts.status === "past") conds.push(lt(trips.endDate, opts.today));
  if (cur) {
    conds.push(
      upcoming || opts.status === "all"
        ? or(gt(trips.startDate, cur.d), and(eq(trips.startDate, cur.d), gt(trips.id, cur.id)))!
        : or(lt(trips.startDate, cur.d), and(eq(trips.startDate, cur.d), lt(trips.id, cur.id)))!,
    );
  }
  const order = upcoming || opts.status === "all" ? [asc(trips.startDate), asc(trips.id)] : [desc(trips.startDate), desc(trips.id)];
  const rows = await db
    .select()
    .from(trips)
    .where(and(...conds))
    .orderBy(...order)
    .limit(opts.limit + 1);
  const page = rows.slice(0, opts.limit);
  const last = page[page.length - 1];
  return {
    data: page.map((t) => ({
      id: t.id,
      title: t.title,
      destination: t.destination,
      startDate: t.startDate,
      endDate: t.endDate,
      coverImage: t.coverImage ?? null,
      version: t.version,
    })),
    nextCursor: rows.length > opts.limit && last ? encodeCursor(last.startDate, last.id) : null,
  };
}

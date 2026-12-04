import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { packingItems } from "../db/schema.js";
import { appendPosition } from "../domain/ordering.js";
import { decideDelete, decideUpdate } from "../domain/sync.js";
import { badRequest } from "../errors.js";

export type PackingResult =
  | { kind: "applied"; item: ReturnType<typeof presentPacking> }
  | { kind: "noop"; item: ReturnType<typeof presentPacking> }
  | { kind: "conflict"; item: ReturnType<typeof presentPacking> }
  | { kind: "gone" }
  | { kind: "missing" };

export function presentPacking(r: typeof packingItems.$inferSelect) {
  return { id: r.id, label: r.label, checked: r.checked, position: r.position, version: r.version };
}

export async function listPacking(db: Db, tripId: string) {
  const rows = await db
    .select()
    .from(packingItems)
    .where(and(eq(packingItems.tripId, tripId), isNull(packingItems.deletedAt)))
    .orderBy(asc(packingItems.position));
  return rows.map(presentPacking);
}

async function create(db: Db, tripId: string, input: { id: string; label: string }): Promise<PackingResult> {
  const [last] = await db
    .select({ position: packingItems.position })
    .from(packingItems)
    .where(eq(packingItems.tripId, tripId))
    .orderBy(sql`${packingItems.position} desc`)
    .limit(1);
  const [inserted] = await db
    .insert(packingItems)
    .values({ id: input.id, tripId, label: input.label, position: appendPosition(last?.position ?? null) })
    .onConflictDoNothing()
    .returning();
  if (inserted) return { kind: "applied", item: presentPacking(inserted) };
  const [existing] = await db.select().from(packingItems).where(eq(packingItems.id, input.id)).limit(1);
  if (!existing || existing.tripId !== tripId) throw badRequest("packing item id is already in use");
  return { kind: "noop", item: presentPacking(existing) };
}

async function update(db: Db, tripId: string, id: string, baseVersion: number, payload: Record<string, unknown>): Promise<PackingResult> {
  const label = payload.label;
  const checked = payload.checked;
  if (label !== undefined && (typeof label !== "string" || label.length < 1 || label.length > 120)) throw badRequest("label must be 1-120 characters");
  if (checked !== undefined && typeof checked !== "boolean") throw badRequest("checked must be boolean");
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(packingItems).where(and(eq(packingItems.id, id), eq(packingItems.tripId, tripId))).for("update").limit(1);
    const state = row ? { version: row.version, deleted: row.deletedAt !== null } : null;
    const decision = decideUpdate(state, baseVersion);
    if (decision === "missing") return { kind: "missing" };
    if (decision === "gone") return { kind: "gone" };
    if (decision === "conflict") return { kind: "conflict", item: presentPacking(row!) };
    const set: Partial<typeof packingItems.$inferInsert> = { version: row!.version + 1, updatedAt: new Date() };
    if (label !== undefined) set.label = label as string;
    if (checked !== undefined) set.checked = checked as boolean;
    const [updated] = await tx.update(packingItems).set(set).where(eq(packingItems.id, id)).returning();
    return { kind: "applied", item: presentPacking(updated) };
  });
}

async function remove(db: Db, tripId: string, id: string): Promise<PackingResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(packingItems).where(and(eq(packingItems.id, id), eq(packingItems.tripId, tripId))).for("update").limit(1);
    const d = decideDelete(row ? { version: row.version, deleted: row.deletedAt !== null } : null);
    if (d === "missing") return { kind: "missing" };
    if (d === "noop") return { kind: "noop", item: presentPacking(row!) };
    const [updated] = await tx
      .update(packingItems)
      .set({ deletedAt: new Date(), version: row!.version + 1, updatedAt: new Date() })
      .where(eq(packingItems.id, id))
      .returning();
    return { kind: "applied", item: presentPacking(updated) };
  });
}

export const packingDecide = { create, update, delete: remove };

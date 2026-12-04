// Batch sync: applies client outbox ops in order. Each op is idempotent on its opId.
import { itemCreate, itemPatch, packingCreate, type SyncOp } from "@travel/contract";
import type { Db } from "../db/client.js";
import { AppError, badRequest } from "../errors.js";
import { withIdempotency } from "../http.js";
import { parse } from "../http.js";
import { createItem, deleteItem, moveItem, patchItem, type ItemResult } from "./items.js";
import { packingDecide, type PackingResult } from "./packing.js";
import type { TripRow } from "./trips.js";

export type OpResult =
  | { opId: string; status: "applied" | "noop"; item?: unknown; packing?: unknown }
  | { opId: string; status: "conflict"; item?: unknown; packing?: unknown }
  | { opId: string; status: "gone" }
  | { opId: string; status: "rejected"; problem: { status: number; code: string; detail: string; errors?: unknown } };

export async function applySyncOps(db: Db, userId: string, trip: TripRow, ops: SyncOp[]): Promise<{ results: OpResult[] }> {
  const results: OpResult[] = [];
  for (const op of ops) {
    const { body } = await withIdempotency(db, userId, op.opId, op, async () => ({ status: 200, body: await applyOne(db, trip, op) }));
    results.push(body as OpResult);
  }
  return { results };
}

async function applyOne(db: Db, trip: TripRow, op: SyncOp): Promise<OpResult> {
  try {
    if (op.entity === "item") return fromItem(op, await applyItemOp(db, trip, op));
    return fromPacking(op, await applyPackingOp(db, trip, op));
  } catch (err) {
    if (err instanceof AppError && err.status < 500) {
      return {
        opId: op.opId,
        status: "rejected",
        problem: { status: err.status, code: err.code, detail: err.message, errors: err.extra?.errors },
      };
    }
    throw err;
  }
}

async function applyItemOp(db: Db, trip: TripRow, op: SyncOp): Promise<ItemResult | { kind: "applied"; item: unknown; created: boolean }> {
  switch (op.kind) {
    case "create": {
      const input = parse(itemCreate, { ...op.payload, id: op.id });
      const { item, created } = await createItem(db, trip, input);
      return { kind: "applied", item, created };
    }
    case "update": {
      const patch = parse(itemPatch, { ...op.payload, baseVersion: op.baseVersion });
      return patchItem(db, trip, op.id, patch);
    }
    case "move": {
      const p = op.payload ?? {};
      if (p.dayId === undefined && p.position === undefined) throw badRequest("move needs dayId or position");
      return moveItem(db, trip, op.id, { dayId: (p.dayId as string | null) ?? null, position: p.position as string | undefined });
    }
    case "delete":
      return deleteItem(db, trip, op.id);
  }
}

function fromItem(op: SyncOp, r: ItemResult | { kind: "applied"; item: unknown; created: boolean }): OpResult {
  switch (r.kind) {
    case "applied":
      return { opId: op.opId, status: "applied", item: r.item };
    case "noop":
      return { opId: op.opId, status: "noop", item: r.item };
    case "conflict":
      return { opId: op.opId, status: "conflict", item: r.item };
    case "gone":
      return { opId: op.opId, status: "gone" };
    case "missing":
      throw new AppError(404, "not_found", "item not found");
  }
}

async function applyPackingOp(db: Db, trip: TripRow, op: SyncOp): Promise<PackingResult> {
  if (op.kind === "move") throw badRequest("packing items do not move");
  if (op.kind === "create") {
    const input = parse(packingCreate, { id: op.id, label: op.payload?.label });
    return packingDecide.create(db, trip.id, input);
  }
  if (op.kind === "update") {
    return packingDecide.update(db, trip.id, op.id, op.baseVersion, op.payload ?? {});
  }
  return packingDecide.delete(db, trip.id, op.id);
}

function fromPacking(op: SyncOp, r: PackingResult): OpResult {
  if (r.kind === "applied" || r.kind === "noop") return { opId: op.opId, status: r.kind === "noop" ? "noop" : "applied", packing: r.item };
  if (r.kind === "conflict") return { opId: op.opId, status: "conflict", packing: r.item };
  if (r.kind === "gone") return { opId: op.opId, status: "gone" };
  throw new AppError(404, "not_found", "packing item not found");
}

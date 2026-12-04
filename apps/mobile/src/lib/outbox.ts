// Replays queued changes in order. Every result from the server is handled explicitly:
//   applied / noop -> done, adopt the server copy
//   conflict       -> done, server version wins, user is told
//   gone           -> done, the item was deleted elsewhere
//   rejected       -> done, surfaced as an issue (validation or missing item)
// A network failure keeps the queue as it is and stops the flush.
import type { PendingOp, SyncIssue } from "./types";
import { ApiError } from "./problem";

export const SYNC_BATCH = 50;

export interface OutboxStore {
  all(): Promise<PendingOp[]>;
  put(op: PendingOp): Promise<void>;
  remove(opId: string): Promise<void>;
}

export interface SyncResult {
  opId: string;
  status: "applied" | "noop" | "conflict" | "gone" | "rejected";
  item?: unknown;
  packing?: unknown;
  problem?: { detail?: string };
}

export interface SyncTransport {
  sync(tripId: string, ops: PendingOp[]): Promise<{ results: SyncResult[] }>;
}

export interface FlushReport {
  applied: SyncResult[];
  issues: SyncIssue[];
  offline: boolean;
}

export async function flush(
  store: OutboxStore,
  transport: SyncTransport,
  opts: { tripId?: string; now?: () => number; newId?: () => string } = {},
): Promise<FlushReport> {
  const now = opts.now ?? Date.now;
  const newId = opts.newId ?? (() => `${now()}-${Math.random()}`);
  const report: FlushReport = { applied: [], issues: [], offline: false };

  const queue = (await store.all())
    .filter((op) => !opts.tripId || op.tripId === opts.tripId)
    .sort((a, b) => a.createdAt - b.createdAt);

  // Ops for one trip go together, in order, in batches of at most SYNC_BATCH.
  const byTrip = new Map<string, PendingOp[]>();
  for (const op of queue) byTrip.set(op.tripId, [...(byTrip.get(op.tripId) ?? []), op]);

  for (const [tripId, ops] of byTrip) {
    for (let i = 0; i < ops.length; i += SYNC_BATCH) {
      const batch = ops.slice(i, i + SYNC_BATCH);
      let response: { results: SyncResult[] };
      try {
        response = await transport.sync(tripId, batch);
      } catch (err) {
        const status = err instanceof ApiError ? err.status : 0;
        if (status === 0 || status >= 500 || status === 429) {
          // Keep the queue: retry later with the same opIds, so nothing is applied twice.
          for (const op of batch) await store.put({ ...op, attempts: op.attempts + 1 });
          report.offline = true;
          return report;
        }
        // A 4xx for the whole batch (for example, the trip was deleted): drop the ops, report them.
        for (const op of batch) {
          await store.remove(op.opId);
          report.issues.push({ id: newId(), tripId, kind: "rejected", message: (err as Error).message, at: now() });
        }
        continue;
      }

      for (const result of response.results) {
        await store.remove(result.opId);
        if (result.status === "applied" || result.status === "noop") {
          report.applied.push(result);
        } else if (result.status === "conflict") {
          report.issues.push({ id: newId(), tripId, kind: "conflict", message: "This item was changed on another device. We kept the newer version.", at: now() });
        } else if (result.status === "gone") {
          report.issues.push({ id: newId(), tripId, kind: "conflict", message: "An item you edited was deleted elsewhere.", at: now() });
        } else {
          report.issues.push({ id: newId(), tripId, kind: "rejected", message: result.problem?.detail ?? "A change could not be saved.", at: now() });
        }
      }
    }
  }
  return report;
}

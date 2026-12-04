import { flush, SYNC_BATCH, type SyncTransport } from "../lib/outbox";
import { KeyValueOutbox, MemoryKeyValue } from "../lib/store";
import { ApiError } from "../lib/problem";
import type { PendingOp } from "../lib/types";

const op = (n: number, over: Partial<PendingOp> = {}): PendingOp => ({
  opId: `op-${n}`,
  tripId: "t1",
  kind: "update",
  entity: "item",
  id: `i-${n}`,
  baseVersion: 0,
  createdAt: n,
  attempts: 0,
  ...over,
});

async function setup(ops: PendingOp[]) {
  const outbox = new KeyValueOutbox(new MemoryKeyValue());
  for (const o of ops) await outbox.put(o);
  return outbox;
}

describe("outbox flush", () => {
  it("removes applied ops and reports the server copies", async () => {
    const outbox = await setup([op(1), op(2)]);
    const transport: SyncTransport = {
      sync: async (_t, ops) => ({ results: ops.map((o) => ({ opId: o.opId, status: "applied", item: { id: o.id, version: 1 } })) }),
    };
    const report = await flush(outbox, transport);
    expect(report.applied).toHaveLength(2);
    expect(await outbox.all()).toEqual([]);
    expect(report.issues).toEqual([]);
  });

  it("turns conflicts into an issue and still clears the op", async () => {
    const outbox = await setup([op(1)]);
    const transport: SyncTransport = { sync: async () => ({ results: [{ opId: "op-1", status: "conflict", item: { version: 5 } }] }) };
    const report = await flush(outbox, transport);
    expect(report.issues[0]).toMatchObject({ kind: "conflict" });
    expect(await outbox.all()).toEqual([]);
  });

  it("surfaces rejected ops with the server's message", async () => {
    const outbox = await setup([op(1)]);
    const transport: SyncTransport = { sync: async () => ({ results: [{ opId: "op-1", status: "rejected", problem: { detail: "dayId does not belong to this trip" } }] }) };
    const report = await flush(outbox, transport);
    expect(report.issues[0]).toMatchObject({ kind: "rejected", message: "dayId does not belong to this trip" });
  });

  it("keeps the queue intact when offline and counts the attempt", async () => {
    const outbox = await setup([op(1), op(2)]);
    const transport: SyncTransport = { sync: async () => Promise.reject(new ApiError(0, "offline", "offline")) };
    const report = await flush(outbox, transport);
    expect(report.offline).toBe(true);
    const left = await outbox.all();
    expect(left.map((o) => o.opId)).toEqual(["op-1", "op-2"]);
    expect(left.every((o) => o.attempts === 1)).toBe(true);
  });

  it("keeps the queue on server errors and on rate limits (retry later)", async () => {
    for (const status of [500, 503, 429]) {
      const outbox = await setup([op(1)]);
      const report = await flush(outbox, { sync: async () => Promise.reject(new ApiError(status, "x", "x")) });
      expect(report.offline).toBe(true);
      expect(await outbox.all()).toHaveLength(1);
    }
  });

  it("drops a batch that the server refuses outright (for example, the trip was deleted)", async () => {
    const outbox = await setup([op(1)]);
    const report = await flush(outbox, { sync: async () => Promise.reject(new ApiError(404, "not_found", "trip not found")) });
    expect(report.offline).toBe(false);
    expect(await outbox.all()).toEqual([]);
    expect(report.issues[0].kind).toBe("rejected");
  });

  it("sends ops in order, grouped per trip, in batches of at most 50", async () => {
    const many = Array.from({ length: SYNC_BATCH + 5 }, (_, i) => op(i + 1));
    const other = op(1000, { tripId: "t2", opId: "other" });
    const outbox = await setup([...many, other]);
    const sizes: number[] = [];
    const transport: SyncTransport = {
      sync: async (trip, ops) => {
        sizes.push(ops.length);
        expect(ops.every((o) => o.tripId === trip)).toBe(true);
        return { results: ops.map((o) => ({ opId: o.opId, status: "applied" })) };
      },
    };
    await flush(outbox, transport);
    expect(sizes).toEqual([SYNC_BATCH, 5, 1]);
    expect(await outbox.all()).toEqual([]);
  });

  it("flushes only the requested trip when asked", async () => {
    const outbox = await setup([op(1), op(2, { tripId: "t2", opId: "x" })]);
    await flush(outbox, { sync: async (_t, ops) => ({ results: ops.map((o) => ({ opId: o.opId, status: "applied" })) }) }, { tripId: "t1" });
    expect((await outbox.all()).map((o) => o.tripId)).toEqual(["t2"]);
  });
});

import { applyOp, composeTrip, daysUntil, groupByDay, itemsForDay, positionAt } from "../lib/itinerary";
import type { ItemView, PendingOp, TripView } from "../lib/types";

const item = (over: Partial<ItemView> = {}): ItemView => ({
  id: "i1",
  tripId: "t1",
  type: "note",
  dayId: "d1",
  position: "a0",
  startTime: null,
  endTime: null,
  durationMinutes: null,
  cost: null,
  data: { text: "Lunch" },
  version: 2,
  deleted: false,
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});

const op = (over: Partial<PendingOp>): PendingOp => ({
  opId: "o",
  tripId: "t1",
  kind: "update",
  entity: "item",
  id: "i1",
  baseVersion: 2,
  createdAt: 1,
  attempts: 0,
  ...over,
});

describe("applyOp (optimistic local view)", () => {
  it("creates an item at version 0", () => {
    const out = applyOp([], op({ kind: "create", id: "n1", baseVersion: 0, payload: { type: "note", dayId: "d1", position: "a1", data: { text: "Hi" } } }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "n1", version: 0, dayId: "d1", position: "a1" });
  });

  it("does not duplicate an item that already exists", () => {
    const base = [item({ id: "n1" })];
    expect(applyOp(base, op({ kind: "create", id: "n1", payload: { type: "note" } }))).toHaveLength(1);
  });

  it("merges data edits instead of replacing the whole payload", () => {
    const out = applyOp([item({ data: { text: "old", extra: 1 } as ItemView["data"] })], op({ kind: "update", payload: { data: { text: "new" } } }));
    expect(out[0].data).toEqual({ text: "new", extra: 1 });
    expect(out[0].version).toBe(3);
  });

  it("moves between days and positions", () => {
    const out = applyOp([item()], op({ kind: "move", baseVersion: 2, payload: { dayId: "d2", position: "b5" } }));
    expect(out[0]).toMatchObject({ dayId: "d2", position: "b5", version: 3 });
  });

  it("marks deleted and hides from visible lists", () => {
    const out = applyOp([item()], op({ kind: "delete" }));
    expect(out[0].deleted).toBe(true);
    expect(itemsForDay(out, "d1")).toEqual([]);
  });

  it("ignores packing ops", () => {
    const list = [item()];
    expect(applyOp(list, op({ entity: "packing" as PendingOp["entity"] }))).toBe(list);
  });
});

describe("composeTrip", () => {
  const server: TripView = {
    id: "t1",
    title: "T",
    destination: {},
    startDate: "2026-05-01",
    endDate: "2026-05-02",
    travelers: { adults: 1, children: 0 },
    budget: null,
    preferences: {},
    coverImage: null,
    version: 4,
    days: [{ id: "d1", date: "2026-05-01", note: null, version: 0 }],
    items: [item()],
    updatedAt: "2026-01-01T00:00:00Z",
  };

  it("applies pending ops in creation order over the server view", () => {
    const pending = [
      op({ opId: "b", createdAt: 20, kind: "update", payload: { startTime: "10:00" }, baseVersion: 3 }),
      op({ opId: "a", createdAt: 10, kind: "update", payload: { startTime: "09:00" }, baseVersion: 2 }),
    ];
    const composed = composeTrip(server, pending);
    expect(composed.items[0].startTime).toBe("10:00");
    expect(composed.items[0].version).toBe(4);
  });

  it("ignores ops for other trips", () => {
    const composed = composeTrip(server, [op({ tripId: "other", kind: "delete" })]);
    expect(composed.items[0].deleted).toBe(false);
  });
});

describe("ordering and grouping", () => {
  it("places a moved item between its neighbours", () => {
    const list = [item({ id: "a", position: "a0" }), item({ id: "b", position: "a1" }), item({ id: "c", position: "a2" })];
    const pos = positionAt(list, "c", 1); // move c to index 1, between a and b
    expect(pos > "a0" && pos < "a1").toBe(true);
  });

  it("puts a moved item first and last", () => {
    const list = [item({ id: "a", position: "a1" }), item({ id: "b", position: "a2" })];
    expect(positionAt(list, "b", 0) < "a1").toBe(true);
    expect(positionAt(list, "a", 1) > "a2").toBe(true);
  });

  it("groups by day, keeping unscheduled items under null", () => {
    const grouped = groupByDay([item({ id: "x", dayId: null }), item({ id: "y", dayId: "d1", position: "a2" }), item({ id: "z", dayId: "d1", position: "a1" })]);
    expect(grouped.get(null)?.map((i) => i.id)).toEqual(["x"]);
    expect(grouped.get("d1")?.map((i) => i.id)).toEqual(["z", "y"]);
  });

  it("counts days until a trip", () => {
    expect(daysUntil("2026-05-10", new Date("2026-05-07T23:00:00Z"))).toBe(3);
  });
});

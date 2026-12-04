import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { useTestApp } from "./setup.js";
import { auth, idem, signInWithMagicLink } from "../helpers.js";

const getApp = useTestApp();

async function setup(email: string) {
  const t = getApp();
  const s = await signInWithMagicLink(t, email);
  const res = await t.app.inject({
    method: "POST",
    url: "/v1/trips",
    headers: { ...auth(s.accessToken), ...idem() },
    payload: { title: "Trip", destination: { provider: "google", providerPlaceId: "fake-city" }, startDate: "2026-06-01", endDate: "2026-06-02", travelers: { adults: 1, children: 0 } },
  });
  const trip = res.json();
  return { t, token: s.accessToken, trip, day1: trip.days[0].id as string, day2: trip.days[1].id as string };
}

const noteItem = (id: string, dayId: string | null, text = "Lunch") => ({ id, type: "note", dayId, data: { text } });

describe("itinerary items", () => {
  it("creates items with positions in order, per day", async () => {
    const { t, token, trip, day1 } = await setup("order@example.com");
    const a = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(randomUUID(), day1, "A") });
    const b = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(randomUUID(), day1, "B") });
    expect(a.json().position < b.json().position).toBe(true);
  });

  it("is idempotent on the client-supplied id: same id returns the existing item", async () => {
    const { t, token, trip, day1 } = await setup("dupe@example.com");
    const id = randomUUID();
    const first = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(id, day1) });
    const second = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(id, day1) });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json().id).toBe(id);
  });

  it("rejects item data that does not match the type, and days from another trip", async () => {
    const { t, token, trip, day1 } = await setup("types@example.com");
    const bad = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: { id: randomUUID(), type: "flight", data: { text: "x" } } });
    expect(bad.statusCode).toBe(422);
    const foreignDay = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(randomUUID(), randomUUID()) });
    expect(foreignDay.statusCode).toBe(422);
    expect(day1).toBeDefined();
  });

  it("answers 409 with the current item when edited against a stale version", async () => {
    const { t, token, trip, day1 } = await setup("conflict@example.com");
    const id = randomUUID();
    await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(id, day1) });
    const ok = await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}/items/${id}`, headers: auth(token), payload: { baseVersion: 0, startTime: "12:30" } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().version).toBe(1);

    const stale = await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}/items/${id}`, headers: auth(token), payload: { baseVersion: 0, startTime: "13:00" } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().current.startTime).toBe("12:30");
  });

  it("returns 410 for edits after delete and for a second delete; 404 for unknown ids", async () => {
    const { t, token, trip, day1 } = await setup("gone@example.com");
    const id = randomUUID();
    await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(id, day1) });
    expect((await t.app.inject({ method: "DELETE", url: `/v1/trips/${trip.id}/items/${id}?baseVersion=0`, headers: auth(token) })).statusCode).toBe(204);
    expect((await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}/items/${id}`, headers: auth(token), payload: { baseVersion: 1, startTime: "09:00" } })).statusCode).toBe(410);
    expect((await t.app.inject({ method: "DELETE", url: `/v1/trips/${trip.id}/items/${id}?baseVersion=1`, headers: auth(token) })).statusCode).toBe(410);
    expect((await t.app.inject({ method: "DELETE", url: `/v1/trips/${trip.id}/items/${randomUUID()}?baseVersion=0`, headers: auth(token) })).statusCode).toBe(404);
  });

  it("merges data patches and re-validates the merged payload", async () => {
    const { t, token, trip, day1 } = await setup("merge@example.com");
    const id = randomUUID();
    await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(id, day1, "old") });
    const ok = await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}/items/${id}`, headers: auth(token), payload: { baseVersion: 0, data: { text: "new" } } });
    expect(ok.json().data.text).toBe("new");
    const bad = await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}/items/${id}`, headers: auth(token), payload: { baseVersion: 1, data: { text: "" } } });
    expect(bad.statusCode).toBe(422);
  });
});

describe("batch sync", () => {
  it("applies a mixed batch in order, reports per-op results, and replays by opId", async () => {
    const { t, token, trip, day1, day2 } = await setup("sync@example.com");
    const itemId = randomUUID();
    const opCreate = randomUUID();
    const batch = {
      ops: [
        { opId: opCreate, kind: "create", entity: "item", id: itemId, baseVersion: 0, payload: { type: "note", dayId: day1, data: { text: "Offline" } } },
        { opId: randomUUID(), kind: "move", entity: "item", id: itemId, baseVersion: 1, payload: { dayId: day2, position: "a1" } },
        { opId: randomUUID(), kind: "update", entity: "item", id: itemId, baseVersion: 0, payload: { startTime: "10:00" } }, // stale → conflict
        { opId: randomUUID(), kind: "update", entity: "item", id: randomUUID(), baseVersion: 0, payload: { startTime: "10:00" } }, // unknown → missing → 404 rejected
      ],
    };
    const res = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/sync`, headers: auth(token), payload: batch });
    expect(res.statusCode).toBe(200);
    const [a, b, c, d] = res.json().results;
    expect(a.status).toBe("applied");
    expect(b.status).toBe("applied");
    expect(b.item.dayId).toBe(day2);
    expect(c.status).toBe("conflict");
    expect(c.item.version).toBe(1); // create=0, move=1; the stale update did not change it
    expect(d.status).toBe("rejected");
    expect(d.problem.status).toBe(404);

    // Replaying the first op returns the stored result, with no second insert.
    const replay = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/sync`, headers: auth(token), payload: { ops: [batch.ops[0]] } });
    expect(replay.json().results[0]).toEqual(a);
  });

  it("delete wins over a concurrent edit; a later edit is gone", async () => {
    const { t, token, trip, day1 } = await setup("delwins@example.com");
    const itemId = randomUUID();
    await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/sync`, headers: auth(token), payload: { ops: [{ opId: randomUUID(), kind: "create", entity: "item", id: itemId, baseVersion: 0, payload: { type: "note", dayId: day1, data: { text: "x" } } }] } });
    const res = await t.app.inject({
      method: "POST",
      url: `/v1/trips/${trip.id}/sync`,
      headers: auth(token),
      payload: { ops: [{ opId: randomUUID(), kind: "delete", entity: "item", id: itemId, baseVersion: 1 }, { opId: randomUUID(), kind: "update", entity: "item", id: itemId, baseVersion: 1, payload: { startTime: "08:00" } }] },
    });
    const [del, edit] = res.json().results;
    expect(del.status).toBe("applied");
    expect(edit.status).toBe("gone");
  });

  it("rejects malformed ops inside a batch without failing the others", async () => {
    const { t, token, trip } = await setup("badop@example.com");
    const res = await t.app.inject({
      method: "POST",
      url: `/v1/trips/${trip.id}/sync`,
      headers: auth(token),
      payload: { ops: [{ opId: randomUUID(), kind: "create", entity: "item", id: randomUUID(), baseVersion: 0, payload: { type: "note", data: { wrong: true } } }, { opId: randomUUID(), kind: "create", entity: "item", id: randomUUID(), baseVersion: 0, payload: { type: "note", data: { text: "ok" } } }] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual(["rejected", "applied"]);
  });

  it("pulls changes with tombstones and a cursor that advances", async () => {
    const { t, token, trip, day1 } = await setup("pull@example.com");
    const a = randomUUID();
    const b = randomUUID();
    await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(a, day1, "a") });
    await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/items`, headers: { ...auth(token), ...idem() }, payload: noteItem(b, day1, "b") });
    await t.app.inject({ method: "DELETE", url: `/v1/trips/${trip.id}/items/${b}?baseVersion=0`, headers: auth(token) });

    const first = await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}/changes?limit=1`, headers: auth(token) });
    expect(first.json().items).toHaveLength(1);
    expect(first.json().hasMore).toBe(true);
    const second = await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}/changes?since=${first.json().cursor}`, headers: auth(token) });
    expect(second.json().hasMore).toBe(false);
    const all = second.json().items as { id: string; deleted: boolean }[];
    expect(all.some((i) => i.id === b && i.deleted)).toBe(true);
    const third = await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}/changes?since=${second.json().cursor}`, headers: auth(token) });
    expect(third.json().items).toEqual([]);
  });
});

describe("packing checklist", () => {
  it("creates idempotently and syncs check and rename offline", async () => {
    const { t, token, trip } = await setup("pack@example.com");
    const id = randomUUID();
    const create = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/packing`, headers: { ...auth(token), ...idem() }, payload: { id, label: "Passport" } });
    expect(create.statusCode).toBe(201);
    const again = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/packing`, headers: { ...auth(token), ...idem() }, payload: { id, label: "Passport" } });
    expect(again.statusCode).toBe(200);

    const sync = await t.app.inject({
      method: "POST",
      url: `/v1/trips/${trip.id}/sync`,
      headers: auth(token),
      payload: { ops: [{ opId: randomUUID(), kind: "update", entity: "packing", id, baseVersion: 0, payload: { checked: true } }] },
    });
    expect(sync.json().results[0].status).toBe("applied");
    const list = await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}/packing`, headers: auth(token) });
    expect(list.json().data[0]).toMatchObject({ label: "Passport", checked: true, version: 1 });
  });
});

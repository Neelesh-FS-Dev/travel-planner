import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { useTestApp } from "./setup.js";
import { auth, idem, signInWithMagicLink } from "../helpers.js";

const getApp = useTestApp();

const tripBody = (over: Record<string, unknown> = {}) => ({
  title: "Paris spring",
  destination: { provider: "google", providerPlaceId: "fake-city" },
  startDate: "2026-05-01",
  endDate: "2026-05-03",
  travelers: { adults: 2, children: 0 },
  budget: { amount: 150000, currency: "EUR" },
  ...over,
});

async function makeTrip(t: ReturnType<typeof getApp>, token: string, over: Record<string, unknown> = {}) {
  const res = await t.app.inject({ method: "POST", url: "/v1/trips", headers: { ...auth(token), ...idem() }, payload: tripBody(over) });
  expect(res.statusCode).toBe(201);
  return res.json();
}

describe("trips", () => {
  it("creates a trip with one day per date and a destination snapshot", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "trips@example.com");
    const trip = await makeTrip(t, s.accessToken);
    expect(trip.days.map((d: { date: string }) => d.date)).toEqual(["2026-05-01", "2026-05-02", "2026-05-03"]);
    expect(trip.destination.name).toBe("City Museum"); // fake provider snapshot
    expect(trip.budget).toEqual({ amount: 150000, currency: "EUR" });
    expect(trip.version).toBe(0);
  });

  it("replays the same request for the same Idempotency-Key and rejects a different body", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "idem@example.com");
    const key = randomUUID();
    const first = await t.app.inject({ method: "POST", url: "/v1/trips", headers: { ...auth(s.accessToken), "idempotency-key": key }, payload: tripBody() });
    const replay = await t.app.inject({ method: "POST", url: "/v1/trips", headers: { ...auth(s.accessToken), "idempotency-key": key }, payload: tripBody() });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().id).toBe(first.json().id);

    const other = await t.app.inject({ method: "POST", url: "/v1/trips", headers: { ...auth(s.accessToken), "idempotency-key": key }, payload: tripBody({ title: "Different" }) });
    expect(other.statusCode).toBe(422);
    expect(other.json().type).toContain("idempotency_key_reused");
  });

  it("requires an Idempotency-Key on create", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "nokey@example.com");
    const res = await t.app.inject({ method: "POST", url: "/v1/trips", headers: auth(s.accessToken), payload: tripBody() });
    expect(res.statusCode).toBe(422);
    expect(res.headers["content-type"]).toContain("application/problem+json");
  });

  it("rejects invalid bodies with per-field errors", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "bad@example.com");
    const res = await t.app.inject({ method: "POST", url: "/v1/trips", headers: { ...auth(s.accessToken), ...idem() }, payload: tripBody({ endDate: "2026-04-01" }) });
    expect(res.statusCode).toBe(422);
    expect(res.json().errors.map((e: { path: string }) => e.path)).toContain("endDate");
  });

  it("returns an ETag and requires If-Match to patch", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "etag@example.com");
    const trip = await makeTrip(t, s.accessToken);
    const get = await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}`, headers: auth(s.accessToken) });
    expect(get.headers.etag).toBe('"v0"');

    const noIfMatch = await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}`, headers: auth(s.accessToken), payload: { title: "x" } });
    expect(noIfMatch.statusCode).toBe(422);

    const ok = await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}`, headers: { ...auth(s.accessToken), "if-match": '"v0"' }, payload: { title: "Renamed" } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().version).toBe(1);
  });

  it("answers 412 when the trip changed since the client read it", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "stale@example.com");
    const trip = await makeTrip(t, s.accessToken);
    await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}`, headers: { ...auth(s.accessToken), "if-match": '"v0"' }, payload: { title: "A" } });
    const stale = await t.app.inject({ method: "PATCH", url: `/v1/trips/${trip.id}`, headers: { ...auth(s.accessToken), "if-match": '"v0"' }, payload: { title: "B" } });
    expect(stale.statusCode).toBe(412);
  });

  it("moves items on removed days to the unscheduled list instead of deleting them", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "dates@example.com");
    const trip = await makeTrip(t, s.accessToken);
    const lastDay = trip.days[2];
    const itemId = randomUUID();
    const created = await t.app.inject({
      method: "POST",
      url: `/v1/trips/${trip.id}/items`,
      headers: { ...auth(s.accessToken), ...idem() },
      payload: { id: itemId, type: "note", dayId: lastDay.id, data: { text: "Dinner" } },
    });
    expect(created.statusCode).toBe(201);

    const shorter = await t.app.inject({
      method: "PATCH",
      url: `/v1/trips/${trip.id}`,
      headers: { ...auth(s.accessToken), "if-match": '"v0"' },
      payload: { endDate: "2026-05-02" },
    });
    expect(shorter.statusCode).toBe(200);
    expect(shorter.json().days).toHaveLength(2);
    const moved = shorter.json().items.find((i: { id: string }) => i.id === itemId);
    expect(moved.dayId).toBeNull();
  });

  it("soft-deletes with If-Match and hides the trip afterwards", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "del@example.com");
    const trip = await makeTrip(t, s.accessToken);
    const res = await t.app.inject({ method: "DELETE", url: `/v1/trips/${trip.id}`, headers: { ...auth(s.accessToken), "if-match": '"v0"' } });
    expect(res.statusCode).toBe(204);
    expect((await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}`, headers: auth(s.accessToken) })).statusCode).toBe(404);
  });

  it("does not reveal other users' trips (404, not 403)", async () => {
    const t = getApp();
    const owner = await signInWithMagicLink(t, "owner@example.com");
    const intruder = await signInWithMagicLink(t, "intruder@example.com");
    const trip = await makeTrip(t, owner.accessToken);
    const res = await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}`, headers: auth(intruder.accessToken) });
    expect(res.statusCode).toBe(404);
  });

  it("lists upcoming trips with keyset pagination", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "list@example.com");
    for (let i = 0; i < 3; i++) await makeTrip(t, s.accessToken, { title: `T${i}`, startDate: `2099-0${i + 1}-01`, endDate: `2099-0${i + 1}-02` });
    const page1 = await t.app.inject({ method: "GET", url: "/v1/trips?limit=2", headers: auth(s.accessToken) });
    expect(page1.json().data.map((x: { title: string }) => x.title)).toEqual(["T0", "T1"]);
    const page2 = await t.app.inject({ method: "GET", url: `/v1/trips?limit=2&cursor=${page1.json().nextCursor}`, headers: auth(s.accessToken) });
    expect(page2.json().data.map((x: { title: string }) => x.title)).toEqual(["T2"]);
    expect(page2.json().nextCursor).toBeNull();
  });

  it("rejects an invalid list cursor", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "cursor@example.com");
    expect((await t.app.inject({ method: "GET", url: "/v1/trips?cursor=%%%", headers: auth(s.accessToken) })).statusCode).toBe(422);
  });
});

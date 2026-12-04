import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { useTestApp } from "./setup.js";
import { auth, idem, signInWithMagicLink } from "../helpers.js";

const getApp = useTestApp();

async function makeTrip(t: ReturnType<typeof getApp>, token: string) {
  const res = await t.app.inject({
    method: "POST",
    url: "/v1/trips",
    headers: { ...auth(token), ...idem() },
    payload: { title: "Shared", destination: { provider: "google", providerPlaceId: "fake-city" }, startDate: "2026-07-01", endDate: "2026-07-02", travelers: { adults: 1, children: 0 }, budget: { amount: 500, currency: "USD" }, preferences: { pace: "relaxed" } },
  });
  return res.json();
}

describe("sharing", () => {
  it("serves a read-only view without owner-only fields, and 404s after revoke", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "share@example.com");
    const trip = await makeTrip(t, s.accessToken);
    const link = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/share-links`, headers: { ...auth(s.accessToken), ...idem() }, payload: { expiresInDays: 7 } });
    expect(link.statusCode).toBe(201);
    const { token, id } = link.json();

    const view = await t.app.inject({ method: "GET", url: `/v1/shared/${token}` });
    expect(view.statusCode).toBe(200);
    expect(view.json().title).toBe("Shared");
    expect(view.json()).not.toHaveProperty("budget");
    expect(view.json()).not.toHaveProperty("preferences");

    expect((await t.app.inject({ method: "DELETE", url: `/v1/trips/${trip.id}/share-links/${id}`, headers: auth(s.accessToken) })).statusCode).toBe(204);
    expect((await t.app.inject({ method: "GET", url: `/v1/shared/${token}` })).statusCode).toBe(404);
  });

  it("404s for unknown tokens and for links past their expiry", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "exp-share@example.com");
    const trip = await makeTrip(t, s.accessToken);
    const link = await t.app.inject({ method: "POST", url: `/v1/trips/${trip.id}/share-links`, headers: { ...auth(s.accessToken), ...idem() }, payload: { expiresInDays: 1 } });
    await t.db.execute((await import("drizzle-orm")).sql`update share_links set expires_at = now() - interval '1 hour'`);
    expect((await t.app.inject({ method: "GET", url: `/v1/shared/${link.json().token}` })).statusCode).toBe(404);
    expect((await t.app.inject({ method: "GET", url: `/v1/shared/${"x".repeat(43)}` })).statusCode).toBe(404);
  });
});

describe("places", () => {
  it("autocompletes through the cache: second identical query is served from cache", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "auto@example.com");
    const q = `/v1/places/autocomplete?q=paris&sessionToken=${randomUUID()}`;
    const first = await t.app.inject({ method: "GET", url: q, headers: auth(s.accessToken) });
    expect(first.statusCode).toBe(200);
    expect(first.json().data[0].providerPlaceId).toBe("fake-city");
    const second = await t.app.inject({ method: "GET", url: `/v1/places/autocomplete?q=PARIS&sessionToken=${randomUUID()}`, headers: auth(s.accessToken) });
    expect(second.json().fetchedAt).toBe(first.json().fetchedAt);
  });

  it("returns details and rejects a provider that is not enabled", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "det@example.com");
    const ok = await t.app.inject({ method: "GET", url: "/v1/places/google/fake-park", headers: auth(s.accessToken) });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().name).toBe("Riverside Park");
    expect((await t.app.inject({ method: "GET", url: "/v1/places/osm/N1", headers: auth(s.accessToken) })).statusCode).toBe(422);
    expect((await t.app.inject({ method: "GET", url: "/v1/places/google/nope", headers: auth(s.accessToken) })).statusCode).toBe(404);
  });

  it("filters search results by open-now and minimum rating", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "search@example.com");
    const res = await t.app.inject({ method: "GET", url: "/v1/places/search?lat=48.85&lng=2.35&openNow=true&minRating=4.5", headers: auth(s.accessToken) });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.map((p: { name: string }) => p.name)).toEqual(["City Museum", "Riverside Park"]); // both open and rated >= 4.5
  });
});

describe("weather, money, routes, offers", () => {
  it("labels days beyond the forecast horizon as climate", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "wx@example.com");
    const res = await t.app.inject({
      method: "POST",
      url: "/v1/trips",
      headers: { ...auth(s.accessToken), ...idem() },
      payload: { title: "Far", destination: { provider: "google", providerPlaceId: "fake-city" }, startDate: "2099-01-01", endDate: "2099-01-02", travelers: { adults: 1, children: 0 } },
    });
    const wx = await t.app.inject({ method: "GET", url: `/v1/trips/${res.json().id}/weather`, headers: auth(s.accessToken) });
    expect(wx.statusCode).toBe(200);
    expect(wx.json().data.map((d: { kind: string }) => d.kind)).toEqual(["climate", "climate"]);
    expect(wx.json().attribution).toBeTruthy();
  });

  it("returns indicative FX rates and typed route summaries", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "fx@example.com");
    const fx = await t.app.inject({ method: "GET", url: "/v1/money/rates?base=USD", headers: auth(s.accessToken) });
    expect(fx.json()).toMatchObject({ base: "USD", indicative: true });
    expect((await t.app.inject({ method: "GET", url: "/v1/money/rates?base=usd", headers: auth(s.accessToken) })).statusCode).toBe(422);

    const r = await t.app.inject({ method: "GET", url: "/v1/routes?from=48.85,2.35&to=48.87,2.32&mode=walk", headers: auth(s.accessToken) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ mode: "walk" });
    expect(r.json().durationSeconds).toBeGreaterThan(0);
    expect((await t.app.inject({ method: "GET", url: "/v1/routes?from=1,2&to=3,4&mode=bike", headers: auth(s.accessToken) })).statusCode).toBe(422);
  });

  it("answers 503 provider_not_configured for flight and hotel search until partners are approved", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "offers@example.com");
    const f = await t.app.inject({ method: "GET", url: "/v1/offers/flights?origin=LHR&destination=CDG&departDate=2099-01-01&adults=1", headers: auth(s.accessToken) });
    expect(f.statusCode).toBe(503);
    expect(f.json().type).toContain("provider_not_configured");
    const h = await t.app.inject({ method: "GET", url: "/v1/offers/hotels?lat=48.85&lng=2.35&checkIn=2099-01-01&checkOut=2099-01-03&adults=2", headers: auth(s.accessToken) });
    expect(h.statusCode).toBe(503);
  });
});

describe("exports", () => {
  it("exports ICS and PDF with the right content types", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "exp@example.com");
    const trip = await makeTrip(t, s.accessToken);
    await t.app.inject({
      method: "POST",
      url: `/v1/trips/${trip.id}/items`,
      headers: { ...auth(s.accessToken), ...idem() },
      payload: { id: randomUUID(), type: "note", dayId: trip.days[0].id, startTime: "19:00", data: { text: "Dinner, late" } },
    });
    const ics = await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}/export?format=ics`, headers: auth(s.accessToken) });
    expect(ics.headers["content-type"]).toContain("text/calendar");
    expect(ics.body).toContain("DTSTART:20260701T190000".replace("2026", "2026"));
    const pdf = await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}/export?format=pdf`, headers: auth(s.accessToken), payloadAsStream: false });
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
    expect((await t.app.inject({ method: "GET", url: `/v1/trips/${trip.id}/export?format=csv`, headers: auth(s.accessToken) })).statusCode).toBe(422);
  });
});

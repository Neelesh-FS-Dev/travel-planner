import { describe, expect, it } from "vitest";
import { ProviderClient } from "../../src/providers/http.js";
import { GooglePlaces } from "../../src/providers/places-google.js";
import { OsmPlaces } from "../../src/providers/places-osm.js";
import { OpenMeteo } from "../../src/providers/weather-open-meteo.js";
import { Frankfurter } from "../../src/providers/fx.js";
import { GoogleRoutes, parseDuration } from "../../src/providers/routes-google.js";

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function mockFetch(handler: Handler) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return handler(String(url), init ?? {});
  }) as typeof fetch;
  return { fetchFn, calls };
}

const client = (fetchFn: typeof fetch) => new ProviderClient({ name: "t", fetch: fetchFn, timeoutMs: 1000, sleep: async () => {}, random: () => 0 });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Google Places adapter", () => {
  it("maps autocomplete predictions and sends the key in a header with a field mask", async () => {
    const { fetchFn, calls } = mockFetch(() =>
      json({ suggestions: [{ placePrediction: { placeId: "abc", structuredFormat: { mainText: { text: "Lisbon" }, secondaryText: { text: "Portugal" } } } }, { queryPrediction: {} }] }),
    );
    const places = new GooglePlaces(client(fetchFn), "KEY-123");
    const out = await places.autocomplete("lis", "11111111-1111-4111-8111-111111111111", {});
    expect(out).toEqual([{ provider: "google", providerPlaceId: "abc", primaryText: "Lisbon", secondaryText: "Portugal" }]);
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["X-Goog-Api-Key"]).toBe("KEY-123");
    expect(headers["X-Goog-FieldMask"]).toContain("placeId");
    expect(calls[0].url).toBe("https://places.googleapis.com/v1/places:autocomplete");
  });

  it("maps details, including price level and opening hours", async () => {
    const { fetchFn } = mockFetch(() =>
      json({
        id: "p1",
        displayName: { text: "Cafe" },
        formattedAddress: "1 Main St",
        location: { latitude: 1, longitude: 2 },
        types: ["cafe"],
        rating: 4.2,
        userRatingCount: 88,
        priceLevel: "PRICE_LEVEL_MODERATE",
        currentOpeningHours: { openNow: true, weekdayDescriptions: ["Mon: 8–5"] },
        nationalPhoneNumber: "+1 555",
        websiteUri: "https://cafe.example",
      }),
    );
    const d = await new GooglePlaces(client(fetchFn), "k").details("p1", {});
    expect(d).toMatchObject({ name: "Cafe", address: "1 Main St", priceLevel: 2, openNow: true, openingHours: ["Mon: 8–5"], phone: "+1 555" });
  });

  it("returns 404 for unknown places and 503 when upstream fails", async () => {
    const notFound = mockFetch(() => new Response("", { status: 404 }));
    await expect(new GooglePlaces(client(notFound.fetchFn), "k").details("x", {})).rejects.toMatchObject({ status: 404 });
    const broken = mockFetch(() => new Response("", { status: 500 }));
    await expect(new GooglePlaces(client(broken.fetchFn), "k").details("x", {})).rejects.toMatchObject({ status: 503 });
    // Details is a GET, so the client retried: 1 attempt + 2 retries.
    expect(broken.calls).toHaveLength(3);
  });
});

describe("OpenStreetMap adapter", () => {
  it("maps Nominatim rows to suggestions with a stable OSM id", async () => {
    const { fetchFn, calls } = mockFetch(() => json([{ osm_type: "relation", osm_id: 7444, lat: "48.85", lon: "2.35", name: "Paris", display_name: "Paris, Île-de-France, France" }]));
    const out = await new OsmPlaces(client(fetchFn)).autocomplete("paris", "s", { lang: "fr" });
    expect(out[0]).toMatchObject({ providerPlaceId: "R7444", primaryText: "Paris", secondaryText: "Île-de-France, France" });
    expect(calls[0].url).toContain("accept-language=fr");
    expect((calls[0].init.headers as Record<string, string>)["user-agent"]).toContain("travel-planner");
  });
});

describe("Open-Meteo adapter", () => {
  // Responses echo the requested start_date so the mapping can be checked per day.
  const echo = (values: Partial<Record<string, number>> = {}) => (url: string) => {
    const start = new URL(url).searchParams.get("start_date")!;
    const daily: Record<string, unknown> = {
      time: [start],
      temperature_2m_max: [values.max ?? 25],
      temperature_2m_min: [values.min ?? 15],
      weather_code: [2],
    };
    if (!url.includes("archive-api")) daily.precipitation_probability_max = [20];
    return json({ daily });
  };

  it("uses the forecast within 15 days and archive climate beyond, labelled by kind", async () => {
    const { fetchFn, calls } = mockFetch((url) => echo({ max: url.includes("archive-api") ? 30 : 25 })(url));
    const wx = new OpenMeteo(client(fetchFn));
    const out = await wx.daily({ lat: 1, lng: 2 }, ["2026-05-02", "2026-07-10"], "2026-05-01");
    expect(out.days.map((d) => [d.date, d.kind])).toEqual([
      ["2026-05-02", "forecast"],
      ["2026-07-10", "climate"],
    ]);
    expect(out.days[1].tempMaxC).toBe(30);
    expect(out.days[0].precipProbabilityPct).toBe(20);
    expect(out.days[1].precipProbabilityPct).toBeNull();
    expect(out.attribution).toContain("CC BY 4.0");
    expect(calls.some((c) => c.url.includes("archive-api") && c.url.includes("start_date=2025-07-10"))).toBe(true);
  });

  it("uses the customer endpoint and key when a paid key is configured", async () => {
    const { fetchFn, calls } = mockFetch(echo());
    await new OpenMeteo(client(fetchFn), "PAID").daily({ lat: 0, lng: 0 }, ["2026-05-02"], "2026-05-01");
    expect(calls[0].url).toContain("customer-api.open-meteo.com");
    expect(calls[0].url).toContain("apikey=PAID");
  });
});

describe("Frankfurter adapter", () => {
  it("maps ECB reference rates for a base currency", async () => {
    const { fetchFn } = mockFetch(() => json({ amount: 1, base: "EUR", date: "2026-06-29", rates: { USD: 1.1, GBP: 0.85 } }));
    expect(await new Frankfurter(client(fetchFn)).rates("EUR")).toEqual({ rates: { USD: 1.1, GBP: 0.85 }, asOf: "2026-06-29" });
  });
});

describe("Google Routes adapter", () => {
  it("parses durations, flattens steps and sends departureTime only for transit", async () => {
    const { fetchFn, calls } = mockFetch(() =>
      json({
        routes: [
          {
            duration: "1234s",
            distanceMeters: 5600,
            polyline: { encodedPolyline: "abc" },
            legs: [{ steps: [{ navigationInstruction: { instructions: "Board Line 4" }, staticDuration: "600s", travelMode: "TRANSIT", transitDetails: { transitLine: { nameShort: "4" } } }] }],
          },
        ],
      }),
    );
    const r = new GoogleRoutes(client(fetchFn), "K");
    const out = await r.route({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, "transit", "2026-06-01T09:00:00Z");
    expect(out).toMatchObject({ mode: "transit", durationSeconds: 1234, distanceMeters: 5600, polyline: "abc" });
    expect(out.steps[0]).toMatchObject({ mode: "transit", line: "4", durationSeconds: 600 });
    expect(JSON.parse(String(calls[0].init.body)).departureTime).toBe("2026-06-01T09:00:00Z");

    await r.route({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, "walk", "2026-06-01T09:00:00Z");
    expect(JSON.parse(String(calls[1].init.body)).departureTime).toBeUndefined();
  });

  it("parses duration strings defensively", () => {
    expect(parseDuration("90s")).toBe(90);
    expect(parseDuration(undefined)).toBe(0);
    expect(parseDuration("abc")).toBe(0);
  });
});

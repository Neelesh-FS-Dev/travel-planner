import { describe, expect, it } from "vitest";
import { ProviderClient } from "../../src/providers/http.js";
import { GooglePlaces } from "../../src/providers/places-google.js";
import { OsmPlaces, buildOverpassQuery, safeName } from "../../src/providers/places-osm.js";

const client = (fetchFn: typeof fetch) => new ProviderClient({ name: "t", fetch: fetchFn, timeoutMs: 1000, sleep: async () => {}, random: () => 0 });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const bytes = (data: string, type = "image/jpeg") => new Response(new TextEncoder().encode(data), { status: 200, headers: { "content-type": type } });
const center = { lat: 48.85, lng: 2.35 };

describe("Google photos", () => {
  const photo = { name: "places/abc123/photos/XYZ_9", widthPx: 4000, heightPx: 3000, authorAttributions: [{ displayName: "Jane" }] };

  it("maps a photo to a relative proxy path with its size and attribution (no key in the URL)", async () => {
    const fetchFn = (async () => json({ id: "abc123", location: { latitude: 1, longitude: 2 }, displayName: { text: "Cafe" }, photos: [photo] })) as typeof fetch;
    const places = new GooglePlaces(client(fetchFn), "SECRET-KEY");
    const d = await places.details("abc123", {});
    expect(d.photos).toEqual([
      { url: "/v1/places/photo?provider=google&ref=places%2Fabc123%2Fphotos%2FXYZ_9", width: 4000, height: 3000, attribution: "Jane" },
    ]);
    expect(JSON.stringify(d)).not.toContain("SECRET-KEY");
  });

  it("fetches the media URL then the image, keeping the key on the first call only", async () => {
    const seen: { url: string; key?: string }[] = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
      seen.push({ url, key: (init?.headers as Record<string, string> | undefined)?.["X-Goog-Api-Key"] });
      if (url.includes("/media?")) return json({ photoUri: "https://lh3.example.test/img" });
      return bytes("JPEGDATA");
    }) as typeof fetch;
    const places = new GooglePlaces(client(fetchFn), "SECRET-KEY");
    const out = await places.photo!("places/abc123/photos/XYZ_9");
    expect(out.contentType).toBe("image/jpeg");
    expect(new TextDecoder().decode(out.body)).toBe("JPEGDATA");
    expect(seen[0].url).toContain("https://places.googleapis.com/v1/places/abc123/photos/XYZ_9/media?");
    expect(seen[0].key).toBe("SECRET-KEY");
    expect(seen[1].key).toBeUndefined();
  });

  it("rejects references that are not Google photo resources (no open proxy)", async () => {
    const fetchFn = (async () => {
      throw new Error("must not be called");
    }) as typeof fetch;
    const places = new GooglePlaces(client(fetchFn), "K");
    await expect(places.photo!("https://evil.example/x")).rejects.toMatchObject({ status: 404 });
    await expect(places.photo!("places/../../admin")).rejects.toMatchObject({ status: 404 });
  });
});

describe("OSM place search (Overpass)", () => {
  it("strips characters that could alter the query", () => {
    expect(safeName(`cafe"];out;(`)).toBe("cafeout");
    expect(safeName("Café l'Arbre - Ñ")).toBe("Café l'Arbre - Ñ");
  });

  it("builds one around-query per category with a name filter when searching by text", () => {
    const q = buildOverpassQuery({ center, radiusM: 1500, category: "museums", q: "louvre", limit: 10 });
    expect(q).toContain('nwr(around:1500,48.85,2.35)["tourism"="museum"]["name"~"louvre",i];');
    expect(q.endsWith("out center 10;")).toBe(true);
  });

  it("uses default categories when none is given", () => {
    const q = buildOverpassQuery({ center, radiusM: 1000, limit: 5 });
    expect(q).toContain('"amenity"~"^(restaurant');
    expect(q).toContain('"tourism"="museum"');
    expect(q).not.toContain('"railway"');
  });

  it("parses nodes and ways (centre) into places, skipping unnamed features", async () => {
    let body = "";
    const fetchFn = (async (_u: string, init?: RequestInit) => {
      body = String(init?.body);
      return json({
        elements: [
          { type: "node", id: 1, lat: 48.86, lon: 2.33, tags: { name: "Louvre", tourism: "museum" } },
          { type: "way", id: 2, center: { lat: 48.84, lon: 2.32 }, tags: { name: "Park", leisure: "park" } },
          { type: "node", id: 3, lat: 48.8, lon: 2.3, tags: { amenity: "bench" } },
        ],
      });
    }) as typeof fetch;
    const places = new OsmPlaces(client(fetchFn));
    const out = await places.search({ center, radiusM: 1000, category: "museums", limit: 10 } as never);
    expect(new URLSearchParams(body).get("data")).toContain("out center 10;");
    expect(out.items.map((i) => [i.providerPlaceId, i.name, i.location])).toEqual([
      ["N1", "Louvre", { lat: 48.86, lng: 2.33 }],
      ["W2", "Park", { lat: 48.84, lng: 2.32 }],
    ]);
    expect(out.nextCursor).toBeNull();
  });

  it("returns nothing for minRating, since OSM has no ratings in this data", async () => {
    const fetchFn = (async () => json({ elements: [{ type: "node", id: 1, lat: 1, lon: 2, tags: { name: "X", tourism: "museum" } }] })) as typeof fetch;
    const out = await new OsmPlaces(client(fetchFn)).search({ center, radiusM: 1000, limit: 5, minRating: 4 } as never);
    expect(out.items).toEqual([]);
  });
});

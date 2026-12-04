// OpenStreetMap Nominatim adapter (development and degraded fallback; see docs/providers.md).
import type { ProviderClient } from "./http.js";
import type { LatLng, PlaceDetail, PlaceSearchParams, PlaceSummary, PlacesProvider, PlaceSuggestion, Page } from "./types.js";

const OVERPASS = "https://overpass-api.de/api/interpreter";
// Tag filters per category. Matches are restricted to named features.
const FILTERS: Record<string, string[]> = {
  food: ['["amenity"~"^(restaurant|cafe|bar|fast_food|pub)$"]'],
  sights: ['["tourism"~"^(attraction|viewpoint|monument|artwork)$"]', '["historic"]'],
  museums: ['["tourism"="museum"]'],
  outdoors: ['["leisure"~"^(park|garden|nature_reserve)$"]'],
  shopping: ['["shop"]'],
  nightlife: ['["amenity"~"^(bar|pub|nightclub)$"]'],
  transit: ['["railway"="station"]', '["public_transport"="station"]'],
};
const DEFAULT_CATEGORIES = ["food", "sights", "museums", "outdoors"];

// Keeps letters, digits, spaces, apostrophes and hyphens only, so user text cannot change the Overpass query.
export function safeName(q: string): string {
  return q.replace(/[^\p{L}\p{N} '-]/gu, "").trim().slice(0, 60);
}

export function buildOverpassQuery(p: { center: LatLng; radiusM: number; category?: string; q?: string; limit: number }): string {
  const around = `(around:${p.radiusM},${p.center.lat},${p.center.lng})`;
  const name = safeName(p.q ?? "");
  const nameFilter = name ? `["name"~"${name}",i]` : `["name"]`;
  const cats = p.category ? [p.category] : DEFAULT_CATEGORIES;
  const selectors = cats.flatMap((c) => FILTERS[c] ?? []).map((f) => `nwr${around}${f}${nameFilter};`);
  return `[out:json][timeout:15];(${selectors.join("")});out center ${p.limit};`;
}

import { notFound, providerUnavailable } from "../errors.js";

const BASE = "https://nominatim.openstreetmap.org";
const UA = "travel-planner-api/0.1 (+https://example.invalid/contact)";

interface NominatimRow {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  category?: string;
  type?: string;
}

const toId = (r: NominatimRow) => `${r.osm_type[0].toUpperCase()}${r.osm_id}`;

export class OsmPlaces implements PlacesProvider {
  readonly id = "osm" as const;
  constructor(private readonly client: ProviderClient) {}

  private async getJson<T>(path: string): Promise<T> {
    const res = await this.client.request(`${BASE}${path}`, { headers: { "user-agent": UA, accept: "application/json" }, idempotent: true });
    if (!res.ok) throw providerUnavailable("openstreetmap");
    return (await res.json()) as T;
  }

  async autocomplete(q: string, _sessionToken: string, opts: { center?: LatLng; lang?: string }): Promise<PlaceSuggestion[]> {
    const params = new URLSearchParams({ q, format: "jsonv2", limit: "8", addressdetails: "0" });
    if (opts.lang) params.set("accept-language", opts.lang);
    const rows = await this.getJson<NominatimRow[]>(`/search?${params}`);
    return rows.map((r) => ({
      provider: "osm" as const,
      providerPlaceId: toId(r),
      primaryText: r.name || r.display_name.split(",")[0],
      secondaryText: r.display_name.split(",").slice(1, 4).map((x) => x.trim()).join(", "),
    }));
  }

  async details(id: string, opts: { lang?: string }): Promise<PlaceDetail> {
    const params = new URLSearchParams({ osm_ids: id, format: "jsonv2" });
    if (opts.lang) params.set("accept-language", opts.lang);
    const rows = await this.getJson<NominatimRow[]>(`/lookup?${params}`);
    const r = rows[0];
    if (!r) throw notFound("place");
    return {
      ...toSummary(r),
      address: r.display_name,
      phone: null,
      website: null,
      openingHours: [],
      photos: [],
      attribution: "© OpenStreetMap contributors (ODbL)",
    };
  }

  // Overpass has no paging here: `limit` caps the result, and nextCursor is always null.
  // OSM has no ratings or opening hours in this data, so minRating and openNow match nothing.
  async search(params: PlaceSearchParams): Promise<Page<PlaceSummary>> {
    const query = buildOverpassQuery({ center: params.center, radiusM: params.radiusM, category: params.category, q: params.q, limit: params.limit });
    const res = await this.client.request(OVERPASS, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": UA, accept: "application/json" },
      body: new URLSearchParams({ data: query }).toString(),
      idempotent: true,
    });
    if (!res.ok) throw providerUnavailable("openstreetmap");
    const json = (await res.json()) as { elements?: OverpassElement[] };
    let items = (json.elements ?? []).filter((e) => e.tags?.name).map(toPlace);
    if (params.openNow !== undefined) items = items.filter((i) => i.openNow === params.openNow);
    if (params.minRating !== undefined) items = items.filter((i) => (i.rating ?? 0) >= params.minRating!);
    return { items: items.slice(0, params.limit), nextCursor: null };
  }
}

interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

function toPlace(e: OverpassElement): PlaceSummary {
  const lat = e.lat ?? e.center?.lat ?? 0;
  const lng = e.lon ?? e.center?.lon ?? 0;
  const t = e.tags ?? {};
  return {
    provider: "osm",
    providerPlaceId: `${e.type[0].toUpperCase()}${e.id}`,
    name: t.name ?? "",
    location: { lat, lng },
    categories: [t.amenity, t.tourism, t.shop, t.leisure, t.historic, t.railway ?? t.public_transport].filter((x): x is string => Boolean(x)),
    rating: null,
    ratingCount: null,
    priceLevel: null,
    openNow: null,
    photo: null,
  };
}

function toSummary(r: NominatimRow): PlaceSummary {
  return {
    provider: "osm",
    providerPlaceId: toId(r),
    name: r.name || r.display_name.split(",")[0],
    location: { lat: Number(r.lat), lng: Number(r.lon) },
    categories: [r.category, r.type].filter((x): x is string => Boolean(x)),
    rating: null,
    ratingCount: null,
    priceLevel: null,
    openNow: null,
    photo: null,
  };
}

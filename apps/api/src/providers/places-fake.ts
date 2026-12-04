// Deterministic places for development without keys, and for tests.
import type { LatLng, PlaceDetail, PlaceSearchParams, PlaceSummary, PlacesProvider, PlaceSuggestion, Page } from "./types.js";
import { notFound } from "../errors.js";

const SAMPLE: PlaceSummary[] = [
  { provider: "google", providerPlaceId: "fake-museum", name: "City Museum", location: { lat: 48.86, lng: 2.33 }, categories: ["museum"], rating: 4.6, ratingCount: 1200, priceLevel: 2, openNow: true, photo: null },
  { provider: "google", providerPlaceId: "fake-cafe", name: "Corner Cafe", location: { lat: 48.855, lng: 2.34 }, categories: ["cafe"], rating: 4.4, ratingCount: 310, priceLevel: 1, openNow: false, photo: null },
  { provider: "google", providerPlaceId: "fake-park", name: "Riverside Park", location: { lat: 48.87, lng: 2.32 }, categories: ["park"], rating: 4.8, ratingCount: 5400, priceLevel: 0, openNow: true, photo: null },
];

export class FakePlaces implements PlacesProvider {
  readonly id = "google" as const;

  async autocomplete(q: string, _s: string, _o: { center?: LatLng; lang?: string }): Promise<PlaceSuggestion[]> {
    return [{ provider: "google", providerPlaceId: "fake-city", primaryText: `${q} (fake)`, secondaryText: "Test data" }];
  }

  async details(id: string): Promise<PlaceDetail> {
    const p = SAMPLE.find((s) => s.providerPlaceId === id) ?? (id === "fake-city" ? SAMPLE[0] : undefined);
    if (!p) throw notFound("place");
    return { ...p, address: "1 Test Street", phone: null, website: null, openingHours: [], photos: [], attribution: "Fake data" };
  }

  async search(params: PlaceSearchParams): Promise<Page<PlaceSummary>> {
    let items = SAMPLE.filter((p) => params.openNow === undefined || p.openNow === params.openNow);
    if (params.minRating !== undefined) items = items.filter((p) => (p.rating ?? 0) >= params.minRating!);
    return { items: items.slice(0, params.limit), nextCursor: null };
  }
}

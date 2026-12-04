// Google Places API (New). Key stays server-side.
// Photos go through our proxy (GET /v1/places/photo): the key is added here, server-side, and never sent to the app.
import type { ProviderClient } from "./http.js";
import type { LatLng, PlaceDetail, PlaceSearchParams, PlacePhoto, PlaceSummary, PlacesProvider, PlaceSuggestion, Page } from "./types.js";
import { notFound, providerUnavailable } from "../errors.js";

const BASE = "https://places.googleapis.com/v1";
const PRICE: Record<string, number> = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

// Field masks keep billing to the fields we render.
const SEARCH_MASK = "places.id,places.displayName,places.location,places.types,places.rating,places.userRatingCount,places.priceLevel,places.currentOpeningHours.openNow,places.photos,nextPageToken";
const DETAIL_MASK = "id,displayName,formattedAddress,location,types,rating,userRatingCount,priceLevel,currentOpeningHours.weekdayDescriptions,currentOpeningHours.openNow,nationalPhoneNumber,websiteUri,photos";
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const PHOTO_REF = /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/;

export class GooglePlaces implements PlacesProvider {
  readonly id = "google" as const;
  constructor(private readonly client: ProviderClient, private readonly apiKey: string) {}

  private headers(mask: string): Record<string, string> {
    return { "content-type": "application/json", "X-Goog-Api-Key": this.apiKey, "X-Goog-FieldMask": mask };
  }

  async autocomplete(q: string, sessionToken: string, opts: { center?: LatLng; lang?: string }): Promise<PlaceSuggestion[]> {
    const body: Record<string, unknown> = { input: q, sessionToken, languageCode: opts.lang ?? "en" };
    if (opts.center) body.locationBias = { circle: { center: { latitude: opts.center.lat, longitude: opts.center.lng }, radius: 50000 } };
    const res = await this.client.request(`${BASE}/places:autocomplete`, {
      method: "POST",
      headers: this.headers("suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat"),
      body: JSON.stringify(body),
      idempotent: true,
    });
    if (!res.ok) throw providerUnavailable("google places");
    const json = (await res.json()) as { suggestions?: { placePrediction?: { placeId: string; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } } } }[] };
    return (json.suggestions ?? [])
      .filter((s) => s.placePrediction)
      .map((s) => ({
        provider: "google" as const,
        providerPlaceId: s.placePrediction!.placeId,
        primaryText: s.placePrediction!.structuredFormat?.mainText?.text ?? "",
        secondaryText: s.placePrediction!.structuredFormat?.secondaryText?.text ?? "",
      }));
  }

  async details(id: string, opts: { lang?: string }): Promise<PlaceDetail> {
    const url = `${BASE}/places/${encodeURIComponent(id)}?languageCode=${encodeURIComponent(opts.lang ?? "en")}`;
    const res = await this.client.request(url, { headers: this.headers(DETAIL_MASK), idempotent: true });
    if (res.status === 404) throw notFound("place");
    if (!res.ok) throw providerUnavailable("google places");
    const p = (await res.json()) as GooglePlace;
    return {
      ...toSummary(p),
      address: p.formattedAddress ?? "",
      phone: p.nationalPhoneNumber ?? null,
      website: p.websiteUri ?? null,
      openingHours: p.currentOpeningHours?.weekdayDescriptions ?? [],
      photos: (p.photos ?? []).slice(0, 5).map(toPhoto),
      attribution: "Google",
    };
  }

  async photo(ref: string): Promise<{ contentType: string; body: Uint8Array }> {
    if (!PHOTO_REF.test(ref)) throw notFound("photo");
    // Step 1: Google returns a short-lived image URL for this photo (skipHttpRedirect keeps it as JSON).
    const meta = await this.client.request(`${BASE}/${ref}/media?maxWidthPx=800&skipHttpRedirect=true`, {
      headers: { "X-Goog-Api-Key": this.apiKey },
      idempotent: true,
    });
    if (meta.status === 404) throw notFound("photo");
    if (!meta.ok) throw providerUnavailable("google places");
    const { photoUri } = (await meta.json()) as { photoUri?: string };
    if (!photoUri) throw providerUnavailable("google places");
    // Step 2: fetch the image bytes and pass them through. Only the bytes leave the server.
    const img = await this.client.request(photoUri, { idempotent: true });
    if (!img.ok) throw providerUnavailable("google places");
    const body = new Uint8Array(await img.arrayBuffer());
    if (body.byteLength > MAX_PHOTO_BYTES) throw providerUnavailable("google places");
    return { contentType: img.headers.get("content-type") ?? "image/jpeg", body };
  }

  async search(params: PlaceSearchParams): Promise<Page<PlaceSummary>> {
    const body: Record<string, unknown> = {
      textQuery: params.q?.trim() || (params.category ? CATEGORY_TERMS[params.category] : "points of interest"),
      locationBias: { circle: { center: { latitude: params.center.lat, longitude: params.center.lng }, radius: params.radiusM } },
      maxResultCount: params.limit,
    };
    if (params.cursor) body.pageToken = params.cursor;
    const res = await this.client.request(`${BASE}/places:searchText`, {
      method: "POST",
      headers: this.headers(SEARCH_MASK),
      body: JSON.stringify(body),
      idempotent: true,
    });
    if (!res.ok) throw providerUnavailable("google places");
    const json = (await res.json()) as { places?: GooglePlace[]; nextPageToken?: string };
    let items = (json.places ?? []).map(toSummary);
    if (params.openNow !== undefined) items = items.filter((i) => i.openNow === params.openNow);
    if (params.minRating !== undefined) items = items.filter((i) => (i.rating ?? 0) >= params.minRating!);
    return { items, nextCursor: json.nextPageToken ?? null };
  }
}

const CATEGORY_TERMS: Record<string, string> = {
  food: "restaurants",
  sights: "tourist attractions",
  outdoors: "parks and hiking",
  shopping: "shops",
  nightlife: "bars",
  museums: "museums",
  transit: "train station",
};

interface GooglePlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location: { latitude: number; longitude: number };
  types?: string[];
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  currentOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
  nationalPhoneNumber?: string;
  websiteUri?: string;
  photos?: { name: string; widthPx: number; heightPx: number; authorAttributions?: { displayName?: string }[] }[];
}

function toPhoto(ph: NonNullable<GooglePlace["photos"]>[number]): PlacePhoto {
  return {
    url: `/v1/places/photo?provider=google&ref=${encodeURIComponent(ph.name)}`,
    width: ph.widthPx,
    height: ph.heightPx,
    attribution: ph.authorAttributions?.[0]?.displayName ?? "Google",
  };
}

function toSummary(p: GooglePlace): PlaceSummary {
  return {
    provider: "google",
    providerPlaceId: p.id,
    name: p.displayName?.text ?? "",
    location: { lat: p.location.latitude, lng: p.location.longitude },
    categories: (p.types ?? []).slice(0, 8),
    rating: p.rating ?? null,
    ratingCount: p.userRatingCount ?? null,
    priceLevel: p.priceLevel ? (PRICE[p.priceLevel] ?? null) : null,
    openNow: p.currentOpeningHours?.openNow ?? null,
    photo: p.photos?.[0] ? toPhoto(p.photos[0]) : null,
  };
}

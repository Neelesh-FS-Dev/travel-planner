// Internal models returned by every adapter. Vendor JSON never leaves an adapter.
export interface LatLng { lat: number; lng: number }

export type ProviderId = "google" | "osm";

export interface PlaceSuggestion {
  provider: ProviderId;
  providerPlaceId: string;
  primaryText: string;
  secondaryText: string;
}

// `url` is our own proxy path (the provider key never reaches the app).
export interface PlacePhoto {
  url: string;
  width: number;
  height: number;
  attribution: string;
}

export interface PlaceSummary {
  provider: ProviderId;
  providerPlaceId: string;
  name: string;
  location: LatLng;
  categories: string[];
  rating: number | null;
  ratingCount: number | null;
  priceLevel: number | null;
  openNow: boolean | null;
  photo: PlacePhoto | null;
}

export interface PlaceDetail extends PlaceSummary {
  address: string;
  phone: string | null;
  website: string | null;
  openingHours: string[];
  photos: PlacePhoto[];
  attribution: string;
}

export interface PlaceSearchParams {
  q?: string;
  center: LatLng;
  radiusM: number;
  category?: string;
  openNow?: boolean;
  minRating?: number;
  limit: number;
  cursor?: string;
}

export interface Page<T> { items: T[]; nextCursor: string | null }

export interface PlacesProvider {
  readonly id: ProviderId;
  autocomplete(q: string, sessionToken: string, opts: { center?: LatLng; lang?: string }): Promise<PlaceSuggestion[]>;
  details(providerPlaceId: string, opts: { lang?: string }): Promise<PlaceDetail>;
  search(params: PlaceSearchParams): Promise<Page<PlaceSummary>>;
  /** Streams a photo referenced by a `photo.url` from this provider. Optional: providers without photos omit it. */
  photo?(ref: string): Promise<{ contentType: string; body: Uint8Array }>;
}

export interface DailyWeather {
  date: string;
  kind: "forecast" | "climate";
  tempMinC: number;
  tempMaxC: number;
  precipProbabilityPct: number | null;
  weatherCode: number;
}

export interface WeatherProvider {
  daily(at: LatLng, dates: string[], today: string): Promise<{ days: DailyWeather[]; attribution: string }>;
}

export interface FxProvider {
  rates(base: string): Promise<{ rates: Record<string, number>; asOf: string }>;
}

export type TravelMode = "walk" | "transit" | "drive";

export interface RouteSummary {
  mode: TravelMode;
  durationSeconds: number;
  distanceMeters: number;
  polyline: string;
  steps: { instruction: string; mode: TravelMode; durationSeconds: number; line: string | null }[];
  fetchedAt: string;
}

export interface RoutesProvider {
  route(from: LatLng, to: LatLng, mode: TravelMode, departAt?: string): Promise<Omit<RouteSummary, "fetchedAt">>;
}

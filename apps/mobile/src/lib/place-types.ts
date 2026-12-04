// Shapes returned by /v1/places/* (see apps/api/src/providers/types.ts).
export interface PlaceSuggestion {
  provider: "google" | "osm";
  providerPlaceId: string;
  primaryText: string;
  secondaryText: string;
}

export interface PlacePhoto {
  url: string; // relative to the API base; sent with the access token
  width: number;
  height: number;
  attribution: string;
}

export interface PlaceSummary {
  provider: "google" | "osm";
  providerPlaceId: string;
  name: string;
  location: { lat: number; lng: number };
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

// Client-side view of API models. Shapes match packages/contract and docs/openapi.yaml.
export type ItemType = "place" | "flight" | "hotel" | "note";

export interface Money {
  amount: number; // minor units
  currency: string;
}

export interface ItemView {
  id: string;
  tripId: string;
  type: ItemType;
  dayId: string | null;
  position: string;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
  cost: Money | null;
  data: Record<string, unknown> & { name?: string; location?: { lat: number; lng: number }; text?: string };
  version: number;
  deleted: boolean;
  updatedAt: string;
}

export interface DayView {
  id: string;
  date: string;
  note: string | null;
  version: number;
}

export interface Destination {
  provider?: "google" | "osm";
  providerPlaceId?: string;
  name?: string;
  location?: { lat: number; lng: number };
  address?: string;
}

export interface TripView {
  id: string;
  title: string;
  destination: Destination;
  startDate: string;
  endDate: string;
  travelers: { adults: number; children: number };
  budget: Money | null;
  preferences: Record<string, unknown>;
  coverImage: null | { url: string; width: number; height: number; attribution: string };
  version: number;
  days: DayView[];
  items: ItemView[];
  updatedAt: string;
}

export interface PackingView {
  id: string;
  label: string;
  checked: boolean;
  position: string;
  version: number;
}

export interface TripSummary {
  id: string;
  title: string;
  destination: Destination;
  startDate: string;
  endDate: string;
  coverImage: TripView["coverImage"];
  version: number;
}

/** A local change waiting to reach the server. Mirrors one entry of POST /trips/{id}/sync. */
export interface PendingOp {
  opId: string;
  tripId: string;
  kind: "create" | "update" | "move" | "delete";
  entity: "item" | "packing";
  id: string;
  baseVersion: number;
  payload?: Record<string, unknown>;
  createdAt: number;
  attempts: number;
}

export interface SyncIssue {
  id: string;
  tripId: string;
  message: string;
  kind: "conflict" | "rejected";
  at: number;
}

export interface FxRates {
  base: string;
  rates: Record<string, number>;
  asOf: string;
  fetchedAt?: string;
  stale?: boolean;
}

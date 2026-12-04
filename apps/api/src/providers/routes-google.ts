import type { ProviderClient } from "./http.js";
import type { LatLng, RoutesProvider, TravelMode } from "./types.js";
import { badRequest, providerUnavailable } from "../errors.js";

const TRAVEL: Record<TravelMode, string> = { walk: "WALK", transit: "TRANSIT", drive: "DRIVE" };
const MASK = [
  "routes.duration",
  "routes.distanceMeters",
  "routes.polyline.encodedPolyline",
  "routes.legs.steps.navigationInstruction",
  "routes.legs.steps.staticDuration",
  "routes.legs.steps.travelMode",
  "routes.legs.steps.transitDetails.transitLine.nameShort",
].join(",");

export class GoogleRoutes implements RoutesProvider {
  constructor(private readonly client: ProviderClient, private readonly apiKey: string) {}

  async route(from: LatLng, to: LatLng, mode: TravelMode, departAt?: string) {
    const body: Record<string, unknown> = {
      origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
      destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
      travelMode: TRAVEL[mode],
    };
    if (departAt && mode === "transit") body.departureTime = departAt;
    const res = await this.client.request("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: { "content-type": "application/json", "X-Goog-Api-Key": this.apiKey, "X-Goog-FieldMask": MASK },
      body: JSON.stringify(body),
      idempotent: true,
    });
    if (res.status === 400) throw badRequest("no route for these points and mode");
    if (!res.ok) throw providerUnavailable("google routes");
    const json = (await res.json()) as { routes?: GoogleRoute[] };
    const r = json.routes?.[0];
    if (!r) throw badRequest("no route for these points and mode");
    const steps = (r.legs ?? []).flatMap((l) => l.steps ?? []).map((s) => ({
      instruction: s.navigationInstruction?.instructions ?? "",
      mode: s.travelMode === "TRANSIT" ? ("transit" as const) : s.travelMode === "DRIVE" ? ("drive" as const) : ("walk" as const),
      durationSeconds: parseDuration(s.staticDuration),
      line: s.transitDetails?.transitLine?.nameShort ?? null,
    }));
    return {
      mode,
      durationSeconds: parseDuration(r.duration),
      distanceMeters: r.distanceMeters ?? 0,
      polyline: r.polyline?.encodedPolyline ?? "",
      steps,
    };
  }
}

interface GoogleRoute {
  duration?: string;
  distanceMeters?: number;
  polyline?: { encodedPolyline: string };
  legs?: { steps?: { navigationInstruction?: { instructions?: string }; staticDuration?: string; travelMode?: string; transitDetails?: { transitLine?: { nameShort?: string } } }[] }[];
}

// Routes API durations are strings like "1234s".
export function parseDuration(d: string | undefined): number {
  const n = Number((d ?? "0").replace(/s$/, ""));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

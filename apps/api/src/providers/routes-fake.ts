import type { LatLng, RoutesProvider, TravelMode } from "./types.js";

// Straight-line estimate at typical speeds. Development and tests only.
export class FakeRoutes implements RoutesProvider {
  async route(from: LatLng, to: LatLng, mode: TravelMode) {
    const meters = haversine(from, to);
    const speed = { walk: 1.3, transit: 6, drive: 10 }[mode];
    return {
      mode,
      durationSeconds: Math.round(meters / speed),
      distanceMeters: Math.round(meters),
      polyline: "",
      steps: [{ instruction: `${mode} to destination`, mode, durationSeconds: Math.round(meters / speed), line: null }],
    };
  }
}

export function haversine(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

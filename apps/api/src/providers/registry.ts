// Builds the adapters chosen by configuration. Each real adapter gets its own ProviderClient.
import type { Config } from "../config.js";
import type { KV } from "../kv.js";
import { ProviderClient, type Fetch } from "./http.js";
import { GooglePlaces } from "./places-google.js";
import { OsmPlaces } from "./places-osm.js";
import { FakePlaces } from "./places-fake.js";
import { OpenMeteo } from "./weather-open-meteo.js";
import { FakeWeather } from "./weather-fake.js";
import { Frankfurter, FakeFx } from "./fx.js";
import { GoogleRoutes } from "./routes-google.js";
import { FakeRoutes } from "./routes-fake.js";
import type { FxProvider, PlacesProvider, RoutesProvider, WeatherProvider } from "./types.js";

export interface Providers {
  places: PlacesProvider;
  weather: WeatherProvider;
  fx: FxProvider;
  routes: RoutesProvider;
}

export function createProviders(cfg: Config, opts: { fetch: Fetch; kv: KV }): Providers {
  const client = (name: string, quota: number, timeoutMs: number) =>
    new ProviderClient({ name, fetch: opts.fetch, timeoutMs, kv: opts.kv, dailyQuota: quota });

  const places: PlacesProvider =
    cfg.PLACES_PROVIDER === "google"
      ? requireKey(cfg.GOOGLE_MAPS_API_KEY, "GOOGLE_MAPS_API_KEY") && new GooglePlaces(client("google-places", cfg.DAILY_QUOTA_GOOGLE_PLACES, 3000), cfg.GOOGLE_MAPS_API_KEY!)
      : cfg.PLACES_PROVIDER === "osm"
        ? new OsmPlaces(client("openstreetmap", 1000, 16000))  // Overpass may take several seconds
        : new FakePlaces();

  const weather: WeatherProvider =
    cfg.WEATHER_PROVIDER === "open-meteo"
      ? new OpenMeteo(client("open-meteo", cfg.DAILY_QUOTA_OPEN_METEO, 3000), cfg.OPEN_METEO_API_KEY)
      : new FakeWeather();

  const fx: FxProvider = cfg.FX_PROVIDER === "frankfurter" ? new Frankfurter(client("frankfurter", 10000, 3000)) : new FakeFx();

  const routes: RoutesProvider =
    cfg.ROUTES_PROVIDER === "google"
      ? requireKey(cfg.GOOGLE_MAPS_API_KEY, "GOOGLE_MAPS_API_KEY") && new GoogleRoutes(client("google-routes", cfg.DAILY_QUOTA_GOOGLE_ROUTES, 4000), cfg.GOOGLE_MAPS_API_KEY!)
      : new FakeRoutes();

  return { places, weather, fx, routes };
}

function requireKey(value: string | undefined, name: string): true {
  if (!value) throw new Error(`${name} is required for the selected provider`);
  return true;
}

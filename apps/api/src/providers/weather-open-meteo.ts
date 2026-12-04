// Open-Meteo adapter. Free tier is non-commercial only; set OPEN_METEO_API_KEY for the paid customer endpoint.
import type { ProviderClient } from "./http.js";
import type { DailyWeather, LatLng, WeatherProvider } from "./types.js";
import { providerUnavailable } from "../errors.js";

export const OPEN_METEO_ATTRIBUTION = "Weather data by Open-Meteo.com (CC BY 4.0)";
const FORECAST_HORIZON_DAYS = 15;

export class OpenMeteo implements WeatherProvider {
  constructor(private readonly client: ProviderClient, private readonly apiKey?: string) {}

  private host(kind: "forecast" | "archive") {
    if (this.apiKey) return kind === "forecast" ? "https://customer-api.open-meteo.com/v1/forecast" : "https://customer-archive-api.open-meteo.com/v1/archive";
    return kind === "forecast" ? "https://api.open-meteo.com/v1/forecast" : "https://archive-api.open-meteo.com/v1/archive";
  }

  async daily(at: LatLng, dates: string[], today: string) {
    const horizon = addDays(today, FORECAST_HORIZON_DAYS);
    const near = dates.filter((d) => d <= horizon);
    const far = dates.filter((d) => d > horizon);
    const days: DailyWeather[] = [];
    if (near.length) days.push(...(await this.fetchDaily("forecast", at, near[0], near[near.length - 1], "forecast")));
    // Beyond the forecast horizon: same calendar dates one year earlier from the archive, labelled as climate.
    if (far.length) {
      const shifted = far.map((d) => shiftYear(d, -1));
      const rows = await this.fetchDaily("archive", at, shifted[0], shifted[shifted.length - 1], "climate");
      const byDate = new Map(rows.map((r) => [shiftYear(r.date, 1), r]));
      for (const d of far) {
        const r = byDate.get(d);
        if (r) days.push({ ...r, date: d });
      }
    }
    days.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { days, attribution: OPEN_METEO_ATTRIBUTION };
  }

  private async fetchDaily(kind: "forecast" | "archive", at: LatLng, start: string, end: string, label: "forecast" | "climate"): Promise<DailyWeather[]> {
    const params = new URLSearchParams({
      latitude: String(at.lat),
      longitude: String(at.lng),
      daily: kind === "forecast" ? "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code" : "temperature_2m_max,temperature_2m_min,weather_code",
      timezone: "auto",
      start_date: start,
      end_date: end,
    });
    if (this.apiKey) params.set("apikey", this.apiKey);
    const res = await this.client.request(`${this.host(kind)}?${params}`, { idempotent: true });
    if (!res.ok) throw providerUnavailable("open-meteo");
    const json = (await res.json()) as { daily: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; weather_code: number[]; precipitation_probability_max?: (number | null)[] } };
    return json.daily.time.map((date, i) => ({
      date,
      kind: label,
      tempMinC: json.daily.temperature_2m_min[i],
      tempMaxC: json.daily.temperature_2m_max[i],
      precipProbabilityPct: json.daily.precipitation_probability_max?.[i] ?? null,
      weatherCode: json.daily.weather_code[i],
    }));
  }
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function shiftYear(date: string, n: number): string {
  return `${Number(date.slice(0, 4)) + n}${date.slice(4)}`;
}

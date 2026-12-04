import type { DailyWeather, WeatherProvider } from "./types.js";

// Mild, dry weather for every date. Used in development and tests.
export class FakeWeather implements WeatherProvider {
  async daily(_at: unknown, dates: string[], today: string) {
    const days: DailyWeather[] = dates.map((date) => ({
      date,
      kind: date <= today ? "forecast" : "climate",
      tempMinC: 12,
      tempMaxC: 22,
      precipProbabilityPct: 10,
      weatherCode: 1,
    }));
    return { days, attribution: "Fake weather data" };
  }
}

import type { ProviderClient } from "./http.js";
import type { FxProvider } from "./types.js";
import { providerUnavailable } from "../errors.js";

// Frankfurter publishes ECB reference rates: free, no key, indicative only.
export class Frankfurter implements FxProvider {
  constructor(private readonly client: ProviderClient) {}
  async rates(base: string) {
    const res = await this.client.request(`https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}`, { idempotent: true });
    if (!res.ok) throw providerUnavailable("frankfurter");
    const json = (await res.json()) as { date: string; rates: Record<string, number> };
    return { rates: json.rates, asOf: json.date };
  }
}

export class FakeFx implements FxProvider {
  async rates(base: string) {
    const table: Record<string, number> = { USD: 1, EUR: 0.92, GBP: 0.79, INR: 83.2, JPY: 151.4 };
    const baseRate = table[base] ?? 1;
    const rates = Object.fromEntries(Object.entries(table).filter(([c]) => c !== base).map(([c, r]) => [c, r / baseRate]));
    return { rates, asOf: "2026-01-01" };
  }
}

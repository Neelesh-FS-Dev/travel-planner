import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export const registry = new Registry();
collectDefaultMetrics({ register: registry });

export const providerLatency = new Histogram({
  name: "provider_request_duration_seconds",
  help: "Outbound provider call latency",
  labelNames: ["provider", "outcome"] as const,
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8],
  registers: [registry],
});

export const providerErrors = new Counter({
  name: "provider_errors_total",
  help: "Outbound provider call failures",
  labelNames: ["provider", "reason"] as const,
  registers: [registry],
});

export const cacheEvents = new Counter({
  name: "cache_events_total",
  help: "Cache lookups by outcome",
  labelNames: ["namespace", "result"] as const,
  registers: [registry],
});

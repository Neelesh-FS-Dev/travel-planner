// Read-through cache with per-namespace TTL and stale-while-revalidate.
import type { KV } from "./kv.js";
import { cacheEvents } from "./observability.js";

export interface CachePolicy {
  namespace: string;
  ttlSeconds: number;
  staleSeconds: number; // extra time a stale value may be served
}

interface Entry<T> { value: T; fetchedAt: number }

export interface Cached<T> { data: T; fetchedAt: string; stale: boolean }

export async function cached<T>(
  kv: KV,
  policy: CachePolicy,
  key: string,
  fetcher: () => Promise<T>,
  now: () => number = Date.now,
): Promise<Cached<T>> {
  const full = `v1:${policy.namespace}:${key}`;
  const raw = await kv.get(full);
  const entry = raw ? (JSON.parse(raw) as Entry<T>) : null;
  const age = entry ? (now() - entry.fetchedAt) / 1000 : Infinity;

  if (entry && age <= policy.ttlSeconds) {
    cacheEvents.inc({ namespace: policy.namespace, result: "hit" });
    return { data: entry.value, fetchedAt: new Date(entry.fetchedAt).toISOString(), stale: false };
  }
  if (entry && age <= policy.ttlSeconds + policy.staleSeconds) {
    cacheEvents.inc({ namespace: policy.namespace, result: "stale" });
    // One background refresh per key at a time, guarded by a lock.
    void refresh(kv, policy, full, fetcher, now).catch(() => undefined);
    return { data: entry.value, fetchedAt: new Date(entry.fetchedAt).toISOString(), stale: true };
  }
  cacheEvents.inc({ namespace: policy.namespace, result: "miss" });
  const value = await fetcher();
  const stored: Entry<T> = { value, fetchedAt: now() };
  await kv.set(full, JSON.stringify(stored), policy.ttlSeconds + policy.staleSeconds);
  return { data: value, fetchedAt: new Date(stored.fetchedAt).toISOString(), stale: false };
}

async function refresh<T>(kv: KV, policy: CachePolicy, full: string, fetcher: () => Promise<T>, now: () => number) {
  if (!(await kv.setNx(`${full}:lock`, "1", 30))) return;
  try {
    const value = await fetcher();
    await kv.set(full, JSON.stringify({ value, fetchedAt: now() } satisfies Entry<T>), policy.ttlSeconds + policy.staleSeconds);
  } finally {
    await kv.del(`${full}:lock`);
  }
}

// TTLs from the architecture doc.
export const TTL = {
  weather: { namespace: "weather", ttlSeconds: 3600, staleSeconds: 6 * 3600 },
  fx: { namespace: "fx", ttlSeconds: 12 * 3600, staleSeconds: 24 * 3600 },
  placeDetails: { namespace: "place", ttlSeconds: 24 * 3600, staleSeconds: 7 * 86400 },
  autocomplete: { namespace: "autocomplete", ttlSeconds: 300, staleSeconds: 0 },
  placeSearch: { namespace: "placesearch", ttlSeconds: 300, staleSeconds: 0 },
  route: { namespace: "route", ttlSeconds: 3600, staleSeconds: 0 },
  offers: { namespace: "offers", ttlSeconds: 900, staleSeconds: 0 },
} satisfies Record<string, CachePolicy>;

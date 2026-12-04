import { describe, expect, it } from "vitest";
import { cached, type CachePolicy } from "../../src/cache.js";
import { MemoryKV } from "../../src/kv.js";

const policy: CachePolicy = { namespace: "t", ttlSeconds: 60, staleSeconds: 120 };

describe("read-through cache with stale-while-revalidate", () => {
  it("serves fresh values without calling the provider", async () => {
    const kv = new MemoryKV();
    let calls = 0;
    const fetcher = async () => ++calls;
    expect((await cached(kv, policy, "k", fetcher)).data).toBe(1);
    expect((await cached(kv, policy, "k", fetcher)).stale).toBe(false);
    expect(calls).toBe(1);
  });

  it("returns stale data immediately and refreshes in the background", async () => {
    const kv = new MemoryKV();
    let t = 1_000_000;
    let value = 1;
    const now = () => t;
    await cached(kv, policy, "k", async () => value, now);
    t += 90_000; // past ttl, inside stale window
    value = 2;
    const res = await cached(kv, policy, "k", async () => value, now);
    expect(res.stale).toBe(true);
    expect(res.data).toBe(1);
    await new Promise((r) => setTimeout(r, 10));
    const after = await cached(kv, policy, "k", async () => 99, now);
    expect(after.data).toBe(2);
  });

  it("rethrows when there is no cached value and the provider fails", async () => {
    const kv = new MemoryKV();
    await expect(cached(kv, policy, "missing", async () => Promise.reject(new Error("down")))).rejects.toThrow("down");
  });
});

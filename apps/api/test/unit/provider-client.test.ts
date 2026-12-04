import { describe, expect, it } from "vitest";
import { ProviderClient } from "../../src/providers/http.js";
import { MemoryKV } from "../../src/kv.js";

const ok = () => new Response("{}", { status: 200 });
const fail = (status = 503) => new Response("", { status });

function client(fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof ProviderClient>[0]> = {}) {
  let now = 0;
  const sleeps: number[] = [];
  const c = new ProviderClient({
    name: "test",
    fetch: fetchImpl,
    timeoutMs: 1000,
    now: () => now,
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
    random: () => 0.5,
    ...extra,
  });
  return { c, sleeps, advance: (ms: number) => (now += ms) };
}

describe("ProviderClient", () => {
  it("retries idempotent requests on 503 and then succeeds", async () => {
    let calls = 0;
    const { c, sleeps } = client(async () => (++calls < 2 ? fail() : ok()));
    const res = await c.request("https://x.test", { idempotent: true });
    expect(res.status).toBe(200);
    expect(calls).toBe(2);
    expect(sleeps).toEqual([100]); // random 0.5 * 200ms * 2^0
  });

  it("does not retry non-idempotent requests", async () => {
    let calls = 0;
    const { c } = client(async () => {
      calls++;
      return fail();
    });
    await expect(c.request("https://x.test", { method: "POST" })).rejects.toMatchObject({ status: 503 });
    expect(calls).toBe(1);
  });

  it("honours Retry-After", async () => {
    let calls = 0;
    const { c, sleeps } = client(async () => {
      calls++;
      return calls === 1 ? new Response("", { status: 429, headers: { "retry-after": "3" } }) : ok();
    });
    await c.request("https://x.test", { idempotent: true });
    expect(sleeps).toEqual([3000]);
  });

  it("gives up after the retry budget with provider_unavailable", async () => {
    const { c } = client(async () => fail(500));
    await expect(c.request("https://x.test", { idempotent: true })).rejects.toMatchObject({ status: 503, code: "provider_unavailable" });
  });

  it("opens the breaker after repeated failures, then probes once it cools down", async () => {
    let healthy = false;
    const { c, advance } = client(
      async () => (healthy ? ok() : fail()),
      { breaker: { minCalls: 4, failureRatio: 0.5, openMs: 10_000 }, retries: 0 },
    );
    for (let i = 0; i < 4; i++) await expect(c.request("https://x.test")).rejects.toThrow();
    expect(c.breakerState).toBe("open");
    // While open, requests fail fast without touching the network.
    healthy = true;
    await expect(c.request("https://x.test")).rejects.toThrow();
    advance(10_000);
    const res = await c.request("https://x.test");
    expect(res.status).toBe(200);
    expect(c.breakerState).toBe("closed");
  });

  it("refuses calls past 90% of the daily quota", async () => {
    const kv = new MemoryKV();
    let calls = 0;
    const { c } = client(async () => (calls++, ok()), { kv, dailyQuota: 10 });
    for (let i = 0; i < 9; i++) await c.request("https://x.test");
    await expect(c.request("https://x.test")).rejects.toMatchObject({ code: "provider_unavailable" });
    expect(calls).toBe(9);
  });

  it("backs off exponentially with jitter", () => {
    // random() is in [0, 1), so the largest jitter is just under the cap.
    const { c } = client(async () => ok(), { random: () => 0.999 });
    expect(c.backoff(0)).toBe(199);
    expect(c.backoff(2)).toBe(799);
  });
});

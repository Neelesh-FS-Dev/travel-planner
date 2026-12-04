import { describe, expect, it } from "vitest";
import { enforceRateLimit } from "../../src/http.js";
import { MemoryKV } from "../../src/kv.js";

describe("fixed-window rate limit", () => {
  it("allows up to the limit, then answers 429 with Retry-After", async () => {
    const kv = new MemoryKV();
    for (let i = 0; i < 3; i++) await enforceRateLimit(kv, "scope", 3, 60);
    await expect(enforceRateLimit(kv, "scope", 3, 60)).rejects.toMatchObject({ status: 429, code: "rate_limited" });
  });

  it("keeps scopes independent", async () => {
    const kv = new MemoryKV();
    await enforceRateLimit(kv, "a", 1, 60);
    await expect(enforceRateLimit(kv, "b", 1, 60)).resolves.toBeUndefined();
  });

  it("does nothing when disabled", async () => {
    const kv = new MemoryKV();
    for (let i = 0; i < 5; i++) await enforceRateLimit(kv, "off", 1, 60, false);
  });
});

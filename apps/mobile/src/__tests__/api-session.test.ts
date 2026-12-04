import { ApiClient } from "../lib/api";
import { SessionStore } from "../lib/session";
import { ApiError } from "../lib/problem";
import * as SecureStore from "expo-secure-store";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("ApiClient", () => {
  it("sends the bearer token, JSON body and a problem-aware error", async () => {
    const seen: { headers: Record<string, string>; body?: string }[] = [];
    const fetchFn = (async (_u: string, init: RequestInit) => {
      seen.push({ headers: init.headers as Record<string, string>, body: init.body as string });
      return json({ type: "https://travel.example/problems/validation_failed", title: "x", status: 422, detail: "bad", requestId: "r1" }, 422);
    }) as typeof fetch;
    const api = new ApiClient({ access: () => "TOKEN", refresh: async () => null }, "https://api.test", fetchFn);
    await expect(api.request("/trips", { method: "POST", body: { a: 1 }, idempotencyKey: "k-1" })).rejects.toMatchObject({ status: 422, code: "validation_failed", message: "bad" });
    expect(seen[0].headers.authorization).toBe("Bearer TOKEN");
    expect(seen[0].headers["idempotency-key"]).toBe("k-1");
    expect(seen[0].body).toBe('{"a":1}');
  });

  it("refreshes once on 401 and retries with the same Idempotency-Key", async () => {
    const keys: string[] = [];
    let call = 0;
    const fetchFn = (async (_u: string, init: RequestInit) => {
      keys.push((init.headers as Record<string, string>)["idempotency-key"]);
      call++;
      return call === 1 ? json({}, 401) : json({ id: "t" }, 201);
    }) as typeof fetch;
    const tokens = { access: () => "old", refresh: async () => "new" };
    const api = new ApiClient(tokens, "https://api.test", fetchFn);
    const out = await api.request<{ id: string }>("/trips", { method: "POST", body: {}, idempotencyKey: true });
    expect(out.id).toBe("t");
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]); // retry reuses the key, so the server cannot create twice
  });

  it("reports a network failure as status 0", async () => {
    const fetchFn = (async () => Promise.reject(new TypeError("Network request failed"))) as typeof fetch;
    const api = new ApiClient({ access: () => null, refresh: async () => null }, "https://api.test", fetchFn);
    await expect(api.request("/me")).rejects.toMatchObject({ status: 0, isOffline: true });
  });

  it("builds query strings and skips empty values", () => {
    const api = new ApiClient({ access: () => null, refresh: async () => null }, "https://api.test");
    expect(api.url("/places/search", { q: "cafe bar", lat: 1, lng: undefined, openNow: false })).toBe("https://api.test/v1/places/search?q=cafe%20bar&lat=1&openNow=false");
  });
});

describe("SessionStore", () => {
  beforeEach(async () => {
    await SecureStore.setItemAsync("tp.refresh", "R1");
  });

  it("shares one refresh call across concurrent callers", async () => {
    let calls = 0;
    const store = new SessionStore(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 5));
      return { accessToken: "A2", refreshToken: "R2" };
    }, () => {});
    const results = await Promise.all([store.refresh(), store.refresh(), store.refresh()]);
    expect(results).toEqual(["A2", "A2", "A2"]);
    expect(calls).toBe(1);
    expect(await SecureStore.getItemAsync("tp.refresh")).toBe("R2");
  });

  it("signs out on an auth failure", async () => {
    let signedOut = false;
    const store = new SessionStore(async () => {
      throw new ApiError(401, "unauthorized", "reuse");
    }, () => (signedOut = true));
    expect(await store.refresh()).toBeNull();
    expect(signedOut).toBe(true);
    expect(await SecureStore.getItemAsync("tp.refresh")).toBeNull();
  });

  it("keeps the session on a network failure so offline use still works", async () => {
    let signedOut = false;
    const store = new SessionStore(async () => {
      throw new ApiError(0, "offline", "offline");
    }, () => (signedOut = true));
    expect(await store.refresh()).toBeNull();
    expect(signedOut).toBe(false);
    expect(await SecureStore.getItemAsync("tp.refresh")).toBe("R1");
  });
});

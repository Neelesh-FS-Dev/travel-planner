import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { useTestApp } from "./setup.js";
import { auth, idem, signInWithMagicLink } from "../helpers.js";
import { signAccess } from "../../src/auth/tokens.js";
import { createJobHandler } from "../../src/jobs/handlers.js";
import { users } from "../../src/db/schema.js";

const getApp = useTestApp();

describe("account", () => {
  it("reads and patches the profile, validating units and currency", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "me@example.com");
    const me = await t.app.inject({ method: "GET", url: "/v1/me", headers: auth(s.accessToken) });
    expect(me.json()).toMatchObject({ email: "me@example.com", units: "metric" });
    const patched = await t.app.inject({ method: "PATCH", url: "/v1/me", headers: auth(s.accessToken), payload: { units: "imperial", currency: "GBP" } });
    expect(patched.json()).toMatchObject({ units: "imperial", currency: "GBP" });
    expect((await t.app.inject({ method: "PATCH", url: "/v1/me", headers: auth(s.accessToken), payload: { currency: "pounds" } })).statusCode).toBe(422);
    expect((await t.app.inject({ method: "PATCH", url: "/v1/me", headers: auth(s.accessToken), payload: { email: "x@y.z" } })).statusCode).toBe(422);
  });

  it("exports the account as a job, then downloads it with the signed token", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "export@example.com");
    const created = await t.app.inject({ method: "POST", url: "/v1/me/export", headers: { ...auth(s.accessToken), ...idem() } });
    expect(created.statusCode).toBe(202);
    const jobId = created.json().id;

    const status = await t.app.inject({ method: "GET", url: `/v1/me/export/${jobId}`, headers: auth(s.accessToken) });
    expect(status.json().status).toBe("ready");
    const url = new URL(status.json().url);
    const dl = await t.app.inject({ method: "GET", url: `${url.pathname}${url.search}` });
    expect(dl.statusCode).toBe(200);
    expect(dl.headers["content-disposition"]).toContain("attachment");
    expect(dl.json().user.email).toBe("export@example.com");

    const badToken = await t.app.inject({ method: "GET", url: `/v1/me/export/${jobId}/download?token=${"a".repeat(43)}` });
    expect(badToken.statusCode).toBe(404);
  });

  it("does not let one user read another user's export job", async () => {
    const t = getApp();
    const a = await signInWithMagicLink(t, "ea@example.com");
    const b = await signInWithMagicLink(t, "eb@example.com");
    const created = await t.app.inject({ method: "POST", url: "/v1/me/export", headers: { ...auth(a.accessToken), ...idem() } });
    const res = await t.app.inject({ method: "GET", url: `/v1/me/export/${created.json().id}`, headers: auth(b.accessToken) });
    expect(res.statusCode).toBe(404);
  });

  it("requires a fresh sign-in to delete; deletion locks the account and the hard delete removes it", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "bye@example.com");

    const stale = await signAccess(t.deps.keys, s.user.id, Date.now() - 10 * 60_000);
    const refused = await t.app.inject({ method: "POST", url: "/v1/me/deletion", headers: { ...auth(stale.token), ...idem() } });
    expect(refused.statusCode).toBe(403);

    const key = randomUUID();
    const accepted = await t.app.inject({ method: "POST", url: "/v1/me/deletion", headers: { ...auth(s.accessToken), "idempotency-key": key } });
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toMatchObject({ kind: "account_deletion", status: "scheduled" });
    // A retry after success finds the account already deleted, so the token no longer authenticates (401).
    const replay = await t.app.inject({ method: "POST", url: "/v1/me/deletion", headers: { ...auth(s.accessToken), "idempotency-key": key } });
    expect(replay.statusCode).toBe(401);

    expect((await t.app.inject({ method: "GET", url: "/v1/me", headers: auth(s.accessToken) })).statusCode).toBe(401);
    expect((await t.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: s.refreshToken } })).statusCode).toBe(401);

    const [row] = await t.db.select({ deletedAt: users.deletedAt, email: users.email }).from(users).where(eq(users.id, s.user.id));
    expect(row.deletedAt).not.toBeNull();
    expect(row.email).toBeNull(); // personal data is removed at request time

    // Run the scheduled hard-delete job now (the 30-day delay is simulated).
    const delayed = t.deps.jobs as unknown as { delayed: { name: "hard_delete"; data: Record<string, string> }[] };
    expect(delayed.delayed.map((d) => d.name)).toContain("hard_delete");
    await createJobHandler({ db: t.db, kv: t.kv, publicBase: t.cfg.PUBLIC_BASE_URL })("hard_delete", { userId: s.user.id });
    expect(await t.db.select().from(users).where(eq(users.id, s.user.id))).toHaveLength(0);
  });
});

describe("HTTP plumbing", () => {
  it("sends security headers and a request id on every response", async () => {
    const t = getApp();
    const res = await t.app.inject({ method: "GET", url: "/healthz", headers: { "x-request-id": "trace-123" } });
    expect(res.headers["x-request-id"]).toBe("trace-123");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["strict-transport-security"]).toContain("max-age");
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
  });

  it("ignores an unsafe inbound request id and generates one", async () => {
    const t = getApp();
    const res = await t.app.inject({ method: "GET", url: "/healthz", headers: { "x-request-id": "bad id with spaces" } });
    expect(res.headers["x-request-id"]).not.toBe("bad id with spaces");
  });

  it("returns problem+json for unknown routes, malformed JSON and oversized bodies", async () => {
    const t = getApp();
    const nf = await t.app.inject({ method: "GET", url: "/v1/nope" });
    expect(nf.statusCode).toBe(404);
    expect(nf.headers["content-type"]).toContain("application/problem+json");

    const s = await signInWithMagicLink(t, "json@example.com");
    const bad = await t.app.inject({ method: "POST", url: "/v1/trips", headers: { ...auth(s.accessToken), ...idem(), "content-type": "application/json" }, payload: "{not json" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ status: 400, requestId: expect.any(String) });

    const big = await t.app.inject({ method: "POST", url: "/v1/auth/magic-link", headers: { "content-type": "application/json" }, payload: JSON.stringify({ email: "a@b.c", pad: "x".repeat(300_000) }) });
    expect(big.statusCode).toBe(413);
  });

  it("reports liveness and readiness, and exposes metrics", async () => {
    const t = getApp();
    expect((await t.app.inject({ method: "GET", url: "/healthz" })).json()).toEqual({ status: "ok" });
    const ready = await t.app.inject({ method: "GET", url: "/readyz" });
    expect(ready.statusCode).toBe(200);
    const metrics = await t.app.inject({ method: "GET", url: "/metrics" });
    expect(metrics.body).toContain("provider_request_duration_seconds");
  });
});

import { describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { sql } from "drizzle-orm";
import { generateKeyPairSync, createHash } from "node:crypto";
import { useTestApp } from "./setup.js";
import { auth, signIdToken, signInWithMagicLink } from "../helpers.js";
import { sha256 } from "../../src/http.js";

const getApp = useTestApp();

describe("magic-link sign-in", () => {
  it("always answers 202 so account existence is not revealed", async () => {
    const t = getApp();
    const res = await t.app.inject({ method: "POST", url: "/v1/auth/magic-link", payload: { email: "Someone@Example.com" } });
    expect(res.statusCode).toBe(202);
    expect(t.mailer.sent[0].to).toBe("someone@example.com");
  });

  it("issues a session, and the token is single-use", async () => {
    const t = getApp();
    const session = await signInWithMagicLink(t, "a@example.com");
    expect(session.accessToken.split(".")).toHaveLength(3);
    expect(session.refreshToken.length).toBeGreaterThanOrEqual(32);

    const link = t.mailer.sent[0].text.match(/token=([^\s]+)/)![1];
    const again = await t.app.inject({ method: "POST", url: "/v1/auth/magic-link/verify", payload: { token: decodeURIComponent(link) } });
    expect(again.statusCode).toBe(401);
  });

  it("stores only the hash of the magic-link token", async () => {
    const t = getApp();
    await signInWithMagicLink(t, "hash@example.com");
    const link = t.mailer.sent[0].text.match(/token=([^\s]+)/)![1];
    const rows = await t.db.execute(sql`select token_hash from magic_links`);
    const hashes = [...rows].map((r) => (r as { token_hash: string }).token_hash);
    expect(hashes).toContain(sha256(decodeURIComponent(link)));
    expect(hashes).not.toContain(decodeURIComponent(link));
  });

  it("rejects an expired link", async () => {
    const t = getApp();
    await t.app.inject({ method: "POST", url: "/v1/auth/magic-link", payload: { email: "old@example.com" } });
    const link = decodeURIComponent(t.mailer.sent[0].text.match(/token=([^\s]+)/)![1]);
    await t.db.execute(sql`update magic_links set expires_at = now() - interval '1 minute'`);
    const res = await t.app.inject({ method: "POST", url: "/v1/auth/magic-link/verify", payload: { token: link } });
    expect(res.statusCode).toBe(401);
  });
});

describe("refresh token rotation", () => {
  it("rotates on use and revokes the family when a used token is replayed", async () => {
    const t = getApp();
    const s1 = await signInWithMagicLink(t, "rot@example.com");
    const r1 = await t.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: s1.refreshToken } });
    expect(r1.statusCode).toBe(200);
    const s2 = r1.json() as { refreshToken: string };
    expect(s2.refreshToken).not.toBe(s1.refreshToken);

    // Replaying the old token is theft: the family is revoked, so the new token fails too.
    const replay = await t.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: s1.refreshToken } });
    expect(replay.statusCode).toBe(401);
    const newer = await t.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: s2.refreshToken } });
    expect(newer.statusCode).toBe(401);
  });

  it("logout revokes the session and is idempotent", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "out@example.com");
    expect((await t.app.inject({ method: "POST", url: "/v1/auth/logout", payload: { refreshToken: s.refreshToken } })).statusCode).toBe(204);
    expect((await t.app.inject({ method: "POST", url: "/v1/auth/logout", payload: { refreshToken: s.refreshToken } })).statusCode).toBe(204);
    expect((await t.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: s.refreshToken } })).statusCode).toBe(401);
  });
});

describe("access tokens", () => {
  it("rejects missing, malformed and expired tokens", async () => {
    const t = getApp();
    expect((await t.app.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(401);
    expect((await t.app.inject({ method: "GET", url: "/v1/me", headers: auth("abc.def.ghi") })).statusCode).toBe(401);

    const s = await signInWithMagicLink(t, "exp@example.com");
    const past = Math.floor(Date.now() / 1000) - 3600;
    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: "EdDSA" })
      .setSubject(s.user.id)
      .setIssuedAt(past)
      .setExpirationTime(past + 60)
      .setIssuer("travel-planner")
      .setAudience("travel-planner-app")
      .sign(t.deps.keys.privateKey);
    expect((await t.app.inject({ method: "GET", url: "/v1/me", headers: auth(expired) })).statusCode).toBe(401);
  });

  it("rejects tokens signed by another key", async () => {
    const t = getApp();
    const other = generateKeyPairSync("ed25519");
    const forged = await new SignJWT({})
      .setProtectedHeader({ alg: "EdDSA" })
      .setSubject("00000000-0000-4000-8000-000000000000")
      .setIssuedAt()
      .setExpirationTime("15m")
      .setIssuer("travel-planner")
      .setAudience("travel-planner-app")
      .sign(other.privateKey);
    expect((await t.app.inject({ method: "GET", url: "/v1/me", headers: auth(forged) })).statusCode).toBe(401);
  });
});

describe("Sign in with Apple and Google", () => {
  it("accepts a valid Apple token with a matching nonce (raw or SHA-256)", async () => {
    const t = getApp();
    const nonce = "n".repeat(32);
    const token = await signIdToken({ iss: "https://appleid.apple.com", aud: "com.test.app", sub: "apple-user-1", email: "apple@example.com", nonce });
    const res = await t.app.inject({ method: "POST", url: "/v1/auth/apple", payload: { identityToken: token, nonce, fullName: "Ada Lovelace" } });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.email).toBe("apple@example.com");
    expect(res.json().user.displayName).toBe("Ada Lovelace");

    const hashed = createHash("sha256").update(nonce).digest("hex");
    const token2 = await signIdToken({ iss: "https://appleid.apple.com", aud: "com.test.app", sub: "apple-user-1", nonce: hashed });
    const res2 = await t.app.inject({ method: "POST", url: "/v1/auth/apple", payload: { identityToken: token2, nonce } });
    expect(res2.json().user.id).toBe(res.json().user.id); // same identity, same user
  });

  it("rejects Apple tokens for another audience or with a wrong nonce", async () => {
    const t = getApp();
    const nonce = "m".repeat(32);
    const wrongAud = await signIdToken({ iss: "https://appleid.apple.com", aud: "com.other.app", sub: "x", nonce });
    expect((await t.app.inject({ method: "POST", url: "/v1/auth/apple", payload: { identityToken: wrongAud, nonce } })).statusCode).toBe(401);
    const wrongNonce = await signIdToken({ iss: "https://appleid.apple.com", aud: "com.test.app", sub: "x", nonce: "other" });
    expect((await t.app.inject({ method: "POST", url: "/v1/auth/apple", payload: { identityToken: wrongNonce, nonce } })).statusCode).toBe(401);
  });

  it("accepts Google tokens for a configured client and rejects unverified emails", async () => {
    const t = getApp();
    const ok = await signIdToken({ iss: "https://accounts.google.com", aud: "google-client.test", sub: "g-1", email: "g@example.com", email_verified: true });
    expect((await t.app.inject({ method: "POST", url: "/v1/auth/google", payload: { idToken: ok } })).statusCode).toBe(200);
    const unverified = await signIdToken({ iss: "https://accounts.google.com", aud: "google-client.test", sub: "g-2", email: "u@example.com", email_verified: false });
    expect((await t.app.inject({ method: "POST", url: "/v1/auth/google", payload: { idToken: unverified } })).statusCode).toBe(401);
  });

  it("links an Apple sign-in to an existing account with the same verified email", async () => {
    const t = getApp();
    const magic = await signInWithMagicLink(t, "same@example.com");
    const nonce = "k".repeat(32);
    const token = await signIdToken({ iss: "https://appleid.apple.com", aud: "com.test.app", sub: "apple-same", email: "same@example.com", nonce });
    const res = await t.app.inject({ method: "POST", url: "/v1/auth/apple", payload: { identityToken: token, nonce } });
    expect(res.json().user.id).toBe(magic.user.id);
  });
});


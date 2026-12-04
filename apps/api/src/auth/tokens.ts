import { randomBytes, randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { refreshTokens, users } from "../db/schema.js";
import { sha256 } from "../http.js";
import { unauthorized } from "../errors.js";
import type { SigningKeys } from "./keys.js";

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 3600;
export const FRESH_AUTH_SECONDS = 5 * 60;

export interface Session {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  user: { id: string; email: string | null; displayName: string; locale: string; units: string; currency: string; notificationsOptIn: boolean };
}

export async function signAccess(keys: SigningKeys, userId: string, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
    .setSubject(userId)
    .setIssuedAt(iat)
    .setExpirationTime(iat + ACCESS_TTL_SECONDS)
    .setJti(randomUUID())
    .setIssuer("travel-planner")
    .setAudience("travel-planner-app")
    .sign(keys.privateKey);
  return { token, expiresAt: new Date((iat + ACCESS_TTL_SECONDS) * 1000).toISOString() };
}

export async function verifyAccess(keys: SigningKeys, token: string): Promise<{ sub: string; iat: number }> {
  try {
    const { payload } = await jwtVerify(token, keys.publicKey, {
      algorithms: ["EdDSA"],
      issuer: "travel-planner",
      audience: "travel-planner-app",
    });
    if (!payload.sub || typeof payload.iat !== "number") throw new Error("missing claims");
    return { sub: payload.sub, iat: payload.iat };
  } catch {
    throw unauthorized("invalid or expired access token");
  }
}

export const newRefreshToken = () => randomBytes(32).toString("base64url");

/** Issues a new session in a fresh token family. */
export async function issueSession(db: Db, keys: SigningKeys, userId: string): Promise<Session> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.deletedAt) throw unauthorized();
  const access = await signAccess(keys, userId);
  const refresh = newRefreshToken();
  await db.insert(refreshTokens).values({
    userId,
    familyId: randomUUID(),
    tokenHash: sha256(refresh),
    expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
  });
  return {
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt,
    refreshToken: refresh,
    user: presentUser(user),
  };
}

/**
 * Rotates a refresh token. Presenting an already-used token means it was copied, so the whole family is revoked.
 */
export async function rotateRefresh(db: Db, keys: SigningKeys, presented: string): Promise<Session> {
  // Reuse is decided inside the transaction but thrown after it commits; throwing inside would roll the revocation back.
  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, sha256(presented))).limit(1).for("update");
    if (!row) return { error: "invalid refresh token" } as const;
    if (row.usedAt) {
      await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
      return { error: "refresh token reuse detected; sign in again" } as const;
    }
    if (row.revokedAt || row.expiresAt.getTime() < Date.now()) return { error: "refresh token expired" } as const;
    const [user] = await tx.select().from(users).where(eq(users.id, row.userId)).limit(1);
    if (!user || user.deletedAt) return { error: "account not found" } as const;

    await tx.update(refreshTokens).set({ usedAt: new Date() }).where(eq(refreshTokens.id, row.id));
    const next = newRefreshToken();
    await tx.insert(refreshTokens).values({
      userId: row.userId,
      familyId: row.familyId,
      tokenHash: sha256(next),
      expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
    });
    const access = await signAccess(keys, user.id);
    return { session: { accessToken: access.token, accessTokenExpiresAt: access.expiresAt, refreshToken: next, user: presentUser(user) } } as const;
  });
  if ("error" in outcome) throw unauthorized(outcome.error);
  return outcome.session;
}

export async function revokeFamily(db: Db, presented: string): Promise<void> {
  const [row] = await db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, sha256(presented))).limit(1);
  if (!row) return; // logout is idempotent; unknown tokens are ignored
  await db.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
}

export function presentUser(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    locale: u.locale,
    units: u.units,
    currency: u.currency,
    notificationsOptIn: u.notificationsOptIn,
  };
}


// Sign in with Apple and Google: verify the ID token signature, issuer, audience and nonce.
import { createHash } from "node:crypto";
import { jwtVerify, createRemoteJWKSet, type JWTVerifyGetKey } from "jose";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { authIdentities, users } from "../db/schema.js";
import { unauthorized } from "../errors.js";

export const appleKeys: JWTVerifyGetKey = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
export const googleKeys: JWTVerifyGetKey = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export interface VerifiedIdentity {
  provider: "apple" | "google" | "email";
  subject: string;
  email: string | null;
}

export async function verifyApple(token: string, nonce: string, opts: { audience: string; keys: JWTVerifyGetKey }): Promise<VerifiedIdentity> {
  const { payload } = await jwtVerify(token, opts.keys, { issuer: "https://appleid.apple.com", audience: opts.audience, algorithms: ["RS256"] }).catch(() => {
    throw unauthorized("invalid Apple identity token");
  });
  // Apple echoes the nonce the app sent, either as-is or SHA-256 hex encoded (the app may hash it).
  const hashed = createHash("sha256").update(nonce).digest("hex");
  if (payload.nonce !== nonce && payload.nonce !== hashed) throw unauthorized("nonce mismatch");
  return { provider: "apple", subject: String(payload.sub), email: typeof payload.email === "string" ? payload.email.toLowerCase() : null };
}

export async function verifyGoogle(token: string, opts: { audiences: string[]; keys: JWTVerifyGetKey }): Promise<VerifiedIdentity> {
  const { payload } = await jwtVerify(token, opts.keys, { issuer: ["https://accounts.google.com", "accounts.google.com"], audience: opts.audiences, algorithms: ["RS256"] }).catch(() => {
    throw unauthorized("invalid Google ID token");
  });
  if (payload.email_verified === false) throw unauthorized("Google email is not verified");
  return { provider: "google", subject: String(payload.sub), email: typeof payload.email === "string" ? payload.email.toLowerCase() : null };
}

/** Finds the user for an identity, or creates one. Links a verified email to an existing account with the same address. */
export async function findOrCreateUser(db: Db, identity: VerifiedIdentity): Promise<string> {
  const [existing] = await db
    .select({ userId: authIdentities.userId })
    .from(authIdentities)
    .where(and(eq(authIdentities.provider, identity.provider), eq(authIdentities.providerSubject, identity.subject)))
    .limit(1);
  if (existing) return existing.userId;

  return db.transaction(async (tx) => {
    let userId: string | undefined;
    if (identity.email) {
      const [byEmail] = await tx.select({ id: users.id, deletedAt: users.deletedAt }).from(users).where(eq(users.email, identity.email)).limit(1);
      if (byEmail && !byEmail.deletedAt) userId = byEmail.id;
    }
    if (!userId) {
      const [created] = await tx.insert(users).values({ email: identity.email }).returning({ id: users.id });
      userId = created.id;
    }
    await tx.insert(authIdentities).values({ userId, provider: identity.provider, providerSubject: identity.subject }).onConflictDoNothing();
    return userId;
  });
}

import type { FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import type { Deps } from "./deps.js";
import { users } from "./db/schema.js";
import { enforceRateLimit } from "./http.js";
import { verifyAccess } from "./auth/tokens.js";
import { unauthorized } from "./errors.js";

export interface Principal {
  id: string;
  iat: number;
}

/** Verifies the bearer token, checks the account is live, and applies the per-user rate limit. */
export function makeAuth(deps: Deps) {
  return async (req: FastifyRequest): Promise<Principal> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) throw unauthorized();
    const { sub, iat } = await verifyAccess(deps.keys, header.slice(7));
    const [user] = await deps.db.select({ id: users.id, deletedAt: users.deletedAt }).from(users).where(eq(users.id, sub)).limit(1);
    if (!user || user.deletedAt) throw unauthorized("account not found");
    const write = req.method !== "GET" && req.method !== "HEAD";
    await enforceRateLimit(deps.kv, `user:${sub}:${write ? "w" : "r"}`, write ? 60 : 300, 60, deps.cfg.ENABLE_RATE_LIMIT);
    return { id: sub, iat };
  };
}

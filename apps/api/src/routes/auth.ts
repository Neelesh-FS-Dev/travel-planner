import type { FastifyInstance } from "fastify";
import { eq, and } from "drizzle-orm";
import { appleSignIn, googleSignIn, magicLinkRequest, magicLinkVerify, refreshBody } from "@travel/contract";
import type { Deps } from "../deps.js";
import { parse, enforceRateLimit } from "../http.js";
import { issueSession, revokeFamily, rotateRefresh } from "../auth/tokens.js";
import { findOrCreateUser, verifyApple, verifyGoogle } from "../auth/identity.js";
import { createMagicLink, consumeMagicLink } from "../auth/magic-link.js";
import { users } from "../db/schema.js";

export function registerAuthRoutes(app: FastifyInstance, deps: Deps) {
  const limitIp = (req: { ip: string }, scope: string, limit: number) =>
    enforceRateLimit(deps.kv, `ip:${scope}:${req.ip}`, limit, 60, deps.cfg.ENABLE_RATE_LIMIT);

  const finish = async (userId: string, fullName?: string) => {
    if (fullName) {
      await deps.db
        .update(users)
        .set({ displayName: fullName, updatedAt: new Date() })
        .where(and(eq(users.id, userId), eq(users.displayName, "")));
    }
    return issueSession(deps.db, deps.keys, userId);
  };

  app.post("/v1/auth/apple", async (req) => {
    await limitIp(req, "auth", 20);
    const body = parse(appleSignIn, req.body);
    const identity = await verifyApple(body.identityToken, body.nonce, { audience: deps.cfg.APPLE_CLIENT_ID, keys: deps.appleKeys });
    return finish(await findOrCreateUser(deps.db, identity), body.fullName);
  });

  app.post("/v1/auth/google", async (req) => {
    await limitIp(req, "auth", 20);
    const body = parse(googleSignIn, req.body);
    const audiences = deps.cfg.GOOGLE_CLIENT_IDS.split(",").map((s) => s.trim()).filter(Boolean);
    const identity = await verifyGoogle(body.idToken, { audiences, keys: deps.googleKeys });
    return finish(await findOrCreateUser(deps.db, identity));
  });

  app.post("/v1/auth/magic-link", async (req, reply) => {
    await limitIp(req, "magic", 20);
    const body = parse(magicLinkRequest, req.body);
    await enforceRateLimit(deps.kv, `magic:${body.email}`, 5, 3600, deps.cfg.ENABLE_RATE_LIMIT);
    await createMagicLink(deps.db, deps.mailer, deps.cfg.MAGIC_LINK_BASE, body.email);
    return reply.code(202).send();
  });

  app.post("/v1/auth/magic-link/verify", async (req) => {
    await limitIp(req, "auth", 20);
    const body = parse(magicLinkVerify, req.body);
    const email = await consumeMagicLink(deps.db, body.token);
    const userId = await findOrCreateUser(deps.db, { provider: "email", subject: email, email });
    return finish(userId);
  });

  app.post("/v1/auth/refresh", async (req) => {
    await limitIp(req, "auth", 60);
    const body = parse(refreshBody, req.body);
    return rotateRefresh(deps.db, deps.keys, body.refreshToken);
  });

  app.post("/v1/auth/logout", async (req, reply) => {
    const body = parse(refreshBody, req.body);
    await revokeFamily(deps.db, body.refreshToken);
    return reply.code(204).send();
  });
}

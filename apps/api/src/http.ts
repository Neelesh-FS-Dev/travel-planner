import { createHash } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { AppError, badRequest } from "./errors.js";
import type { KV } from "./kv.js";
import type { Db } from "./db/client.js";
import { idempotencyKeys } from "./db/schema.js";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Parses with a Zod schema; failures become 422 with per-field issues. */
export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const res = schema.safeParse(data ?? {});
  if (!res.success) {
    throw badRequest(
      "request validation failed",
      res.error.issues.map((i) => ({ path: i.path.join(".") || "(root)", code: i.message })),
    );
  }
  return res.data;
}

/** Fixed-window rate limit. Throws 429 with Retry-After when the window is exhausted. */
export async function enforceRateLimit(kv: KV, scope: string, limit: number, windowSeconds: number, enabled = true) {
  if (!enabled) return;
  const bucket = Math.floor(Date.now() / 1000 / windowSeconds);
  const count = await kv.incr(`rl:${scope}:${bucket}`, windowSeconds + 1);
  if (count > limit) {
    const err = new AppError(429, "rate_limited", "too many requests");
    err.retryAfter = windowSeconds - (Math.floor(Date.now() / 1000) % windowSeconds);
    throw err;
  }
}

/** Reads and validates the Idempotency-Key header. */
export function idempotencyKey(req: FastifyRequest): string {
  const raw = req.headers["idempotency-key"];
  if (typeof raw !== "string" || !/^[0-9a-f-]{36}$/i.test(raw)) {
    throw badRequest("Idempotency-Key header (UUID) is required", [{ path: "header.idempotency-key", code: "required" }]);
  }
  return raw.toLowerCase();
}

/**
 * Runs `run` once per (user, key). A repeat with the same body replays the stored response;
 * the same key with a different body is rejected, so a key cannot be reused for another request.
 */
export async function withIdempotency(
  db: Db,
  userId: string,
  key: string,
  fingerprint: unknown,
  run: () => Promise<{ status: number; body: unknown }>,
): Promise<{ status: number; body: unknown; replayed: boolean }> {
  const requestHash = sha256(JSON.stringify(fingerprint ?? null));
  const [prev] = await db
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)))
    .limit(1);
  if (prev) {
    if (prev.requestHash !== requestHash) {
      throw new AppError(422, "idempotency_key_reused", "Idempotency-Key was used with a different request");
    }
    return { status: prev.statusCode, body: prev.response, replayed: true };
  }
  const result = await run();
  if (result.status < 500) {
    await db
      .insert(idempotencyKeys)
      .values({ userId, key, requestHash, statusCode: result.status, response: result.body as object })
      .onConflictDoNothing();
  }
  return { ...result, replayed: false };
}

export function send(reply: FastifyReply, result: { status: number; body: unknown }) {
  return reply.code(result.status).send(result.body);
}

export type Handler<T> = (req: FastifyRequest, reply: FastifyReply) => Promise<T>;

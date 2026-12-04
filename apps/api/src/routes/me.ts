import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { userPatch } from "@travel/contract";
import type { Deps } from "../deps.js";
import { users, refreshTokens } from "../db/schema.js";
import { makeAuth } from "../auth-guard.js";
import { FRESH_AUTH_SECONDS, presentUser } from "../auth/tokens.js";
import { parse, idempotencyKey, withIdempotency, send } from "../http.js";
import { DELETION_DELAY_MS, loadJob, publicJob, saveJob, type JobRecord } from "../jobs/handlers.js";
import { forbidden, notFound, unauthorized } from "../errors.js";

export function registerMeRoutes(app: FastifyInstance, deps: Deps) {
  const auth = makeAuth(deps);

  app.get("/v1/me", async (req) => {
    const me = await auth(req);
    const [u] = await deps.db.select().from(users).where(and(eq(users.id, me.id), isNull(users.deletedAt))).limit(1);
    if (!u) throw unauthorized();
    return presentUser(u);
  });

  app.patch("/v1/me", async (req) => {
    const me = await auth(req);
    const body = parse(userPatch, req.body);
    const set: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (body.displayName !== undefined) set.displayName = body.displayName;
    if (body.locale !== undefined) set.locale = body.locale;
    if (body.units !== undefined) set.units = body.units;
    if (body.currency !== undefined) set.currency = body.currency;
    if (body.notificationsOptIn !== undefined) set.notificationsOptIn = body.notificationsOptIn;
    const [u] = await deps.db.update(users).set(set).where(and(eq(users.id, me.id), isNull(users.deletedAt))).returning();
    if (!u) throw unauthorized();
    return presentUser(u);
  });

  app.post("/v1/me/export", async (req, reply) => {
    const me = await auth(req);
    const key = idempotencyKey(req);
    const result = await withIdempotency(deps.db, me.id, key, null, async () => {
      const jobId = randomUUID();
      const rec: JobRecord = { id: jobId, kind: "export", userId: me.id, status: "queued" };
      await saveJob(deps.kv, rec);
      await deps.jobs.enqueue("export", { jobId, userId: me.id });
      const latest = (await loadJob(deps.kv, jobId)) ?? rec;
      return { status: 202, body: publicJob(latest) };
    });
    return send(reply, result);
  });

  app.get<{ Params: { jobId: string } }>("/v1/me/export/:jobId", async (req) => {
    const me = await auth(req);
    const rec = await loadJob(deps.kv, req.params.jobId);
    if (!rec || rec.userId !== me.id || rec.kind !== "export") throw notFound("export job");
    return publicJob(rec);
  });

  // Signed download link. The token is random and stored only in the job record; it is valid until the bundle expires.
  app.get<{ Params: { jobId: string }; Querystring: { token?: string } }>("/v1/me/export/:jobId/download", async (req, reply) => {
    const rec = await loadJob(deps.kv, req.params.jobId);
    const token = req.query.token ?? "";
    if (!rec?.downloadToken || rec.status !== "ready" || token.length !== rec.downloadToken.length || token !== rec.downloadToken) {
      throw notFound("export");
    }
    const bundle = await deps.kv.get(`export:${rec.id}`);
    if (!bundle) throw notFound("export");
    return reply
      .type("application/json")
      .header("content-disposition", `attachment; filename="travel-planner-export-${rec.id}.json"`)
      .header("cache-control", "no-store")
      .send(bundle);
  });

  app.post("/v1/me/deletion", async (req, reply) => {
    const me = await auth(req);
    // Destructive actions need a recent sign-in: the access token must be younger than five minutes.
    if (Date.now() / 1000 - me.iat > FRESH_AUTH_SECONDS) throw forbidden("recent sign-in required to delete the account");
    const key = idempotencyKey(req);
    const result = await withIdempotency(deps.db, me.id, key, null, async () => {
      await deps.db.transaction(async (tx) => {
        await tx.update(users).set({ deletedAt: new Date(), displayName: "", email: null, updatedAt: new Date() }).where(and(eq(users.id, me.id), isNull(users.deletedAt)));
        await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, me.id), isNull(refreshTokens.revokedAt)));
      });
      const jobId = randomUUID();
      const scheduledFor = new Date(Date.now() + DELETION_DELAY_MS).toISOString();
      const rec: JobRecord = { id: jobId, kind: "account_deletion", userId: me.id, status: "scheduled", scheduledFor };
      await saveJob(deps.kv, rec, Math.ceil(DELETION_DELAY_MS / 1000) + 86_400);
      await deps.jobs.enqueue("hard_delete", { userId: me.id }, { delayMs: DELETION_DELAY_MS });
      return { status: 202, body: publicJob(rec) };
    });
    return send(reply, result);
  });
}

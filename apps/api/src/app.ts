import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { randomUUID } from "node:crypto";
import type { Deps } from "./deps.js";
import { registerErrorHandling, registerMetrics, registerSecurityHeaders } from "./plugins.js";
import { enforceRateLimit } from "./http.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerMeRoutes } from "./routes/me.js";
import { registerPlaceRoutes } from "./routes/places.js";
import { registerTripRoutes } from "./routes/trips.js";
import { registerMiscRoutes } from "./routes/misc.js";

export interface BuildOptions {
  logger?: boolean | { level: string };
  /** Receives every registered route (used by the OpenAPI contract test). */
  onRoute?: (method: string, url: string) => void;
}

export async function buildApp(deps: Deps, opts: BuildOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? { level: deps.cfg.LOG_LEVEL, redact: ["req.headers.authorization", "req.headers.cookie"] },
    genReqId: (req) => {
      const inbound = req.headers["x-request-id"];
      return typeof inbound === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(inbound) ? inbound : randomUUID();
    },
    bodyLimit: 256 * 1024,
    trustProxy: deps.cfg.TRUST_PROXY,
  });

  if (opts.onRoute) {
    const collect = opts.onRoute;
    app.addHook("onRoute", (r) => {
      const methods = Array.isArray(r.method) ? r.method : [r.method];
      for (const m of methods) if (m !== "HEAD") collect(m, r.url);
    });
  }

  app.addHook("onRequest", async (req, reply) => {
    reply.header("X-Request-Id", req.id);
    await enforceRateLimit(deps.kv, `ip:all:${req.ip}`, 600, 60, deps.cfg.ENABLE_RATE_LIMIT);
  });

  const origins = deps.cfg.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
  await app.register(cors, { origin: origins.length ? origins : false, credentials: false, maxAge: 600 });

  registerSecurityHeaders(app);
  registerErrorHandling(app);
  registerMetrics(app);

  registerMiscRoutes(app, deps);
  registerAuthRoutes(app, deps);
  registerMeRoutes(app, deps);
  registerPlaceRoutes(app, deps);
  registerTripRoutes(app, deps);

  app.addHook("onClose", async () => {
    await deps.jobs.close();
  });
  return app;
}

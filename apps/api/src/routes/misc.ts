import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import type { KV } from "../kv.js";
import { sharedTripView } from "../services/sharing.js";
import { flightsQuery, fxQuery, hotelsQuery, routeQuery, uuid } from "@travel/contract";
import { z } from "zod";
import type { Deps } from "../deps.js";
import { makeAuth } from "../auth-guard.js";
import { cached, TTL } from "../cache.js";
import { enforceRateLimit, parse } from "../http.js";
import { getOwnedTrip } from "../services/trips.js";
import { daysBetween } from "../domain/dates.js";
import { todayIso } from "../domain/dates.js";
import { providerNotConfigured } from "../errors.js";
import type { LatLng, TravelMode } from "../providers/types.js";

// Readiness: database and key-value store both answer. Liveness (/healthz) checks nothing else.
async function ready(db: Db, kv: KV): Promise<boolean> {
  try {
    await db.execute(sql`select 1`);
    await kv.get("readiness-probe");
    return true;
  } catch {
    return false;
  }
}

export function registerMiscRoutes(app: FastifyInstance, deps: Deps) {
  const auth = makeAuth(deps);

  app.get("/healthz", async () => ({ status: "ok" }));

  app.get("/readyz", async (_req, reply) => {
    const ok = await ready(deps.db, deps.kv);
    return reply.code(ok ? 200 : 503).send({ status: ok ? "ready" : "unavailable" });
  });

  app.get("/v1/trips/:tripId/weather", async (req) => {
    const me = await auth(req);
    const { tripId } = parse(z.object({ tripId: uuid }), req.params);
    const row = await getOwnedTrip(deps.db, me.id, tripId);
    const dest = row.destination as { location: LatLng };
    const dates = daysBetween(row.startDate, row.endDate);
    const today = todayIso();
    const key = `${dest.location.lat.toFixed(2)},${dest.location.lng.toFixed(2)}:${today}:${row.startDate}:${row.endDate}`;
    const res = await cached(deps.kv, TTL.weather, key, () => deps.providers.weather.daily(dest.location, dates, today));
    return { data: res.data.days, fetchedAt: res.fetchedAt, stale: res.stale, attribution: res.data.attribution };
  });

  app.get("/v1/money/rates", async (req) => {
    await auth(req);
    const q = parse(fxQuery, req.query);
    const res = await cached(deps.kv, TTL.fx, q.base, () => deps.providers.fx.rates(q.base));
    return { base: q.base, rates: res.data.rates, asOf: res.data.asOf, fetchedAt: res.fetchedAt, stale: res.stale, indicative: true };
  });

  app.get("/v1/routes", async (req) => {
    await auth(req);
    const q = parse(routeQuery, req.query);
    const from = parsePoint(q.from);
    const to = parsePoint(q.to);
    // Time bucket: transit times matter by hour, walking and driving barely do.
    const bucket = q.departAt ? q.departAt.slice(0, 13) : "-";
    const key = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}>${to.lat.toFixed(4)},${to.lng.toFixed(4)}:${q.mode}:${q.mode === "transit" ? bucket : "-"}`;
    const res = await cached(deps.kv, TTL.route, key, () => deps.providers.routes.route(from, to, q.mode as TravelMode, q.departAt));
    return { ...res.data, fetchedAt: res.fetchedAt, stale: res.stale };
  });

  app.get("/v1/offers/flights", async (req) => {
    await auth(req);
    parse(flightsQuery, req.query);
    throw providerNotConfigured("flight");
  });

  app.get("/v1/offers/hotels", async (req) => {
    await auth(req);
    parse(hotelsQuery, req.query);
    throw providerNotConfigured("hotel");
  });

  app.get<{ Params: { token: string } }>("/v1/shared/:token", async (req) => {
    await enforceRateLimit(deps.kv, `ip:shared:${req.ip}`, 60, 60, deps.cfg.ENABLE_RATE_LIMIT);
    return sharedTripView(deps.db, req.params.token);
  });
}

function parsePoint(s: string): LatLng {
  const [lat, lng] = s.split(",").map(Number);
  return { lat, lng };
}

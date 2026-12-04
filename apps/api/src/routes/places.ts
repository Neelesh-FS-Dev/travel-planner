import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { placesAutocompleteQuery, placesSearchQuery } from "@travel/contract";
import type { Deps } from "../deps.js";
import { makeAuth } from "../auth-guard.js";
import { badRequest, notFound } from "../errors.js";
import { parse } from "../http.js";
import { cached, TTL } from "../cache.js";

const detailsParams = z.object({ provider: z.string(), providerPlaceId: z.string().min(1).max(256) });
const photoQuery = z.object({ provider: z.enum(["google", "osm"]), ref: z.string().min(1).max(256) }).strict();

export function registerPlaceRoutes(app: FastifyInstance, deps: Deps) {
  const auth = makeAuth(deps);
  const places = deps.providers.places;
  const ensureEnabled = (provider: string) => {
    if (provider !== places.id) throw badRequest("place provider is not enabled", [{ path: "provider", code: "not_enabled" }]);
  };

  app.get("/v1/places/autocomplete", async (req) => {
    await auth(req);
    const q = parse(placesAutocompleteQuery, req.query);
    // Coarse location keeps the cache useful without leaking precise positions into the cache key.
    const center = q.lat !== undefined && q.lng !== undefined ? { lat: q.lat, lng: q.lng } : undefined;
    const loc = center ? `${center.lat.toFixed(2)},${center.lng.toFixed(2)}` : "-";
    const key = `${places.id}:${q.q.trim().toLowerCase()}:${q.lang ?? "en"}:${loc}`;
    const res = await cached(deps.kv, TTL.autocomplete, key, () => places.autocomplete(q.q, q.sessionToken, { center, lang: q.lang }));
    return { data: res.data, fetchedAt: res.fetchedAt, stale: res.stale };
  });

  app.get("/v1/places/search", async (req) => {
    await auth(req);
    const q = parse(placesSearchQuery, req.query);
    const params = {
      q: q.q,
      center: { lat: q.lat, lng: q.lng },
      radiusM: q.radiusM,
      category: q.category,
      openNow: q.openNow === undefined ? undefined : q.openNow === "true",
      minRating: q.minRating,
      limit: q.limit,
    };
    const key = JSON.stringify(params);
    const res = await cached(deps.kv, TTL.placeSearch, key, () => places.search({ ...params, cursor: undefined }));
    return { data: res.data.items, nextCursor: res.data.nextCursor, stale: res.stale };
  });

  // Photo proxy. The provider key is added on the server; the app authenticates with its own access token.
  app.get("/v1/places/photo", async (req, reply) => {
    await auth(req);
    const q = parse(photoQuery, req.query);
    ensureEnabled(q.provider);
    if (!places.photo) throw notFound("photo");
    const photo = await places.photo(q.ref);
    return reply.header("cache-control", "private, max-age=3600").type(photo.contentType).send(Buffer.from(photo.body));
  });

  app.get<{ Params: { provider: string; providerPlaceId: string } }>("/v1/places/:provider/:providerPlaceId", async (req) => {
    await auth(req);
    const { provider, providerPlaceId } = parse(detailsParams, req.params);
    ensureEnabled(provider);
    const lang = (req.query as { lang?: string }).lang;
    const res = await cached(deps.kv, TTL.placeDetails, `${provider}:${providerPlaceId}:${lang ?? "en"}`, () => places.details(providerPlaceId, { lang }));
    return { ...res.data, fetchedAt: res.fetchedAt, stale: res.stale };
  });
}

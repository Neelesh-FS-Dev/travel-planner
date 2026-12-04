import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { itemPatch, packingCreate, syncBatch, tripCreate, tripPatch, uuid, itemCreate, shareLinkCreate, exportQuery } from "@travel/contract";
import type { Deps } from "../deps.js";
import { makeAuth } from "../auth-guard.js";
import { AppError, badRequest, notFound } from "../errors.js";
import { idempotencyKey, parse, send, withIdempotency } from "../http.js";
import { cached, TTL } from "../cache.js";
import { presentItem, type Item } from "../domain/trip-view.js";
import { todayIso } from "../domain/dates.js";
import { createItem, deleteItem, patchItem, type ItemResult } from "../services/items.js";
import { applySyncOps } from "../services/sync.js";
import { listPacking, packingDecide } from "../services/packing.js";
import { createShareLink, revokeShareLink } from "../services/sharing.js";
import { tripIcs, tripPdf } from "../services/export.js";
import { createTrip, getOwnedTrip, listTrips, loadTripView, parseIfMatch, softDeleteTrip, tripEtag, updateTrip } from "../services/trips.js";
import { items, days } from "../db/schema.js";
import { and, asc, eq, gt, or } from "drizzle-orm";
import type { PlaceDetail } from "../providers/types.js";

const tripIdParam = z.object({ tripId: uuid });
const listQuery = z.object({
  status: z.enum(["upcoming", "past", "all"]).default("upcoming"),
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export function registerTripRoutes(app: FastifyInstance, deps: Deps) {
  const auth = makeAuth(deps);
  const trip = async (req: FastifyRequest) => {
    const me = await auth(req);
    const { tripId } = parse(tripIdParam, req.params);
    return { me, row: await getOwnedTrip(deps.db, me.id, tripId) };
  };

  app.get("/v1/trips", async (req) => {
    const me = await auth(req);
    const q = parse(listQuery, req.query);
    return listTrips(deps.db, me.id, { status: q.status, today: todayIso(), cursor: q.cursor, limit: q.limit });
  });

  app.post("/v1/trips", async (req, reply) => {
    const me = await auth(req);
    const key = idempotencyKey(req);
    const body = parse(tripCreate, req.body);
    if (body.destination.provider !== deps.providers.places.id) {
      throw badRequest("destination provider is not enabled", [{ path: "destination.provider", code: "not_enabled" }]);
    }
    const result = await withIdempotency(deps.db, me.id, key, body, async () => {
      const place = await cached(deps.kv, TTL.placeDetails, `${body.destination.provider}:${body.destination.providerPlaceId}`, () =>
        deps.providers.places.details(body.destination.providerPlaceId, {}),
      );
      const row = await createTrip(deps.db, me.id, body, place.data as PlaceDetail);
      return { status: 201, body: await loadTripView(deps.db, row) };
    });
    return send(reply, result);
  });

  app.get("/v1/trips/:tripId", async (req, reply) => {
    const { row } = await trip(req);
    const view = await loadTripView(deps.db, row);
    return reply.header("ETag", tripEtag(row.version)).send(view);
  });

  app.patch("/v1/trips/:tripId", async (req, reply) => {
    const { row } = await trip(req);
    const expected = parseIfMatch(req.headers["if-match"]);
    const patch = parse(tripPatch, req.body);
    const updated = await updateTrip(deps.db, row, patch, expected);
    return reply.header("ETag", tripEtag(updated.version)).send(await loadTripView(deps.db, updated));
  });

  app.delete("/v1/trips/:tripId", async (req, reply) => {
    const { row } = await trip(req);
    await softDeleteTrip(deps.db, row, parseIfMatch(req.headers["if-match"]));
    return reply.code(204).send();
  });

  app.post("/v1/trips/:tripId/items", async (req, reply) => {
    const { me, row } = await trip(req);
    const key = idempotencyKey(req);
    const body = parse(itemCreate, req.body);
    const result = await withIdempotency(deps.db, me.id, key, body, async () => {
      const { item, created } = await createItem(deps.db, row, body);
      return { status: created ? 201 : 200, body: item };
    });
    return send(reply, result);
  });

  app.patch("/v1/trips/:tripId/items/:itemId", async (req, reply) => {
    const { row } = await trip(req);
    const { itemId } = parse(z.object({ itemId: uuid }), req.params);
    const patch = parse(itemPatch, req.body);
    return itemReply(reply, await patchItem(deps.db, row, itemId, patch));
  });

  app.delete("/v1/trips/:tripId/items/:itemId", async (req, reply) => {
    const { row } = await trip(req);
    const { itemId } = parse(z.object({ itemId: uuid }), req.params);
    parse(z.object({ baseVersion: z.coerce.number().int().min(0) }), req.query);
    const r = await deleteItem(deps.db, row, itemId);
    if (r.kind === "applied") return reply.code(204).send();
    if (r.kind === "noop" || r.kind === "gone") throw new AppError(410, "gone", "item was already deleted");
    throw notFound("item");
  });

  app.post("/v1/trips/:tripId/sync", async (req, reply) => {
    const { me, row } = await trip(req);
    const batch = parse(syncBatch, req.body);
    return reply.send(await applySyncOps(deps.db, me.id, row, batch.ops));
  });

  app.get("/v1/trips/:tripId/changes", async (req, reply) => {
    const { row } = await trip(req);
    const q = parse(z.object({ since: z.string().max(512).optional(), limit: z.coerce.number().int().min(1).max(500).default(200) }), req.query);
    const cur = decodeChangeCursor(q.since);
    const rows = await deps.db
      .select()
      .from(items)
      .where(and(eq(items.tripId, row.id), or(gt(items.updatedAt, new Date(cur.t)), and(eq(items.updatedAt, new Date(cur.t)), gt(items.id, cur.id)))))
      .orderBy(asc(items.updatedAt), asc(items.id))
      .limit(q.limit + 1);
    const page = rows.slice(0, q.limit);
    const dayRows = await deps.db.select().from(days).where(eq(days.tripId, row.id)).orderBy(asc(days.date));
    const last = page[page.length - 1];
    return reply.send({
      days: dayRows.map((d) => ({ id: d.id, date: d.date, note: d.note, version: d.version })),
      items: page.map((r) => presentItem(r as unknown as Item)),
      cursor: last ? encodeChangeCursor(last.updatedAt, last.id) : q.since ?? encodeChangeCursor(new Date(0), "00000000-0000-0000-0000-000000000000"),
      hasMore: rows.length > q.limit,
    });
  });

  app.get("/v1/trips/:tripId/packing", async (req, reply) => {
    const { row } = await trip(req);
    return reply.send({ data: await listPacking(deps.db, row.id) });
  });

  app.post("/v1/trips/:tripId/packing", async (req, reply) => {
    const { me, row } = await trip(req);
    const key = idempotencyKey(req);
    const body = parse(packingCreate, req.body);
    const result = await withIdempotency(deps.db, me.id, key, body, async () => {
      const r = await packingDecide.create(deps.db, row.id, body);
      return { status: r.kind === "applied" ? 201 : 200, body: r.kind === "applied" || r.kind === "noop" ? r.item : {} };
    });
    return send(reply, result);
  });

  app.post("/v1/trips/:tripId/share-links", async (req, reply) => {
    const { me, row } = await trip(req);
    const key = idempotencyKey(req);
    const body = parse(shareLinkCreate, req.body);
    const result = await withIdempotency(deps.db, me.id, key, body, async () => ({
      status: 201,
      body: await createShareLink(deps.db, row, body.expiresInDays, deps.cfg.PUBLIC_BASE_URL),
    }));
    return send(reply, result);
  });

  app.delete("/v1/trips/:tripId/share-links/:linkId", async (req, reply) => {
    const { row } = await trip(req);
    const { linkId } = parse(z.object({ linkId: uuid }), req.params);
    await revokeShareLink(deps.db, row, linkId);
    return reply.code(204).send();
  });

  app.get("/v1/trips/:tripId/export", async (req, reply) => {
    const { row } = await trip(req);
    const q = parse(exportQuery, req.query);
    const name = row.title.replace(/[^A-Za-z0-9 _-]/g, "").trim() || "trip";
    if (q.format === "ics") {
      return reply.type("text/calendar; charset=utf-8").header("content-disposition", `attachment; filename="${name}.ics"`).send(await tripIcs(deps.db, row));
    }
    return reply.type("application/pdf").header("content-disposition", `attachment; filename="${name}.pdf"`).send(await tripPdf(deps.db, row));
  });
}

function itemReply(reply: FastifyReply, r: ItemResult) {
  switch (r.kind) {
    case "applied":
      return reply.code(200).send(r.item);
    case "conflict":
      return reply.code(409).type("application/problem+json").send({
        type: "https://travel.example/problems/conflict",
        title: "Conflict",
        status: 409,
        detail: "item changed since you read it",
        instance: reply.request.url.split("?")[0],
        requestId: reply.request.id,
        current: r.item,
      });
    case "gone":
      throw new AppError(410, "gone", "item was deleted");
    case "missing":
      throw notFound("item");
    case "noop":
      return reply.code(200).send(r.item);
  }
}

// Changes cursor: base64url JSON of the last (updatedAt, id) seen.
function encodeChangeCursor(t: Date, id: string) {
  return Buffer.from(JSON.stringify({ t: t.toISOString(), id })).toString("base64url");
}
function decodeChangeCursor(c: string | undefined): { t: string; id: string } {
  if (!c) return { t: new Date(0).toISOString(), id: "00000000-0000-0000-0000-000000000000" };
  try {
    const v = JSON.parse(Buffer.from(c, "base64url").toString("utf8")) as { t: string; id: string };
    if (Number.isNaN(Date.parse(v.t))) throw new Error();
    return v;
  } catch {
    throw badRequest("invalid cursor", [{ path: "since", code: "invalid" }]);
  }
}

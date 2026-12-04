import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { shareLinks, trips } from "../db/schema.js";
import { sha256 } from "../http.js";
import { notFound } from "../errors.js";
import { loadTripView, type TripRow } from "./trips.js";

export async function createShareLink(db: Db, trip: TripRow, expiresInDays: number, publicBase: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + expiresInDays * 86_400_000);
  const id = randomUUID();
  await db.insert(shareLinks).values({ id, tripId: trip.id, tokenHash: sha256(token), expiresAt });
  return { id, url: `${publicBase}/shared/${token}`, token, expiresAt: expiresAt.toISOString() };
}

export async function revokeShareLink(db: Db, trip: TripRow, linkId: string): Promise<void> {
  const [row] = await db
    .update(shareLinks)
    .set({ revokedAt: new Date() })
    .where(and(eq(shareLinks.id, linkId), eq(shareLinks.tripId, trip.id), isNull(shareLinks.revokedAt)))
    .returning({ id: shareLinks.id });
  if (!row) {
    // Already revoked or not this trip's link: treat as success only when it exists for this trip.
    const [exists] = await db.select({ id: shareLinks.id }).from(shareLinks).where(and(eq(shareLinks.id, linkId), eq(shareLinks.tripId, trip.id))).limit(1);
    if (!exists) throw notFound("share link");
  }
}

/** Read-only view for a valid token. Unknown, expired, revoked and deleted-trip links all return 404. */
export async function sharedTripView(db: Db, token: string) {
  const [row] = await db
    .select({ trip: trips })
    .from(shareLinks)
    .innerJoin(trips, eq(trips.id, shareLinks.tripId))
    .where(and(eq(shareLinks.tokenHash, sha256(token)), isNull(shareLinks.revokedAt), gt(shareLinks.expiresAt, new Date()), isNull(trips.deletedAt)))
    .limit(1);
  if (!row) throw notFound("shared trip");
  const view = await loadTripView(db, row.trip);
  // Owner-only fields are not exposed on shared views.
  const { preferences: _p, budget: _b, ...publicView } = view;
  return publicView;
}

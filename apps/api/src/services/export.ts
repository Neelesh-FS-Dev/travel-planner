import PDFDocument from "pdfkit";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { days, items, trips, users } from "../db/schema.js";
import { toIcs, itemTitle } from "../domain/ics.js";
import type { Item } from "../domain/trip-view.js";
import { presentUser } from "../auth/tokens.js";
import { loadTripView, type TripRow } from "./trips.js";
import { listPacking } from "./packing.js";

export async function tripIcs(db: Db, trip: TripRow): Promise<string> {
  const dayRows = await db.select().from(days).where(eq(days.tripId, trip.id));
  const itemRows = await db.select().from(items).where(and(eq(items.tripId, trip.id), isNull(items.deletedAt)));
  const dayDates = new Map(dayRows.map((d) => [d.id, d.date]));
  return toIcs({ tripTitle: trip.title, dayDates, items: itemRows as unknown as Item[], now: new Date() });
}

export async function tripPdf(db: Db, trip: TripRow): Promise<Buffer> {
  const view = await loadTripView(db, trip);
  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: view.title, Creator: "Travel Planner" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const dest = view.destination as { name?: string };
  doc.font("Helvetica-Bold").fontSize(22).text(view.title);
  doc.font("Helvetica").fontSize(12).text(`${dest.name ?? ""}  ·  ${view.startDate} to ${view.endDate}`);
  doc.moveDown();

  const dayById = new Map(view.days.map((d) => [d.id, d]));
  const byDay = new Map<string | null, typeof view.items>();
  for (const it of view.items) {
    const key = it.dayId && dayById.has(it.dayId) ? it.dayId : null;
    byDay.set(key, [...(byDay.get(key) ?? []), it]);
  }
  for (const d of view.days) {
    doc.font("Helvetica-Bold").fontSize(13).text(d.date);
    const list = byDay.get(d.id) ?? [];
    if (list.length === 0) doc.font("Helvetica").fontSize(11).fillColor("#4B5563").text("Nothing planned").fillColor("#000000");
    for (const it of list) {
      const time = it.startTime ? `${it.startTime}  ` : "";
      doc.font("Helvetica").fontSize(11).text(`${time}${itemTitle(it as unknown as Item)}`);
    }
    doc.moveDown(0.5);
  }
  const unscheduled = byDay.get(null) ?? [];
  if (unscheduled.length) {
    doc.font("Helvetica-Bold").fontSize(13).text("Unscheduled");
    for (const it of unscheduled) doc.font("Helvetica").fontSize(11).text(itemTitle(it as unknown as Item));
  }
  doc.end();
  return done;
}

/** Everything the account holds, for the data-export job. */
export async function userExport(db: Db, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const tripRows = await db.select().from(trips).where(eq(trips.ownerId, userId)).orderBy(asc(trips.startDate));
  const tripViews = [];
  for (const t of tripRows) {
    const view = await loadTripView(db, t);
    const packing = await listPacking(db, t.id);
    tripViews.push({ ...view, deleted: t.deletedAt !== null, packing });
  }
  return {
    exportedAt: new Date().toISOString(),
    user: user ? presentUser(user) : null,
    trips: tripViews,
  };
}


// Shared request schemas for the API and the mobile app.
// The API validates every input with these; the app uses the inferred types.
import { z } from "zod";

export const uuid = z.string().uuid();
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "invalid date");
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:MM");
export const currency = z.string().regex(/^[A-Z]{3}$/);
export const position = z.string().min(1).max(64).regex(/^[0-9A-Za-z]+$/);

export const MAX_TRIP_DAYS = 365;
export const MAX_SYNC_OPS = 50;

export const money = z.object({ amount: z.number().int().min(0), currency });
export const travelers = z.object({
  adults: z.number().int().min(1).max(9),
  children: z.number().int().min(0).max(9),
});
export const preferences = z
  .object({
    pace: z.enum(["relaxed", "balanced", "packed"]).optional(),
    interests: z
      .array(z.enum(["food", "sights", "outdoors", "shopping", "nightlife", "museums", "culture", "beaches"]))
      .max(10)
      .optional(),
    dietary: z.array(z.string().max(40)).max(5).optional(),
    accessibility: z.array(z.enum(["step_free", "quiet", "seating"])).max(5).optional(),
  })
  .strict();

export const providerName = z.enum(["google", "osm"]);

function checkRange(v: { startDate?: string; endDate?: string }, ctx: z.RefinementCtx) {
  if (!v.startDate || !v.endDate) return;
  const days = (Date.parse(v.endDate) - Date.parse(v.startDate)) / 86_400_000;
  if (days < 0) ctx.addIssue({ code: "custom", path: ["endDate"], message: "endDate is before startDate" });
  else if (days + 1 > MAX_TRIP_DAYS)
    ctx.addIssue({ code: "custom", path: ["endDate"], message: `trip longer than ${MAX_TRIP_DAYS} days` });
}

export const tripCreate = z
  .object({
      id: uuid.optional(),
      title: z.string().trim().min(1).max(120),
      destination: z.object({ provider: providerName, providerPlaceId: z.string().min(1).max(256) }),
      startDate: isoDate,
      endDate: isoDate,
      travelers,
      budget: money.nullable().optional(),
      preferences: preferences.optional(),
    })
  .strict()
  .superRefine(checkRange);

export const tripPatch = z
    .object({
      title: z.string().trim().min(1).max(120).optional(),
      startDate: isoDate.optional(),
      endDate: isoDate.optional(),
      travelers: travelers.optional(),
      budget: money.nullable().optional(),
      preferences: preferences.optional(),
    })
    .strict()
    .refine((v) => Object.keys(v).length > 0, "empty patch")
  .superRefine(checkRange);

const placeData = z
  .object({
    provider: providerName,
    providerPlaceId: z.string().min(1).max(256),
    name: z.string().min(1).max(200),
    location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
    address: z.string().max(500).optional(),
    categories: z.array(z.string().max(40)).max(8).optional(),
  })
  .strict();
const flightData = z
  .object({
    carrier: z.string().regex(/^[A-Z0-9]{2}$/),
    flightNumber: z.string().max(10),
    departure: z.object({ airport: z.string().regex(/^[A-Z]{3}$/), at: z.string().datetime({ offset: true }) }),
    arrival: z.object({ airport: z.string().regex(/^[A-Z]{3}$/), at: z.string().datetime({ offset: true }) }),
    bookingUrl: z.string().url().nullable().optional(),
  })
  .strict();
const hotelData = z
  .object({
    provider: z.string().max(40).optional(),
    providerHotelId: z.string().max(256).optional(),
    name: z.string().min(1).max(200),
    checkIn: isoDate,
    checkOut: isoDate,
    address: z.string().max(500).optional(),
    bookingUrl: z.string().url().nullable().optional(),
  })
  .strict();
const noteData = z.object({ text: z.string().min(1).max(2000) }).strict();

export const itemTypes = ["place", "flight", "hotel", "note"] as const;
export const itemData = {
  place: placeData,
  flight: flightData,
  hotel: hotelData,
  note: noteData,
} as const;

// Validates `data` against the schema for the item's type.
export function parseItemData(type: (typeof itemTypes)[number], data: unknown) {
  return itemData[type].safeParse(data);
}

const itemFields = {
  dayId: uuid.nullable().optional(),
  position: position.optional(),
  startTime: hhmm.nullable().optional(),
  endTime: hhmm.nullable().optional(),
  durationMinutes: z.number().int().min(0).max(2880).nullable().optional(),
  cost: money.nullable().optional(),
};

export const itemCreate = z
  .object({
    id: uuid,
    type: z.enum(itemTypes),
    ...itemFields,
    data: z.record(z.unknown()),
  })
  .strict();

export const itemPatch = z
  .object({
    baseVersion: z.number().int().min(0),
    ...itemFields,
    data: z.record(z.unknown()).optional(),
  })
  .strict();

export const syncOp = z
  .object({
    opId: uuid,
    kind: z.enum(["create", "update", "move", "delete"]),
    entity: z.enum(["item", "packing"]),
    id: uuid,
    baseVersion: z.number().int().min(0),
    payload: z.record(z.unknown()).optional(),
  })
  .strict();

export const syncBatch = z.object({ ops: z.array(syncOp).min(1).max(MAX_SYNC_OPS) }).strict();

export const packingCreate = z.object({ id: uuid, label: z.string().min(1).max(120) }).strict();

export const userPatch = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).optional(),
    units: z.enum(["metric", "imperial"]).optional(),
    currency: currency.optional(),
    notificationsOptIn: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "empty patch");

export const appleSignIn = z
  .object({ identityToken: z.string().min(1).max(4096), nonce: z.string().min(16).max(128), fullName: z.string().max(120).optional() })
  .strict();
export const googleSignIn = z.object({ idToken: z.string().min(1).max(4096) }).strict();
export const magicLinkRequest = z.object({ email: z.string().email().max(254).transform((s) => s.toLowerCase()) }).strict();
export const magicLinkVerify = z.object({ token: z.string().min(32).max(128) }).strict();
export const refreshBody = z.object({ refreshToken: z.string().min(32).max(128) }).strict();

export const shareLinkCreate = z.object({ expiresInDays: z.number().int().min(1).max(90) }).strict();

const latLngString = z.string().regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/);
export const placesAutocompleteQuery = z.object({
  q: z.string().min(2).max(120),
  sessionToken: uuid,
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  lang: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).optional(),
});
export const placesSearchQuery = z.object({
  q: z.string().max(120).optional(),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusM: z.coerce.number().int().min(100).max(50000).default(3000),
  category: z.enum(["food", "sights", "outdoors", "shopping", "nightlife", "museums", "transit"]).optional(),
  openNow: z.enum(["true", "false"]).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const routeQuery = z.object({
  from: latLngString,
  to: latLngString,
  mode: z.enum(["walk", "transit", "drive"]),
  departAt: z.string().datetime({ offset: true }).optional(),
});
export const fxQuery = z.object({ base: currency });
export const exportQuery = z.object({ format: z.enum(["pdf", "ics"]) });
export const flightsQuery = z.object({
  origin: z.string().regex(/^[A-Z]{3}$/),
  destination: z.string().regex(/^[A-Z]{3}$/),
  departDate: isoDate,
  returnDate: isoDate.optional(),
  adults: z.coerce.number().int().min(1).max(9),
  cabin: z.enum(["economy", "premium", "business", "first"]).default("economy"),
  sort: z.enum(["price", "duration", "departure"]).default("price"),
  nonstop: z.enum(["true", "false"]).optional(),
  cursor: z.string().max(512).optional(),
});
export const hotelsQuery = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  checkIn: isoDate,
  checkOut: isoDate,
  adults: z.coerce.number().int().min(1).max(9),
  rooms: z.coerce.number().int().min(1).max(9).default(1),
  currency: currency.optional(),
  cursor: z.string().max(512).optional(),
});

export type TripCreate = z.infer<typeof tripCreate>;
export type TripPatch = z.infer<typeof tripPatch>;
export type ItemCreate = z.infer<typeof itemCreate>;
export type ItemPatch = z.infer<typeof itemPatch>;
export type SyncOp = z.infer<typeof syncOp>;
export type SyncBatch = z.infer<typeof syncBatch>;
export type UserPatch = z.infer<typeof userPatch>;
export type ItemType = (typeof itemTypes)[number];
export type Preferences = z.infer<typeof preferences>;

// Client-side rule mirrored from the API: the trip's day list for a date range.
export function daysBetween(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${endDate}T00:00:00Z`);
  for (let t = Date.parse(`${startDate}T00:00:00Z`); t <= end; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

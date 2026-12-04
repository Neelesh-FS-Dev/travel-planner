import { bigint, boolean, char, date, index, integer, jsonb, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email"),
  displayName: text("display_name").notNull().default(""),
  locale: text("locale").notNull().default("en-US"),
  units: text("units").notNull().default("metric"),
  currency: char("currency", { length: 3 }).notNull().default("USD"),
  notificationsOptIn: boolean("notifications_opt_in").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  deletedAt: ts("deleted_at"),
});

export const authIdentities = pgTable(
  "auth_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerSubject: text("provider_subject").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("auth_identities_provider_subject_uq").on(t.provider, t.providerSubject)],
);

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    familyId: uuid("family_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    issuedAt: ts("issued_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    revokedAt: ts("revoked_at"),
  },
  (t) => [uniqueIndex("refresh_tokens_hash_uq").on(t.tokenHash), index("refresh_tokens_family_idx").on(t.familyId)],
);

export const magicLinks = pgTable(
  "magic_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
  },
  (t) => [uniqueIndex("magic_links_hash_uq").on(t.tokenHash)],
);

export const trips = pgTable(
  "trips",
  {
    id: uuid("id").primaryKey(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    destination: jsonb("destination").notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    travelersAdults: smallint("travelers_adults").notNull(),
    travelersChildren: smallint("travelers_children").notNull(),
    budgetAmount: bigint("budget_amount", { mode: "number" }),
    budgetCurrency: char("budget_currency", { length: 3 }),
    preferences: jsonb("preferences").notNull().default({}),
    coverImage: jsonb("cover_image"),
    version: integer("version").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("trips_owner_start_idx").on(t.ownerId, t.startDate)],
);

export const days = pgTable(
  "days",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    note: text("note"),
    version: integer("version").notNull().default(0),
  },
  (t) => [uniqueIndex("days_trip_date_uq").on(t.tripId, t.date)],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey(), // client-generated so offline creates are idempotent
    tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    dayId: uuid("day_id").references(() => days.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    position: text("position").notNull(),
    startTime: text("start_time"),
    endTime: text("end_time"),
    durationMinutes: integer("duration_minutes"),
    costAmount: bigint("cost_amount", { mode: "number" }),
    costCurrency: char("cost_currency", { length: 3 }),
    data: jsonb("data").notNull(),
    version: integer("version").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("items_trip_day_pos_idx").on(t.tripId, t.dayId, t.position), index("items_trip_updated_idx").on(t.tripId, t.updatedAt)],
);

export const packingItems = pgTable(
  "packing_items",
  {
    id: uuid("id").primaryKey(),
    tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    checked: boolean("checked").notNull().default(false),
    position: text("position").notNull(),
    version: integer("version").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("packing_trip_updated_idx").on(t.tripId, t.updatedAt)],
);

export const shareLinks = pgTable(
  "share_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("share_links_hash_uq").on(t.tokenHash)],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    key: uuid("key").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: integer("status_code").notNull(),
    response: jsonb("response").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("idempotency_pk").on(t.userId, t.key)],
);

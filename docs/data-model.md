# Data model

PostgreSQL 16, managed through Drizzle. All primary keys are UUIDv7 (time-sortable). Money is stored as integer minor units plus an ISO 4217 code. Timestamps are `timestamptz` in UTC.

## Entities

```
User ──< AuthIdentity            (provider: apple | google | email)
User ──< RefreshToken            (hashed, rotated, family_id for reuse detection)
User ──< Trip >── TripMember?    (v1: owner only; members reserved for later)
Trip ──< Day                     (one row per calendar date in the trip range)
Trip ──< Item                    (place | flight | hotel | note)
Trip ──< PackingItem
Trip ──< ShareLink               (hashed token, scope, expires_at)
User ──< IdempotencyKey          (response replay for mutations, 7-day TTL)
(Provider caches and daily quota counters are not tables: they live in Redis. See the section below.)
```

## Tables

### users
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| email | citext unique, nullable | nullable for Apple "hide my email" users without a verified address |
| display_name | text | |
| locale | text | BCP 47 |
| units | enum `metric` \| `imperial` | |
| currency | char(3) | ISO 4217, default from locale |
| notifications_opt_in | bool | |
| created_at, updated_at | timestamptz | |
| deleted_at | timestamptz | soft delete during the 30-day deletion window, then hard delete by job |

### auth_identities
`id, user_id, provider (apple|google|email), provider_subject, created_at`. Unique on `(provider, provider_subject)`. Email magic-link identities use the normalised email as subject.

### refresh_tokens
`id, user_id, family_id, token_hash (SHA-256), issued_at, expires_at, used_at, revoked_at`. On refresh: mark the presented row used and insert a child row in the same family. If a used token is presented again, revoke the whole family (token theft signal).

### trips
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| owner_id | uuid FK users | |
| title | text | 1–120 chars |
| destination | jsonb | normalised place: provider, provider_place_id, name, lat, lng, country_code, timezone |
| start_date, end_date | date | `end_date >= start_date`; range max 365 days |
| travelers_adults, travelers_children | smallint | |
| budget_amount | bigint | minor units, nullable |
| budget_currency | char(3) | |
| preferences | jsonb | validated against a Zod schema (pace, interests, dietary, accessibility) |
| cover_image | jsonb | provider attribution, URL, width, height |
| version | integer | optimistic concurrency for trip-level fields; +1 per write |
| created_at, updated_at, deleted_at | timestamptz | |

### days
`id, trip_id, date (date), note (text, nullable), version int`. Unique on `(trip_id, date)`. Rows are created when a trip's range is set and adjusted when the range changes. Dates that fall outside a shortened range keep their items: those items move to the unscheduled list (`day_id = null`), so no data is lost.

### items
| column | type | notes |
|---|---|---|
| id | uuid PK, client-generated | the client creates the id offline, so the same id works in every retry |
| trip_id | uuid FK | |
| day_id | uuid FK, nullable | null = unscheduled list |
| type | enum `place` \| `flight` \| `hotel` \| `note` | |
| position | text | fractional index (see ordering) |
| start_time, end_time | time, nullable | local to the day's timezone |
| duration_minutes | int, nullable | |
| travel_to_next | jsonb, nullable | cached route summary: mode, duration_s, distance_m, fetched_at |
| data | jsonb | type-specific payload, validated per type (see below) |
| cost_amount | bigint, nullable | minor units |
| cost_currency | char(3), nullable | |
| version | integer | per-item optimistic concurrency |
| created_at, updated_at | timestamptz | |
| deleted_at | timestamptz, nullable | tombstone so offline deletes can sync |

`data` by type:
- **place**: `{ provider, providerPlaceId, name, lat, lng, categories[], address, photoRef? }`
- **flight**: `{ carrier, flightNumber, departure: {airport, at}, arrival: {airport, at}, bookingUrl, provider, priceSnapshot? }`
- **hotel**: `{ provider, providerHotelId, name, checkIn, checkOut, address, bookingUrl, priceSnapshot? }`
- **note**: `{ text }` (max 2,000 chars)

Constraint: `type = 'flight'` or `'hotel'` items are never ordered by time-of-day alone; they keep their position like any other item.

### packing_items
`id, trip_id, label (1–120), checked bool, position text, version int, updated_at, deleted_at`.

### share_links
`id, trip_id, token_hash, scope (view), expires_at, revoked_at, created_at`. The raw token is shown once and is 32 bytes, base64url.

### Provider caches (Redis, not Postgres)
Place details, autocomplete, weather, FX rates and route summaries are cached in Redis as versioned keys with TTLs and stale-while-revalidate (see `architecture.md` section 4). Daily quota counters are Redis keys per provider and date. None of this holds user data, so deleting an account does not touch it. Redis is a cache: losing it costs provider calls, not data.

### idempotency_keys
`user_id, key (uuid), request_hash, status_code, response jsonb, created_at`. Primary key `(user_id, key)`. A repeat with the same key and body replays the stored response. Same key with a different body returns 422.

### provider_quota
`provider, day (date), calls int, primary key (provider, day)`. Incremented on every outbound call. Used to trip a provider's quota breaker before the vendor rejects us.

## Ordering

Items and days inside a parent use a **fractional index** string (LexoRank-style, base-62 keys). Moving an item between two neighbours writes only that item's `position`, with no renumbering. The server rejects keys longer than 64 characters. When keys get too long, a background job rebalances one day's items in a single transaction.

## Concurrency and sync rules

Every mutable row has a `version` integer. Mutations from the client carry `baseVersion`.

| Operation | Rule |
|---|---|
| Create item | Idempotent on the client-generated `id`. A repeat with the same id returns the existing row. |
| Edit item fields | Applied when `baseVersion == server.version`. If not, the server returns `conflict` with the server row. The client refetches, then reapplies its edit only if that field did not change on the server. Otherwise the server value wins and the client shows a notice. |
| Move item (day or position) | Last writer wins on `position`/`day_id`, because the move is a single field pair and a stale move is still a valid placement. The version still increments. |
| Delete item | Delete wins over edit. The row becomes a tombstone. A later edit to a tombstoned item returns `gone`, and the client drops it. |
| Trip-level fields | Strict version check. No automatic merge. |
| Day range change | Server-side. Items outside the new range move to the unscheduled list. |

Batch sync (`POST /v1/trips/{tripId}/sync`) applies ops in order within one transaction per op. Each op has its own `opId`, which doubles as the idempotency key. The response reports `applied`, `conflict`, `gone` or `rejected` per op, with the server state.

## Retention and deletion

- Account deletion: soft delete at request, hard delete after 30 days by a BullMQ job. Cascades to trips, items, identities, tokens and share links. Provider caches hold no user data and are not touched.
- Data export: an async job builds a JSON bundle of the user's rows and places it behind a 24-hour signed URL.
- Logs hold user IDs, never emails or names.

## Indexes (initial)

- `trips (owner_id, start_date)`
- `days (trip_id, date)` unique
- `items (trip_id, day_id, position)`
- `items (trip_id, updated_at)` for incremental sync
- `refresh_tokens (family_id)`, `refresh_tokens (token_hash)` unique
- `share_links (token_hash)` unique

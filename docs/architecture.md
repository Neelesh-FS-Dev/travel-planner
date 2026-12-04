# Travel Planner: architecture (Phase 1)

Status: proposed, for review. Nothing is built yet beyond this folder.

## 1. Shape of the system

```mermaid
flowchart LR
  subgraph Device
    App[Expo app<br/>RN + TypeScript<br/>Reanimated, FlashList]
    Outbox[(SQLite outbox<br/>+ local cache)]
    App <--> Outbox
  end

  App -- HTTPS /v1, JSON --> Edge[Load balancer / WAF<br/>TLS, CORS, rate-limit headers]
  Edge --> API[Fastify API<br/>stateless, N replicas]
  API --> PG[(PostgreSQL)]
  API --> Redis[(Redis<br/>cache, rate limits, breakers)]
  API -- enqueue --> Q[BullMQ queues]
  Worker[BullMQ workers] --> Q
  Worker --> PG
  Worker --> Redis
  API --> Prov
  Worker --> Prov

  subgraph Prov[Provider adapters]
    P1[PlacesProvider]
    P2[RoutesProvider]
    P3[WeatherProvider]
    P4[FxProvider]
    P5[FlightProvider]
    P6[HotelProvider]
  end

  API & Worker -. traces, logs, metrics .-> Obs[OpenTelemetry collector<br/>Sentry]
```

Two deployables from one repo: the **API** (serves requests) and the **worker** (runs BullMQ jobs: exports, account deletion, cache warming, sync compaction). Same codebase and image, different entrypoint.

## 2. Repository layout

```
travel-planner/
  apps/
    mobile/            Expo (SDK current), expo-router, TypeScript
    api/               Fastify, TypeScript, Drizzle, Zod
  packages/
    contract/          Zod schemas shared by API and app; OpenAPI generated from them
    design-tokens/     design/tokens.json -> TS theme + JSON
  docs/                this folder: architecture, data model, providers, OpenAPI
  design/              tokens.json (source of truth)
  e2e/                 Maestro flows
  load/                k6 scripts
  docker-compose.yml   postgres, redis, api, worker, otel-collector
  .github/workflows/   ci.yml, eas-build.yml
```

`packages/contract` is the single place where request and response shapes live. The API validates with it and the app type-checks against it, so a schema change fails both builds at once.

## 3. Backend layering (apps/api)

```
routes/        HTTP only: parse with Zod, call a service, map errors to problem+json
services/      domain logic (trip rules, item ordering, sync conflict rules). No Fastify types.
repositories/  Drizzle queries. Parameterised only.
providers/     adapters implementing the interfaces below; each wraps HTTP with policy
cache/         read-through cache with per-type TTL and stale-while-revalidate
jobs/          BullMQ job definitions
plugins/       auth, request-id, rate-limit, security headers, CORS, error handler
```

Dependency direction is one way: routes -> services -> repositories and providers. Services never import Fastify.

### Provider interfaces

```ts
interface PlacesProvider {
  autocomplete(q: string, sessionToken: string, opts: { lat?: number; lng?: number }): Promise<PlaceSuggestion[]>;
  search(q: PlaceSearch): Promise<Page<PlaceSummary>>;
  details(id: ProviderPlaceId, fields: PlaceField[]): Promise<PlaceDetail>;
}
interface RoutesProvider { route(from: LatLng, to: LatLng, mode: TravelMode, depart?: Date): Promise<RouteSummary>; }
interface WeatherProvider { forecast(at: LatLng, dates: DateRange): Promise<DailyWeather[]>; }
interface FxProvider { rates(base: Currency, asOf?: Date): Promise<FxRates>; }
interface FlightProvider { search(q: FlightQuery): Promise<FlightOffer[]>; }
interface HotelProvider { search(q: HotelQuery): Promise<HotelOffer[]>; }
```

Each interface returns **internal models**, never vendor JSON. Adapters do the mapping and drop unknown fields.

### Adapter policy (wraps every outbound call)

| Concern | Rule |
|---|---|
| Timeout | Per-call: autocomplete 1.5 s, details 3 s, routes 4 s, weather 3 s, flights/hotels 8 s. |
| Retries | Only idempotent GETs and only on 429, 5xx, network reset. Max 2 retries. Exponential backoff from 200 ms with full jitter. Honour `Retry-After`. |
| Circuit breaker | Opens after 50% failures in a 30 s window with at least 20 calls. Half-open after 30 s, one probe. While open, serve cache or return `provider_unavailable`. |
| Quota | Counter in `provider_quota`. Breaker opens at 90% of the daily cap. |
| Bulkhead | Separate concurrency pool per provider so one slow vendor cannot exhaust the event loop's outbound sockets. |

## 4. Caching

| Data | TTL | Stale-while-revalidate | Notes |
|---|---|---|---|
| Weather (forecast) | 1 h | 6 h | Fallback shows "last updated". |
| FX rates | 12 h | 24 h | Frankfurter publishes daily; refresh once a day at its publish time. |
| Place details | 24 h | 7 d | Subject to the provider's caching terms (see `providers.md`). |
| Autocomplete | 5 min | none | Keyed by query prefix + locale + rounded location. |
| Route summary | 1 h | none | Keyed by from/to/mode/time bucket. |
| Hotel/flight offers | 15 min | none | Prices change fast; always show `priceAsOf`. |
| Trip reads | none in Redis | n/a | Read from Postgres; the app has its own cache (below). |

Cache keys are versioned (`v1:places:details:<provider>:<id>:<fieldsHash>`) so a schema change invalidates by bumping the version.

Stale-while-revalidate: return the stale value with `Cache-Control: max-age=0, stale-while-revalidate=N` semantics in our own envelope (`{ data, fetchedAt, stale: true }`), and enqueue one background refresh per key using a Redis lock.

Client cache: the app's engine keeps the last server copy of each trip, its days, items and packing list in SQLite, so offline reads work. Pending changes sit in an outbox in the same database (see section 7).

## 5. Rate limiting

- Per user (access token subject): 300 requests/min on reads, 60/min on writes, enforced in Redis with a sliding window.
- Per IP (unauthenticated routes such as sign-in and magic link): 20/min, and 5/hour per email for magic-link send.
- Limits return 429 with `RateLimit-*` headers and `Retry-After`.
- Expensive endpoints (autocomplete, flights, hotels) have their own stricter per-user budget.

## 6. Auth

- Access token: JWT (EdDSA), 15 minutes, held in memory on the device (never AsyncStorage).
- Refresh token: opaque, 32 bytes, 30 days sliding, rotated on every use, stored in the device keychain (Expo SecureStore). Reuse of a rotated token revokes the family.
- Sign in with Apple: verify the identity token against Apple's keys; check `aud` and `iss`; use the nonce from the device.
- Google: verify the ID token against Google's keys, same checks.
- Magic link: 15-minute single-use token; stored hashed.
- All protected routes check the token's `sub` against a non-deleted user.

## 7. Offline sync

- Client writes go to an SQLite outbox first, then to the UI (optimistic).
- Each outbox row: `opId` (UUID, used as idempotency key), entity, id, `baseVersion`, payload, attempts.
- Flush on app foreground, on network regain (NetInfo), and every 60 s while online. Batch up to 50 ops per request.
- Server applies ops with the conflict rules in `data-model.md`. The response tells the client which ops to drop (applied, gone, rejected) and which to refetch (conflict).
- Pull: `GET /v1/trips/{id}/changes?since=<cursor>` returns rows with `updated_at > cursor`, including tombstones. Cursor is a server-issued opaque string.
- The server stores idempotency results for 7 days, so a replayed batch after a timeout is safe.

## 8. Mobile architecture (apps/mobile)

- Expo SDK, expo-router for navigation, typed routes.
- State: a small in-app engine (`apps/mobile/src/lib/engine.ts`) owns server copies and the pending-change outbox, persisted in SQLite. Screens read the composed view (server copy plus pending ops). No query library and no global store. Zustand was dropped: the only UI state is local component state.
- Lists: FlashList everywhere a list can exceed about 30 rows.
- Images: none in v1. Google photo URLs embed the API key, so photos are omitted until a key-free proxy exists. When added, use `expo-image` with the width and height from the API.
- Motion: react-native-reanimated for gestures and shared-element transitions; `@gorhom/bottom-sheet` for filters and place-detail sheets.
- Maps: `react-native-maps` (Apple Maps on iOS, Google on Android).
- Memoisation: list rows are `React.memo` with stable keys; callbacks passed through `useCallback`; no inline style objects in rows.
- Bundle: Hermes on. `apps/mobile/scripts/bundle-size.mjs` exports the iOS bundle and fails above 8 MB (current: about 6.3 MB).
- Startup: no blocking network call before first paint; render from SQLite cache, then refresh.

Design tokens come from `design/tokens.json`, which generates the theme object. Components read tokens only; no hard-coded colours or sizes.

## 9. Security

- All provider keys live in the API environment or a secret manager (AWS Secrets Manager / GCP Secret Manager, chosen at deploy). The app bundle contains only public identifiers, such as the Google Maps SDK key, which is restricted to the bundle ID and package name.
- Validation: every request body, query and param goes through a Zod schema. Unknown keys are rejected on write routes.
- SQL: Drizzle parameterised queries only; no string-built SQL.
- Headers: `helmet`-equivalent set: HSTS, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'` on JSON responses; `frame-ancestors 'none'`.
- CORS: an allow-list of web origins only (the app is native, so CORS mainly affects share pages). No wildcard.
- PII: store only what is needed. No raw IP addresses in logs (hash with a daily salt). No payment data at all.
- Share links: unguessable tokens, expiry, revocable, read-only.
- Export and deletion endpoints require a fresh access token (age under 5 minutes) for destructive actions.

## 10. Observability

- Logs: structured JSON via pino. Every line has `requestId`, `userId` (hashed or ID only) and `route`. `X-Request-Id` is accepted from the client when it is valid, otherwise generated.
- Traces: OpenTelemetry auto-instrumentation for Fastify, pg and ioredis; custom spans around each provider call with `provider`, `capability`, `cache` (hit/miss/stale) attributes.
- Metrics: provider latency histogram, provider error rate, breaker state gauge, cache hit ratio, quota usage, request latency by route.
- Sentry on the API and the app (release tagged with the git SHA; source maps uploaded by EAS/CI).
- Health: `GET /healthz` (process alive, no dependencies). `GET /readyz` (Postgres and Redis reachable, migrations applied). Graceful shutdown: on SIGTERM, stop accepting, finish in-flight within 10 s, close queues, close pools.

## 11. Testing strategy

| Layer | Tool | Scope |
|---|---|---|
| Domain unit | Vitest | ordering, sync conflict rules, date-range changes, budget totals |
| Integration | Vitest + Testcontainers (Postgres, Redis) + MSW/nock | routes against real DB, providers mocked, breaker and retry behaviour |
| Contract | OpenAPI validator in CI | every route response matches the spec; the spec matches the Zod schemas |
| App unit | Jest (jest-expo) + React Native Testing Library | components, hooks, outbox replay |
| Accessibility | jest-axe is web-only, so: RNTL role/label assertions + manual VoiceOver/TalkBack pass per screen | labels, roles, 44 pt targets (lint rule + test helper) |
| E2E | Maestro | create trip, add place, export |
| Load | k6 | cached reads: p95 < 300 ms at target RPS (set in Phase 2) |

## 12. CI and delivery

- Pipeline on every PR (`.github/workflows/ci.yml`): `npm ci` (npm workspaces) -> contract build -> typecheck -> API tests (Postgres and Redis services) -> mobile tests -> app bundle size check -> API image build. EAS preview builds run on the `mobile` label (not yet wired; needs the EAS project ID).
- EAS build profiles: `development` (dev client), `preview` (internal distribution), `production` (store, auto-increment build number).
- Migrations run as a separate job before the API rolls out; never on app start.
- docker compose for local: postgres, redis, api, worker, otel-collector.

## 13. Architecture decision records

Each record below is also in `docs/adr/` as a file (001 to 008).

| ADR | Decision | Why | Status |
|---|---|---|---|
| 001 | Monorepo with `contract` package shared by API and app | One source for shapes; breaking changes fail both builds | Proposed |
| 002 | Drizzle over Prisma | SQL-first control, lighter runtime, simpler migrations for jsonb and fractional ordering | Proposed |
| 003 | Fractional-index ordering for items and days | Moves write one row, safe for offline replay | Proposed |
| 004 | Per-item `version` + explicit conflict rules, no CRDT | Itineraries are small and structured; CRDTs add weight without clear gain | Proposed |
| 005 | Provider adapters behind internal interfaces, deep-link fallback for flights and hotels | Partner approval is the real blocker; the app ships without it | Proposed |
| 006 | Access JWT 15 min + rotating refresh with family revocation | Standard, limits exposure, detects theft | Proposed |
| 007 | Cache TTLs per data type with stale-while-revalidate | Keeps paid providers off the hot path | Proposed |
| 008 | No payments in the app | Keeps PCI scope out; bookings hand off to providers | Proposed |

## 14. Open questions for review

1. Flights and hotels: which partner, or deep-link only at launch? (Blocks the real search feature.)
2. Weather: budget for the Open-Meteo paid plan, or use another provider from day one?
3. Places: Google Places as primary, with its cost at our expected volume? Needs a usage estimate.
4. Cities and regions: launch countries? (Affects FX, weather archive and map coverage.)
5. Account recovery: is email magic link enough, or do we need a second factor for accounts that hold share links?
6. Hosting target: which cloud? (Affects secret manager, managed Postgres and Redis choice.)

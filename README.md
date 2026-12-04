# Travel Planner

An Expo (React Native, TypeScript) app and a Fastify (TypeScript) API for planning trips: destinations, dates, an ordered itinerary per day, places, budget, packing, sharing and export. The itinerary works offline and syncs when the connection returns.

## Status

| Area | State |
|---|---|
| API (`apps/api`) | Built. 107 tests pass against PostgreSQL 16 (local scratch instance). Includes the OpenAPI contract test and the place photo proxy. |
| Mobile app (`apps/mobile`) | Built: 15 screens, shared components, offline engine, date range picker, itinerary time editor, place photos. 59 Jest tests pass. Expo iOS bundle exports (6.30 MB Hermes, 8 MB budget). **Not run on a simulator or device.** |
| Contract (`packages/contract`) | Built. Zod schemas shared by API and app. |
| OpenAPI (`docs/openapi.yaml`) | Validates as OpenAPI 3.1. A contract test in the API suite checks it against the served routes. |
| Load test (`load/k6`) | Run locally: 50 req/s for 60 s, 0 failures, p95 about 4.7 ms (fake providers, one process). |
| E2E (`apps/mobile/e2e`) | Written for Maestro, updated for the date picker. **Not run** (Maestro not installed). |
| CI (`.github/workflows/ci.yml`) | Written: typecheck, ESLint, tests, migrations, bundle size, Docker build. **Not yet run on GitHub.** |
| Docker (`apps/api/Dockerfile`, `docker-compose.yml`) | Written. **Not built here** (no Docker on this machine). CI builds the image. |
| EAS (`apps/mobile/eas.json`) | Profiles written. Needs the EAS project ID before a build. |
| Web build (`apps/mobile`, `npx expo export -p web`) | Builds (4.9 MB output, `react-native-web` and `react-dom` added). Metro treats `.wasm` as an asset for `expo-sqlite`. **Not checked in a browser beyond a local serve, and Lighthouse is not yet measured.** |

## Architecture

```
 ┌──────────────────────────┐         HTTPS / JSON (Zod-validated)        ┌──────────────────────────────┐
 │ apps/mobile (Expo)       │ ───────────────────────────────────────────▶ │ apps/api (Fastify)           │
 │  screens (expo-router)   │   Bearer access token (15 min)              │  routes → services → db      │
 │  Engine: server copy +   │   Idempotency-Key on writes                 │  providers (adapters, breaker│
 │  outbox (replayed in     │   If-Match on trip-level writes             │   quota, retries)            │
 │  order, per trip)        │                                             │  jobs (inline | BullMQ)      │
 │  SQLite (cache, outbox)  │ ◀─────────────────────────────────────────── │  metrics, logs, Sentry       │
 │  SecureStore (refresh)   │                                             └───────┬───────────────┬──────┘
 └──────────────────────────┘                                                     │               │
                                                                          ┌──────▼─────┐  ┌──────▼──────┐
 packages/contract  (Zod: request schemas, shared types) ─── used by both ──│ Postgres 16│  │ Redis 7     │
                                                                           │ source of  │  │ cache, rate │
                                                                           │ truth      │  │ limits, job │
                                                                           └────────────┘  │ records     │
                                                                                            └─────────────┘
```

- **Offline sync.** Each change is queued in the SQLite outbox with a client-generated `opId`. The server applies it once (idempotent on `opId`) and returns one result per op: applied, noop, conflict, gone or rejected. Conflicts keep the server version and tell the user.
- **Auth.** Magic link, Sign in with Apple and Google. Access tokens last 15 minutes; refresh tokens rotate, and reuse revokes the family. Account deletion needs a sign-in under 5 minutes old.
- **Providers.** Places, weather, FX and routes sit behind interfaces. Flights and hotels are handoffs to the provider's site (no booking in the app).

Decision records: [docs/adr](docs/adr/README.md). Full design: [docs/architecture.md](docs/architecture.md), [docs/data-model.md](docs/data-model.md), [docs/providers.md](docs/providers.md).

## Repository layout

```
apps/api/            Fastify API, Drizzle migrations, BullMQ worker, tests (Vitest)
apps/mobile/         Expo app (expo-router), components, lib (engine, sync), tests (Jest + RNTL)
packages/contract/   Zod schemas shared by API and app
design/tokens.json   Colour (light/dark, WCAG AA checked), type, space, radius, motion
docs/                Architecture, data model, providers, OpenAPI, ADRs
load/k6/             Load test for cached reads
.github/workflows/   CI
```

## Quick start (about 15 minutes)

Prerequisites: Node 22 (`.nvmrc`), PostgreSQL 16, Redis 7 (or Docker for both), and for the app: Xcode or Android Studio.

```sh
npm ci                                   # npm workspaces install
npm run build:contract                   # the API and app import the built contract

# Database and Redis (either use docker compose, or local installs)
docker compose up -d postgres redis      # or start your own on 5432 and 6379

# API: migrate, then run with fake providers (no keys needed)
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/travel_dev
npm run db:migrate -w @travel/api
npm run dev -w @travel/api               # http://localhost:8080

# App: point it at the API
cd apps/mobile
EXPO_PUBLIC_API_URL=http://localhost:8080 npx expo start
```

In development, the API prints sign-in links to its console (the `ConsoleMailer`). Open the `travelplanner://auth/magic?token=...` link on the simulator, or paste the token into the deep link.

### Tests

```sh
npm test                                 # contract build + API + mobile
npm run lint                             # ESLint: API, app, contract (TypeScript, React Hooks rules)
# API tests need a database:
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/travel_test npm run test -w @travel/api
npm run typecheck                        # API and app
npm run bundle-size -w @travel/mobile    # iOS export, fails above 8 MB
npm run export:web -w @travel/mobile    # web build into apps/mobile/dist
npx expo export --platform android        # Android bundle; builds, not run on a device
k6 run -e BASE_URL=... -e TOKEN=... -e TRIP_ID=... load/k6/cached-reads.js
```

## Environment variables

### API (`apps/api`, see `.env.example`)

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | `postgres://postgres@localhost:5432/travel_dev` | Required in production. |
| `REDIS_URL` | `redis://localhost:6379` | Cache, rate limits, job records. |
| `KV_DRIVER` | `redis` | `memory` is refused in production. |
| `JOBS_DRIVER` | `inline` | Use `bullmq` in production and run `npm run worker`. |
| `PUBLIC_BASE_URL` | `http://localhost:8080` | Used in share links and export download URLs. |
| `JWT_PRIVATE_KEY_B64` | generated per process | Required in production (Ed25519 PKCS#8, base64). |
| `MAGIC_LINK_BASE` | `travelplanner://auth/magic` | Deep link target. |
| `MAIL_WEBHOOK_URL`, `MAIL_WEBHOOK_TOKEN` | unset | Mail relay. Required in production. |
| `APPLE_CLIENT_ID` | `com.example.travelplanner` | Audience for Apple ID tokens. |
| `GOOGLE_CLIENT_IDS` | empty | Comma-separated OAuth client IDs. |
| `PLACES_PROVIDER` | `fake` | `fake`, `google` (photos proxied through the API) or `osm` (OpenStreetMap via Overpass, public and slow at times). |
| `WEATHER_PROVIDER` | `fake` | `fake` or `open-meteo` (non-commercial terms, see below). |
| `FX_PROVIDER` | `fake` | `fake` or `frankfurter`. |
| `ROUTES_PROVIDER` | `fake` | `fake` or `google`. |
| `GOOGLE_MAPS_API_KEY`, `OPEN_METEO_API_KEY` | unset | Server-side only. |
| `DAILY_QUOTA_*` | 10000 | Daily call ceiling per provider. The breaker opens at 90%. |
| `ENABLE_RATE_LIMIT` | `true` | Turn off only for load tests. |
| `CORS_ORIGINS` | empty | Allow-list of web origins. No wildcard. |
| `TRUST_PROXY` | `false` | Set `true` behind a load balancer. |
| `SENTRY_DSN` | unset | Optional. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | Tracing is off unless set. |
| `LOG_LEVEL` | `info` | pino levels. |

### App (`apps/mobile`, Expo public variables)

| Variable | Notes |
|---|---|
| `EXPO_PUBLIC_API_URL` | API base URL. Default `http://localhost:8080`. |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | Google sign-in. |
| `EXPO_PUBLIC_SENTRY_DSN` | Optional crash reporting. |

Only public identifiers go in the app. Provider keys stay on the server.

## Known gaps and open items

- **Partners.** Flight and hotel search need a partner (Amadeus self-service is discontinued). Until then, the app hands off to provider sites.
- **Weather terms.** Open-Meteo's free tier is non-commercial. A commercial launch needs a paid key or another provider.
- **OSM search depends on the public Overpass server.** Its response time varied from under a second to 40 seconds during testing. Self-host Overpass or cache results before launch.
- **Photos** are served through `GET /v1/places/photo`, which keeps the provider key on the server. Load time for each image depends on the provider.
- **Maestro and device testing** have not run. Accessibility (VoiceOver and TalkBack) has not been checked on a device.
- **Dependency audit.** Production audit: 6 high, 68 moderate (at last run). See "Dependency audit" below.

## Dependency audit

- Fixed: `drizzle-orm` upgraded to 0.45.x (SQL identifier escaping advisory).
- Open, OpenTelemetry (5 high, moderate): the advisories are fixed in OpenTelemetry 0.302+. `@sentry/node` v10 requires OpenTelemetry below 0.300, so the upgrade is blocked. The affected code paths are the Prometheus exporter and the Jaeger propagator, which this API does not enable. Tracing is opt-in. Revisit when Sentry's peer range moves.
- Open, Zod (1 high): npm lists `zod` `<4.6.6`. The advisory describes Zod 4's array implementation. The API runs Zod 3.25.76 and caps array inputs in its schemas. A Zod 4 migration changes the contract package and is planned, not done.
- Open, Expo and Jest transitive findings (moderate, dev tooling): npm suggests major downgrades or upgrades that break the toolchain. Not applied.
- Open, vitest and tinypool (2 critical, dev only, full tree): the API's test runner. Fixed in vitest 5, a major upgrade, not applied. These do not ship in the production image. Production audit (`npm audit --omit=dev`) is 6 high, 68 moderate; full tree is 2 critical, 6 high, 73 moderate.

## Records

- [Architecture](docs/architecture.md) · [Data model](docs/data-model.md) · [Providers](docs/providers.md) · [OpenAPI](docs/openapi.yaml) · [ADRs](docs/adr/README.md)

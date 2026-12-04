# ADR-002: Drizzle ORM over Prisma

- **Status:** Accepted
- **Source:** `docs/architecture.md`, section 13

## Context

Part of the Travel Planner design. See `docs/architecture.md` for the surrounding system.

## Decision

Drizzle with the postgres.js driver. SQL migrations are generated and committed in `apps/api/drizzle/`.

## Why

SQL-first control, a light runtime, and straightforward migrations for jsonb columns and fractional-index ordering.

## Consequences

Queries are written close to SQL. Row-locking reads use `SELECT ... FOR UPDATE` explicitly.

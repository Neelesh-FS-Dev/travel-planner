# ADR-007: Per-type cache TTLs with stale-while-revalidate

- **Status:** Accepted
- **Source:** `docs/architecture.md`, section 13

## Context

Part of the Travel Planner design. See `docs/architecture.md` for the surrounding system.

## Decision

Read-through cache in Redis with TTLs per data type (weather 1 h, FX 12 h, place details 24 h, autocomplete 5 min). A stale value is returned with `stale: true` while one background refresh runs under a Redis lock.

## Why

Keeps paid provider calls off the hot path.

## Consequences

Cached place data must follow each provider's caching terms. Review before a commercial launch.

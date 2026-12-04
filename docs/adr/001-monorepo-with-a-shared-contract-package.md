# ADR-001: Monorepo with a shared contract package

- **Status:** Accepted
- **Source:** `docs/architecture.md`, section 13

## Context

Part of the Travel Planner design. See `docs/architecture.md` for the surrounding system.

## Decision

API and app both depend on `packages/contract`, a Zod package that holds request schemas and inferred types.

## Why

One source for shapes. A breaking change fails both builds at once, not in production.

## Consequences

Adds a build step (`npm run build:contract`) before the API and app typecheck. Keep the package free of runtime dependencies beyond Zod.

# ADR-005: Provider adapters behind internal interfaces; deep links for flights and hotels

- **Status:** Accepted
- **Source:** `docs/architecture.md`, section 13

## Context

Part of the Travel Planner design. See `docs/architecture.md` for the surrounding system.

## Decision

Places, weather, FX and routes sit behind interfaces. Flights and hotels return 503 `provider_not_configured`; the app opens the provider's search in the browser.

## Why

Partner approval is the real blocker, and the app ships without it.

## Consequences

Flight and hotel search is not in-app until a partner is signed. Affiliate parameters go in `apps/mobile/src/lib/handoff.ts`.

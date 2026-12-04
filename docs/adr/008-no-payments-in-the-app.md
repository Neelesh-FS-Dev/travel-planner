# ADR-008: No payments in the app

- **Status:** Accepted
- **Source:** `docs/architecture.md`, section 13

## Context

Part of the Travel Planner design. See `docs/architecture.md` for the surrounding system.

## Decision

The app never takes payment details. Bookings are handed off to the provider's own site.

## Why

Keeps PCI scope out of the product.

## Consequences

Users book on the provider's site, so the app cannot show a booking status.

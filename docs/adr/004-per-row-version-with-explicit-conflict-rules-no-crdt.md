# ADR-004: Per-row version with explicit conflict rules, no CRDT

- **Status:** Accepted
- **Source:** `docs/architecture.md`, section 13

## Context

Part of the Travel Planner design. See `docs/architecture.md` for the surrounding system.

## Decision

Each item has an integer `version`. Updates require `baseVersion`. Moves are last-writer-wins. Deletes are tombstones, and a delete beats an edit. Trip-level changes use If-Match and return 412.

## Why

Itineraries are small and structured. CRDTs add weight and complexity without a clear gain for this data.

## Consequences

Two people editing the same field offline get one winner and a visible notice. That is acceptable for v1.

# ADR-006: Short access tokens with rotating refresh tokens and family revocation

- **Status:** Accepted
- **Source:** `docs/architecture.md`, section 13

## Context

Part of the Travel Planner design. See `docs/architecture.md` for the surrounding system.

## Decision

Access JWT (EdDSA) lives 15 minutes. The refresh token is opaque, lasts 30 days, rotates on every use, and reuse revokes the whole family. Deletion needs a sign-in younger than 5 minutes.

## Why

Standard, limits exposure, and detects a stolen refresh token.

## Consequences

A reused refresh token signs the device out everywhere in that family. Mobile stores the refresh token in SecureStore.

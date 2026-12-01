# Purpose

This subtree contains shared architectural primitives used across features.

## Ownership

- Owns:
  - shared domain contracts
  - shared ports/interfaces
  - shared infrastructure helpers
  - shared utilities used across multiple features

## Local Contracts

- Keep code here framework-light where possible.
- Do not place feature-specific business rules in `src/core`.
- Shared utilities should remain generic and reusable across features.
- Event and money helpers here are stable shared primitives and should only change when shared contracts truly change.

## Work Guidance

- Important files include:
  - `src/core/domain/domain-event.ts`
  - `src/core/ports/message-bus.ts`
  - `src/core/infrastructure/in-memory-message-bus.ts`
  - `src/core/utils/money.ts`

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- This subtree is currently shallow enough that no deeper DOX split is required.

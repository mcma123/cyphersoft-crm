# Purpose

This subtree contains the application source code for the CRM.

## Ownership

- Owns all runtime app code under `src`
- Owns source-level child indexes for durable source boundaries

## Local Contracts

- Keep `src/routes` as thin route adapters.
- Shared reusable cross-feature code belongs in `src/core`, `src/lib`, `src/components`, or `src/hooks` depending on responsibility.
- Feature business logic belongs in `src/features/<feature>`.
- Do not introduce new business rules into presentation-only components.

## Work Guidance

- Root app provider wiring currently lives in `src/routes/__root.tsx`.
- Router construction currently lives in `src/router.tsx`.
- Server-only environment helpers currently live in `src/lib/config.server.ts`.
- When adding real Convex client integration, prefer wiring `ConvexProvider` near the root provider tree instead of scattering client creation through feature code.

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- `src/core/AGENTS.md`
  - Scope: shared architectural primitives and cross-feature contracts
- `src/features/AGENTS.md`
  - Scope: feature slices and their local rules
- `src/lib/AGENTS.md`
  - Scope: app-local helpers, auth/session utilities, config helpers, and mock seed data
- `src/components/AGENTS.md`
  - Scope: shared React components and UI primitives
- `src/hooks/AGENTS.md`
  - Scope: shared React hooks
- `src/routes/AGENTS.md`
  - Scope: route adapters and route-level composition only

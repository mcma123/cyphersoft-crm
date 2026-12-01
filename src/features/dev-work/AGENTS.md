# Purpose

This slice owns development work tracking behavior and UI.

## Ownership

- Owns dev-work page UI, project/time-log domain language, and Convex-backed workflows for project creation and hour logging

## Local Contracts

- Route adapters should stay thin and delegate to this slice.
- Dev-work UI may orchestrate dialogs and Convex calls, but project/time-log rules should stay centralized in this slice or the backend.
- Prefer persisted Convex state over route-local mock data.

## Work Guidance

- Important files:
  - `ui/dev-work-page.tsx`
  - `domain/dev-work.ts`

## Verification

- `npx tsc --noEmit`
- `npx convex dev --once`
- `npx convex function-spec`

## Child DOX Index

- No deeper child DOX docs yet.

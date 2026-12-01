# Cyphersoft CRM Agent Guide

## Purpose

This project is a TanStack Start + React CRM UI that is being migrated from local demo/mock data toward a clean-architecture, feature-sliced structure and a self-hosted Convex backend.

Use this file as the operational guide for future agent work in this repository.

## Current Stack

- Framework: TanStack Start
- UI: React 19
- Routing: `@tanstack/react-router`
- Data client cache: `@tanstack/react-query`
- Styling: Tailwind CSS 4
- Forms: `react-hook-form`
- Validation: `zod`
- Backend target: self-hosted Convex
- Package manager currently used in repo: `npm`

Key scripts in [package.json](./package.json):

- `npm run dev`
- `npm run build`
- `npm run convex:dev`
- `npm run convex:data`
- `npm run convex:function-spec`
- `npx tsc --noEmit`

## Architecture Rules

The project is moving toward clean architecture. Follow the review in [docs/clean-architecture-review.md](./docs/clean-architecture-review.md).

Current intended layering:

- `src/core`
  - shared domain contracts, ports, infrastructure helpers, utilities
- `src/features/<feature>`
  - `domain`
  - `application`
  - `ports`
  - `infrastructure`
  - `ui`
- `src/routes`
  - thin route adapters only

Important rule:

- Do not put business rules back into route files.
- Do not let UI components become the source of truth for data shape or workflow rules.
- Prefer repositories, use cases, and adapters over direct imports from `src/lib/mock-data.ts`.

## Current Refactor Status

The following features already follow the new slice pattern:

- `accounts`
- `orders`
- `products`

Relevant folders:

- [src/features/accounts](./src/features/accounts)
- [src/features/orders](./src/features/orders)
- [src/features/products](./src/features/products)
- [src/core](./src/core)

Current backend state:

- The UI still mostly runs on in-memory/mock-backed repositories.
- Convex is installed and connected, but no real schema/functions/tables have been implemented yet.

## Convex Setup

Convex package:

- `convex@^1.42.1`

Convex config files:

- [convex/convex.config.ts](./convex/convex.config.ts)
- [convex/package.json](./convex/package.json)
- [convex/_generated](./convex/_generated)

Important:

- `convex/_generated/*` is generated output. Do not hand-edit it.
- Regenerate generated files via `npx convex dev` when backend functions/schema change.

## Self-Hosted Convex

This repo is wired for a self-hosted Convex deployment.

Required local env vars are documented in [.env.example](./.env.example):

- `CONVEX_SELF_HOSTED_URL`
- `CONVEX_SELF_HOSTED_ADMIN_KEY`
- `VITE_CONVEX_URL`
- `VITE_CONVEX_SITE_URL`
- `NEXT_PUBLIC_DEPLOYMENT_URL`
- `CONVEX_CLOUD_ORIGIN`
- `CONVEX_SITE_ORIGIN`

Rules:

- Never commit real admin keys or secrets.
- Keep real values only in `.env.local`.
- Use `VITE_*` for browser-visible Convex URLs in this app.
- Do not assume `NEXT_PUBLIC_CONVEX_URL`; this project is TanStack Start/Vite-oriented, not Next.js.

## Verified Convex Behavior

The following has already been verified:

- `npx convex data` can reach the self-hosted deployment.
- `npx convex function-spec` can reach the self-hosted deployment.
- `npx convex dev --once` succeeds when allowed to run outside the sandbox.

Current deployment state at the time of writing:

- No tables in the database
- No Convex functions defined yet

## Known Constraint: Sandbox / esbuild

This repo hit a recurring issue in managed sandboxed sessions:

- `Cannot read directory "../.."`: Access is denied.

This affected:

- `vite build`
- `npx convex dev --once`

Meaning:

- The issue was not a bad Convex install.
- The issue was not bad credentials.
- The issue was local build tooling trying to traverse parent directories that the managed sandbox blocked.

Practical guidance:

- If `convex dev` fails with parent-directory access errors, retry outside the managed sandbox if policy allows.
- Treat this as an execution-environment issue first, not a code issue.

## Where to Integrate Convex in the App

Current app bootstrap:

- Router setup: [src/router.tsx](./src/router.tsx)
- Root route and providers: [src/routes/__root.tsx](./src/routes/__root.tsx)
- Server-only env helper: [src/lib/config.server.ts](./src/lib/config.server.ts)

When adding real Convex client integration:

1. Add a shared Convex client/provider layer.
2. Wire `ConvexProvider` near the root shell/provider tree.
3. Read public Convex URL from `import.meta.env.VITE_CONVEX_URL`.
4. Keep secrets server-only and out of client bundles.
5. Replace in-memory repositories feature by feature instead of doing a big-bang rewrite.

Recommended integration point:

- Add the Convex React provider in `src/routes/__root.tsx` alongside `QueryClientProvider`.

## Data Migration Guidance

Current feature repositories are in-memory and seeded from `src/lib/mock-data.ts`.

When moving a feature to Convex:

1. Preserve the feature folder structure.
2. Keep domain entities and use cases stable.
3. Replace only the infrastructure repository implementation first.
4. Keep UI contracts stable where possible.
5. Avoid mixing Convex query code directly into page components.

Preferred path:

- `mock-data.ts` -> repository adapter -> Convex-backed repository

Avoid:

- direct Convex calls scattered across route components
- feature logic duplicated in UI and backend

## Files to Treat Carefully

- `.env.local`
  - contains local secrets, do not expose
- `convex/_generated/*`
  - generated output, do not hand-edit
- `src/lib/mock-data.ts`
  - still used as seed/demo data; changing shape here can affect multiple features
- `src/routes/*`
  - keep these thin

## Recommended Workflow For Future Agents

For frontend-only changes:

1. Inspect the relevant `src/features/<feature>` slice first.
2. Keep routes thin.
3. Run `npx tsc --noEmit` after changes.

For backend/Convex changes:

1. Confirm `.env.local` contains valid self-hosted values.
2. Add schema/functions under `convex/`.
3. Run `npx convex dev --once` or `npm run convex:dev`.
4. Verify with `npx convex function-spec` and `npx convex data`.
5. Regenerate and keep `convex/_generated` in sync.

For architecture changes:

1. Update feature slice boundaries first.
2. Preserve inward dependency direction.
3. Update [docs/clean-architecture-review.md](./docs/clean-architecture-review.md) if the architecture materially changes.

## Testing / Validation

Preferred validation steps:

- `npx tsc --noEmit`
- `npm run build` if the session allows build tooling to read needed directories
- `npx convex function-spec`
- `npx convex data`

If `build` or `convex dev` fail with filesystem access errors, document that clearly as an environment constraint.

## Current High-Value Next Steps

- Add the first real Convex schema for CRM entities.
- Replace one in-memory repository with a Convex-backed repository end-to-end.
- Introduce a shared Convex provider/client bootstrap in the root app shell.
- Move auth/session persistence to a clearer backend-aware boundary if the project grows beyond demo-mode local storage.
# DOX framework

- DOX is highly performant AGENTS.md hierarchy installed here
- Agent must follow DOX instructions across any edits

## Core Contract

- AGENTS.md files are binding work contracts for their subtrees
- Work products, source materials, instructions, records, assets, and durable docs must stay understandable from the nearest applicable AGENTS.md plus every parent AGENTS.md above it

## Read Before Editing

1. Read the root AGENTS.md
2. Identify every file or folder you expect to touch
3. Walk from the repository root to each target path
4. Read every AGENTS.md found along each route
5. If a parent AGENTS.md lists a child AGENTS.md whose scope contains the path, read that child and continue from there
6. Use the nearest AGENTS.md as the local contract and parent docs for repo-wide rules
7. If docs conflict, the closer doc controls local work details, but no child doc may weaken DOX

Do not rely on memory. Re-read the applicable DOX chain in the current session before editing.

## Update After Editing

Every meaningful change requires a DOX pass before the task is done.

Update the closest owning AGENTS.md when a change affects:

- purpose, scope, ownership, or responsibilities
- durable structure, contracts, workflows, or operating rules
- required inputs, outputs, permissions, constraints, side effects, or artifacts
- user preferences about behavior, communication, process, organization, or quality
- AGENTS.md creation, deletion, move, rename, or index contents

Update parent docs when parent-level structure, ownership, workflow, or child index changes. Update child docs when parent changes alter local rules. Remove stale or contradictory text immediately. Small edits that do not change behavior or contracts may leave docs unchanged, but the DOX pass still must happen.

## Hierarchy

- Root AGENTS.md is the DOX rail: project-wide instructions, global preferences, durable workflow rules, and the top-level Child DOX Index
- Child AGENTS.md files own domain-specific instructions and their own Child DOX Index
- Each parent explains what its direct children cover and what stays owned by the parent
- The closer a doc is to the work, the more specific and practical it must be

## Child Doc Shape

- Create a child AGENTS.md when a folder becomes a durable boundary with its own purpose, rules, responsibilities, workflow, materials, or quality standards
- Work Guidance must reflect the current standards of the project or user instructions; if there are no specific standards or instructions yet, leave it empty
- Verification must reflect an existing check; if no verification framework exists yet, leave it empty and update it when one exists

Default section order:
- Purpose
- Ownership
- Local Contracts
- Work Guidance
- Verification
- Child DOX Index

## Style

- Keep docs concise, current, and operational
- Document stable contracts, not diary entries
- Put broad rules in parent docs and concrete details in child docs
- Prefer direct bullets with explicit names
- Do not duplicate rules across many files unless each scope needs a local version
- Delete stale notes instead of explaining history
- Trim obvious statements, repeated rules, misplaced detail, and warnings for risks that no longer exist

## Closeout

1. Re-check changed paths against the DOX chain
2. Update nearest owning docs and any affected parents or children
3. Refresh every affected Child DOX Index
4. Remove stale or contradictory text
5. Run existing verification when relevant
6. Report any docs intentionally left unchanged and why

## User Preferences

When the user requests a durable behavior change, record it here or in the relevant child AGENTS.md

## Child DOX Index

This project is not yet indexed. Before continuing you must scan the project, build the DOX tree and replace this message with the actual index. Go deep and scan files recursively to properly evaluate complexity and create nested DOX files where needed
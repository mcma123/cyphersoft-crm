# DOX framework

- DOX is installed in this repository.
- AGENTS.md files are binding work contracts for their subtrees.
- Before editing, read the root AGENTS.md and every child AGENTS.md on the path to the target.
- After meaningful changes, update the nearest owning AGENTS.md and any affected parent or child indexes.

## Purpose

This repository is `cyphersoft-crm`, a TanStack Start + React CRM UI that is being migrated from mock data to a clean-architecture, feature-sliced structure with a self-hosted Convex backend.

## Ownership

- Root ownership covers:
  - project-wide architecture and workflow rules
  - environment and backend integration conventions
  - top-level repo structure
  - the Child DOX Index

## Local Contracts

- Keep route files thin. Business rules belong in feature slices, not route adapters.
- Preserve inward dependency direction:
  - `ui` -> `application` -> `ports` / `domain`
  - `infrastructure` implements ports
- Prefer repository adapters and use cases over direct imports from `src/lib/mock-data.ts`.
- `convex/_generated/*` is generated output and must not be hand-edited.
- Real secrets stay in `.env.local`. Never commit real Convex admin keys.
- Calendar provider client secrets, webhook secrets, and the token-encryption key are server-only Convex deployment variables; never expose them through `VITE_*` variables.
- Lead Intelligence Google and Meta OAuth credentials and token-encryption keys are server-only Convex deployment variables. Provider workspace connections remain separate from each other and from per-user Calendar connections.
- Self-hosted calendar OAuth must set `CALENDAR_OAUTH_CALLBACK_ORIGIN` to the public HTTPS Convex HTTP-action origin instead of relying on an internal HTTP `CONVEX_SITE_URL`.
- This app uses Vite/TanStack public env vars:
  - `VITE_CONVEX_URL`
  - `VITE_CONVEX_SITE_URL`
- Do not assume Next.js-specific public env conventions for client integration.
- The self-hosted Convex backend container must advertise its public HTTPS API origin through `CONVEX_CLOUD_ORIGIN` so generated storage URLs are secure. Email clients also normalize same-host storage URLs against the active Convex connection; see `docs/email-storage-deployment.md`.
- Dokploy/Nixpacks deployments should provide `VITE_CONVEX_URL` to both build and runtime environments. The SSR/client fallback also accepts `CONVEX_CLOUD_ORIGIN` and `NEXT_PUBLIC_DEPLOYMENT_URL` for existing self-hosted Convex deployments, and exposes the resolved value to the browser through the root shell.

## Work Guidance

- Frontend stack:
  - TanStack Start
  - React 19
  - TanStack Router
  - TanStack Query
  - Tailwind CSS 4
- Runtime baseline:
  - use Node.js 20 or 22 for local and hosted builds
  - do not rely on Node.js 18 defaults in Dokploy/Nixpacks
  - deploy TanStack Start SSR with a Node runtime, not static Caddy hosting
  - keep `nixpacks.toml` aligned with SSR deployment so Dokploy does not infer static hosting
- Backend target:
  - self-hosted Convex
- Key commands:
  - `npm run dev`
  - `npm run build`
  - `npm run convex:dev`
  - `npm run convex:data`
  - `npm run convex:function-spec`
  - `npm run test:forecast-dashboard`
  - `npm run test:forecast-rules`
  - `npm run test:loss-reasons`
  - `npm run test:lead-sources`
  - `npm run test:dropdown-options`
  - `npm run test:forecast-campaign-value`
  - `npm run test:activity-reporting`
  - `npm run test:quote-delivery`
  - `npm run test:quote-document`
  - `npm run test:customer-statement`
  - `npm run test:quote-email`
  - `npm run test:quote-opportunity`
  - `npm run test:crm-last-activity`
  - `npm run test:next-action-migration`
  - `npm run test:google-lead-forms`
  - `npm run test:meta-lead-forms`
  - `npm run test:bucket-alerts`
  - `npm run test:booking-links`
  - `npm run test:meeting-reminders`
  - `npm run test:meeting-attendees`
  - `npm run test:add-to-calendar`
  - `npm run test:meeting-invite`
  - `npm run test:calendar-meeting-defaults`
  - `npm run test:whatsapp`
  - `npm run test:demo-reschedule-email`
  - `npm run test:schedule-conflicts`
  - `npm run test:calendar-busy`
  - `npm run test:booking-reminders`
  - `npm run test:email-recipients`
  - `npm run test:quote-archive`
  - `npm run test:quote-conversion`
  - `npm run test:quote-allocation`
  - `npm run test:approval-emails`
  - `npm run test:quote-review`
  - `npm run test:quote-pdf-import`
  - `npm run test:deal-bulk-update`
  - `npm run test:deal-demo-confirmation`
  - `npm run test:deal-quote-links`
  - `npm run test:deal-lead-details`
  - `npm run test:global-search`
  - `npm run test:global-search-modules`
  - `npm run test:deal-views`
  - `npm run test:calendar-integrations`
  - `npm run test:calendar-month-range`
  - `npm run test:google-intelligence`
  - `npm run test:meta-intelligence`
  - `npm run test:tracker`
  - `npm run test:lead-product-interest`
  - `npm run test:lead-email-follow-up`
  - `npm run test:lead-whatsapp-follow-up`
  - `npm run test:meta-ad-report`
  - `npm run test:task-access`
  - `npm run test:task-details`
  - `npm run test:task-bulk-status`
  - `npm run test:bulk-email`
  - `npm run test:record-archive`
  - `npm run test:lead-archive`
  - `npm run test:deal-archive`
  - `npm run test:organization-archive`
  - `npm run test:task-archive`
  - `npm run test:account-archive`
  - `npm run test:owner-selection`
  - `npm run test:saved-views`
  - `npm run test:bulk-update`
  - `npm run test:lead-bulk-update`
  - `npm run test:deal-bulk-fields`
  - `npm run test:organization-bulk-fields`
  - `npm run test:contact-bulk-update`
  - `npm run test:task-bulk-fields`
  - `npm run test:demo-bulk-fields`
  - `npm run test:task-views`
  - `npm run test:organization-views`
  - `npm run test:contact-views`
  - `npm run test:account-views`
  - `npm run test:demo-views`
  - `npm run test:demo-details`
  - `npm run test:demo-booking`
  - `npm run test:demo-completion`
  - `npm run test:kanban-drag`
  - `npm run test:contact-details`
  - `npm run test:contact-zoho-import`
  - `npm run test:spreadsheet-import`
  - `npm run test:lead-pagination`
  - `npm run test:lead-views`
  - `npm run test:region-filters`
  - `npm run test:proforma-rule`
  - `npm run test:salesperson-filter`
  - `npm run test:lead-access`
  - `npm run test:organization-pagination`
  - `npm run test:organization-reassignment`
  - `npm run test:lead-reassignment`
  - `npm run test:lead-opportunity`
  - `npm run test:account-organization-migration`
  - `npm run test:crm-record-merge`
  - `npm run test:list-sort`
  - `npm run test:added-period`
  - `npm run test:task-schedule`
  - `npm run test:task-due-filter`
  - `npm run test:lead-notes`
  - `npm run test:province`
  - `npm run test:lead-call`
  - `npm run test:quote-sort`
  - `npm run test:lead-sort`
  - `npm run test:lead-probability`
  - `npm run test:lead-follow-up`
  - `npm run test:lead-bulk-probability`
  - `npm run test:lead-follow-up-tasks`
  - `npm run test:email-signature`
  - `npm run test:email-document`
  - `npm run test:email-templates`
  - `npm run test:email-log`
  - `npx tsc --noEmit`
- Verified Convex behavior:
  - CLI connection to the self-hosted backend works
  - `npx convex data` works
  - `npx convex function-spec` works
  - `npx convex dev --once` works when the command is allowed to run outside the managed sandbox
- Known environment constraint:
  - managed sandboxed sessions may fail with `Cannot read directory "../.."` during Vite or Convex esbuild work
  - treat that as an execution-environment constraint first

## Verification

- Prefer `npx tsc --noEmit` after code changes.
- Run `npm run build` when the session allows build tooling to read needed directories.
- For Convex changes, verify with:
  - `npx convex dev --once`
  - `npx convex function-spec`
  - `npx convex data`

## Child DOX Index

- `src/AGENTS.md`
  - Scope: all app source under `src`
  - Covers source-level boundaries, provider wiring, shared app rules, and source subtree navigation
- `convex/AGENTS.md`
  - Scope: all Convex schema/functions/config/generated files
  - Covers self-hosted backend integration rules and generated-file handling
- `docs/AGENTS.md`
  - Scope: architecture and durable project documentation under `docs`
  - Covers when to update docs and what belongs there

## Notes

- `agent.md` exists as a legacy project guide. The DOX contract for agents now lives in `AGENTS.md`.

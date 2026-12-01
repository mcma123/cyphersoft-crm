# Purpose

This subtree contains durable project documentation.

## Ownership

- Owns architecture reviews and other persistent project docs that should stay accurate as the codebase changes

## Local Contracts

- Keep docs current with durable architecture, workflow, and system-boundary changes.
- Do not use this folder for temporary notes or session diaries.
- Remove stale statements instead of adding historical explanations.

## Work Guidance

- Current key documents:
  - `email-formatting.md` (shared toolbar, document contracts, legacy compatibility, safe rendering, and signature sizing)
  - `email-storage-deployment.md` (public HTTPS Convex storage origin, frontend fallback, and deployment verification)
  - `clean-architecture-review.md`
  - `admin-backend-execution-plan.md`
  - `organization-management-phase-0-discovery.md`
  - `organization-management-phase-9-migration.md`
  - `organization-management-execution-plan.md`
  - `organization-management-rollout-and-recovery.md`
  - `admin-phase-0-discovery.md`
  - `admin-rollout-and-recovery.md`
  - `forecast remodel.md`
  - `calendar-provider-integrations.md`
  - `lead-intelligence-google-integration.md`
  - `lead-intelligence-meta-integration.md`
  - `module-parity-roadmap.md` (phased tracker for bringing Leads-style list features to every module; tick phases as they complete)
- Update this document when:
  - feature boundaries materially change
  - backend responsibility shifts
  - event/job/message contracts materially change
  - the recommended architecture or migration path changes

## Verification

- Verify linked paths and statements against the current repo before updating docs.

## Child DOX Index

- No deeper child DOX docs yet.

# Organization Management Rollout And Recovery

This document covers the current operational path for validating, backing up, rolling out, and recovering the organization management backend in `cyphersoft-crm`.

## Environment Requirements

The operational scripts use values from `.env.local` or process environment variables:

- `CONVEX_SELF_HOSTED_URL`
- `CONVEX_SELF_HOSTED_ADMIN_KEY`
- `VITE_CONVEX_URL`
- `NEXT_PUBLIC_DEPLOYMENT_URL`
- optional:
  - `ORGANIZATION_MANAGEMENT_TEST_ADMIN_USERNAME`
  - `ORGANIZATION_MANAGEMENT_TEST_ADMIN_PASSWORD`
  - `ORGANIZATION_MANAGEMENT_TEST_MEMBER_USERNAME`
  - `ORGANIZATION_MANAGEMENT_TEST_MEMBER_PASSWORD`
  - `ORGANIZATION_MANAGEMENT_BACKUP_OUTPUT_DIR`

The seeded demo users created by the current bootstrap flow are:

- admin: `barry` / `password`
- sales member: `andrew` / `password`
- sales manager: `mike` / `password`

## Validation And Smoke Testing

Run the organization management smoke suite after backend changes:

```bash
npm run test:organization-management:smoke
```

Current smoke coverage:

- verifies organization CRUD and archival against the deployed backend
- verifies contact CRUD and the single-primary-contact rule for an organization
- verifies decision-process persistence and organogram reads
- verifies qualified-lead projection and lead-to-deal conversion with preserved `organizationId`
- verifies task create, update, completion, and recurring-rule persistence
- verifies demo completion and follow-up task generation
- verifies standalone calendar event creation and combined calendar reads
- verifies permission enforcement across `organizations`, `organization-contacts`, `organogram`, `contacts`, `qualified-leads`, `tasks`, `demos`, and `calendar`
- verifies the admin-only organization management snapshot export query

## Backup / Export

Generate a deployment export ZIP before higher-risk organization management releases:

```bash
npm run organization-management:backup
```

Current backup scope:

- full Convex deployment data export through `convex export`
- optional organization-management logical snapshot through `organizationManagementOps:exportOrganizationManagementSnapshot`

The script writes the ZIP export to `backups/` by default, or `ORGANIZATION_MANAGEMENT_BACKUP_OUTPUT_DIR` if configured.

## Rollout Sequence

Recommended sequence for organization management backend releases:

1. Apply code changes.
2. Run `npx convex dev --once`.
3. Run `npx convex function-spec`.
4. Run `npx tsc --noEmit`.
5. Run `npm run test:organization-management:smoke`.
6. If the release changes schema, migrations, or linked CRM records, run `npm run organization-management:backup` first.

## Migration Order

Recommended production migration order:

1. Deploy the schema and function set.
2. Run `organizations.ensureSeedData` only in environments that still depend on the mock bootstrap dataset.
3. Run `organizations.reconcileExistingOrganizationLinks` to backfill `organizationId` into linked leads, deals, quotes, and invoices where names already match durable organizations.
4. Run `leads.backfillQualifiedLeadOrganizationLinks` if qualified leads were loaded before organization records existed.
5. Validate key routes with `npm run test:organization-management:smoke`.

## Recovery Notes

If a release causes organization-management issues:

1. Export the current deployment with `npm run organization-management:backup`.
2. Export a logical snapshot with `organizationManagementOps:exportOrganizationManagementSnapshot` if you need a narrower record set for diffing.
3. Re-deploy the last known-good Convex functions and schema.
4. Re-run `npm run test:organization-management:smoke`.
5. Compare the restored snapshot with the pre-recovery export before making manual record repairs.

Current limitation:

- some existing CRM records can still exist without `organizationId` if their organization names do not reconcile cleanly to `crm_organizations`; those records need manual matching or an explicit import pass

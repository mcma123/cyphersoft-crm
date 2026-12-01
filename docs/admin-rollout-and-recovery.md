# Admin Rollout And Recovery

This document covers the current operational path for bootstrapping, validating, backing up, and recovering the admin backend in `cyphersoft-crm`.

## Environment Requirements

The operational scripts use values from `.env.local` or process environment variables:

- `CONVEX_SELF_HOSTED_URL`
- `CONVEX_SELF_HOSTED_ADMIN_KEY`
- `ADMIN_BOOTSTRAP_SECRET`
- `VITE_CONVEX_URL`
- `NEXT_PUBLIC_DEPLOYMENT_URL`
- optional:
  - `ADMIN_TEST_ADMIN_USERNAME`
  - `ADMIN_TEST_MEMBER_USERNAME`
  - `ADMIN_BACKUP_OUTPUT_DIR`

## First Admin Bootstrap

Use this when a deployment has no users yet:

```bash
npm run admin:bootstrap
```

Current bootstrap behavior:

- calls `adminAuth.bootstrapDemoAuth`
- requires `ADMIN_BOOTSTRAP_SECRET`
- creates the seeded demo users only when the deployment has zero users
- skips safely when users already exist

## Validation And Smoke Testing

Run the admin smoke suite after backend changes:

```bash
npm run test:admin:smoke
```

Current smoke coverage:

- verifies the admin frontend no longer imports `auth-store.ts` on critical admin paths
- verifies admin-only dashboard, settings, audit, and user-management queries are reachable
- creates a temporary user through the real backend
- updates that user profile
- deactivates that user
- verifies canonical audit events were emitted
- verifies a non-admin identity is rejected from admin user queries
- verifies the admin export snapshot query works

## Backup / Export

Generate a deployment export ZIP of the admin backend data:

```bash
npm run admin:backup
```

Current backup scope:

- full Convex deployment data export through `convex export`
- optional admin-only logical snapshot is also available through `adminOps:exportAdminSnapshot` for scripted checks

The script writes the ZIP export to `backups/` by default, or `ADMIN_BACKUP_OUTPUT_DIR` if configured.

## Rollout Sequence

Recommended sequence for admin backend releases:

1. Apply code changes.
2. Run `npx convex dev --once`.
3. Run `npx convex function-spec`.
4. Run `npx tsc --noEmit`.
5. Run `npm run test:admin:smoke`.
6. If needed, run `npm run admin:backup` before high-risk changes.

## Recovery Notes

If a release causes admin-side issues:

1. Export the current admin snapshot if the backend is still reachable.
2. Re-deploy the last known-good Convex function set.
3. Re-run `npm run test:admin:smoke` to verify recovery.
4. Compare the exported snapshot with the recovered state before any manual repair.

Current limitation:

- the admin dashboard query layer is backend-driven, but several CRM metrics still come from the staged mock-data adapter until the broader CRM entity migration is finished

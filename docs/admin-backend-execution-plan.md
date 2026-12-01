# Admin Backend And Database Execution Plan

This document is the execution plan for building the admin-side backend and database for `cyphersoft-crm`.

Rules for using this file:

- Treat each phase as a delivery checkpoint.
- Tick a phase only when its acceptance criteria are implemented and verified.
- Tick individual tasks as they are completed.
- Update this document when scope changes or when implementation reveals a better boundary.

## Current State Summary

- [x] Frontend admin surfaces exist
- [x] Admin dashboard route exists
- [x] Audit logs route exists
- [x] User management UI exists inside settings
- [x] Admin-only login flow exists
- [x] Convex CLI is connected to the self-hosted backend
- [x] Convex project scaffold exists in `convex/`
- [x] Convex schema exists for admin data
- [x] Convex functions exist for admin workflows
- [x] Admin data is persisted in Convex
- [x] Authentication is backed by the server
- [ ] Permissions are enforced by the backend
- [x] Audit logging is durable and queryable from Convex
- [x] Workspace and security settings are durable in Convex

## Scope

This plan covers the admin backend and database only, starting with:

- users
- profiles and permission policies
- sessions/authentication support
- audit logs
- workspace settings
- security settings
- admin dashboard reporting inputs

This plan does not yet cover:

- full CRM entity migration for all sales modules
- external integrations execution
- billing implementation
- production-grade SSO

## Phase 0. Discovery And Target Design

- [x] Confirm the authoritative admin domain model
- [x] Define the first Convex schema for admin capabilities
- [x] Define command/query boundaries for admin use cases
- [x] Define audit event contracts
- [x] Define migration order from local storage to Convex

Acceptance criteria:

- A stable admin glossary exists.
- Admin data ownership is clear.
- Every admin screen maps to one or more backend use cases.

Planned outputs:

- domain glossary
- schema draft
- use case list
- event list

Completed outputs:

- [x] [docs/admin-phase-0-discovery.md](./admin-phase-0-discovery.md)

## Phase 1. Admin Domain Modeling

- [x] Create `admin` feature slice structure in source code
- [x] Define `User` entity
- [x] Define `Profile` / role policy model
- [x] Define `PermissionPolicy` model or equivalent contract
- [x] Define `Session` model
- [x] Define `AuditEvent` model
- [x] Define `WorkspaceSettings` model
- [x] Define `SecuritySettings` model

Acceptance criteria:

- The admin domain no longer depends on `src/lib/auth-store.ts` shape.
- Role/profile semantics are centralized.
- Audit event meaning is explicit and versionable.

Completed outputs:

- [x] `src/features/admin/`
- [x] `src/features/admin/domain/admin-user.ts`
- [x] `src/features/admin/domain/admin-profile.ts`
- [x] `src/features/admin/domain/permission-policy.ts`
- [x] `src/features/admin/domain/admin-session.ts`
- [x] `src/features/admin/domain/admin-audit-event.ts`
- [x] `src/features/admin/domain/admin-settings.ts`

## Phase 2. Convex Schema Foundation

- [x] Create Convex schema file for admin domain tables
- [x] Add `users` table
- [x] Add `audit_events` table
- [x] Add `workspace_settings` table
- [x] Add `security_settings` table
- [x] Add supporting indexes for username, profile, actor, and event time
- [x] Decide whether sessions are stored directly in Convex or issued via signed token/session adapter

Suggested first tables:

- `users`
- `audit_events`
- `workspace_settings`
- `security_settings`

Suggested first indexes:

- `users.by_username`
- `users.by_profileKey`
- `audit_events.by_occurredAt`
- `audit_events.by_actorUserId`

Acceptance criteria:

- Schema is deployable with `npx convex dev --once`.
- Core admin entities are represented durably.

Phase 2 decision:

- Sessions will not be stored as a first-phase Convex table.
- The current plan is to use a signed token or session adapter in Phase 4, with Convex-backed revocation and audit state added when authentication is implemented.

Completed outputs:

- [x] `convex/schema.ts`

## Phase 3. Admin Repositories And Ports

- [x] Create admin repository interfaces in application/core layer
- [x] Create `UserRepository`
- [x] Create `AuditLogRepository`
- [x] Create `SettingsRepository`
- [x] Create backend permission service port
- [x] Create password/auth adapter port if authentication remains custom
- [x] Implement Convex-backed repositories

Acceptance criteria:

- UI and use cases can depend on interfaces instead of local storage.
- Local storage is no longer the authoritative data store for admin features.

Completed outputs:

- [x] `src/features/admin/ports/`
- [x] `src/features/admin/application/admin-backend-dependencies.ts`
- [x] `src/features/admin/infrastructure/convex-user-repository.ts`
- [x] `src/features/admin/infrastructure/convex-audit-log-repository.ts`
- [x] `src/features/admin/infrastructure/convex-settings-repository.ts`
- [x] `src/features/admin/infrastructure/static-permission-service.ts`

## Phase 4. Authentication And Session Backend

- [x] Replace local-storage-only sign-in as source of truth
- [x] Implement server-backed admin sign-in flow
- [x] Implement password storage strategy
- [x] Implement password hashing and verification
- [x] Implement admin-only access checks in backend functions
- [x] Define session/token lifecycle
- [x] Implement sign-out / session invalidation path
- [x] Add failed-login and successful-login audit logging

Acceptance criteria:

- Admin sign-in is validated by the backend.
- Plaintext passwords are not stored.
- Session state is enforceable outside the browser.

Phase 4 implementation notes:

- Convex Auth now owns session and token lifecycle through `authSessions`, `authRefreshTokens`, and the generated JWT/JWKS configuration.
- The app uses a custom Convex Auth credentials provider so username/password sign-in remains aligned with the admin domain model and profile-based authorization.
- Admin portal sign-in is rejected server-side for non-admin profiles.
- Bootstrap auth users were seeded onto the self-hosted deployment after deployment.

Completed outputs:

- [x] `convex/auth.ts`
- [x] `convex/auth.config.ts`
- [x] `convex/http.ts`
- [x] `convex/adminAuth.ts`
- [x] `src/lib/convex-client.ts`
- [x] `src/lib/use-session.ts`

## Phase 5. User Management Use Cases

- [x] Implement `ListUsers`
- [x] Implement `CreateUser`
- [x] Implement `UpdateUserProfile`
- [x] Implement `DeactivateUser` or `DeleteUser` policy
- [x] Implement username uniqueness enforcement
- [x] Implement last-updated / created-by tracking
- [x] Implement audit events for user lifecycle changes

Acceptance criteria:

- Settings user management no longer calls `src/lib/auth-store.ts` directly.
- User CRUD behavior is durable and auditable.

Phase 5 implementation notes:

- User management now runs through `convex/adminUsers.ts` with admin-gated list, create, profile-update, and deactivate flows.
- User creation goes through Convex Auth account creation so passwords are hashed in the auth account store instead of being stored in browser state.
- Deactivation invalidates the target user's sessions and prevents last-admin lockout.
- The settings screen now reads and writes user state directly against Convex.

Completed outputs:

- [x] `convex/adminUsers.ts`
- [x] `src/routes/settings.tsx`

## Phase 6. Audit Logging Backend

- [x] Replace local audit event storage with Convex persistence
- [x] Define canonical admin event types
- [x] Log authentication events
- [x] Log user management events
- [x] Log permission/profile changes
- [x] Log settings changes
- [x] Implement paginated audit log query
- [x] Add filtering by actor, event type, and date

Suggested first event types:

- `auth.signin`
- `auth.signout`
- `auth.signin_failed`
- `user.created`
- `user.profile_changed`
- `user.deleted` or `user.deactivated`
- `settings.workspace_updated`
- `settings.security_updated`

Acceptance criteria:

- Audit logs survive reloads and devices.
- Admin audit log screen reads from backend queries.

Phase 6 implementation notes:

- Canonical audit event types are now centralized and reused by a shared audit append helper.
- Authentication and user-management flows now write durable events through the shared audit contract.
- The audit log screen now uses backend filters for actor, event type, and date, with paged results instead of a fixed recent-events list.
- Settings audit events now have a backend helper contract ready for Phase 7 settings mutations.

Completed outputs:

- [x] `convex/adminAudit.lib.ts`
- [x] `convex/adminAudit.ts`
- [x] `src/routes/audit-logs.tsx`

## Phase 7. Workspace And Security Settings Backend

- [x] Implement `GetWorkspaceSettings`
- [x] Implement `UpdateWorkspaceSettings`
- [x] Implement `GetSecuritySettings`
- [x] Implement `UpdateSecuritySettings`
- [x] Define validation rules for organization metadata
- [x] Define validation rules for security toggles
- [x] Add audit logging for settings updates

Acceptance criteria:

- Workspace and security settings are durable.
- Changes are backend-validated and auditable.

Phase 7 implementation notes:

- Workspace and security settings now read and write through `convex/adminSettings.ts`.
- Backend validation now enforces company name length, URL/hostname parsing, ISO-style currency codes, valid IANA time zones, and bounded idle-timeout values.
- Settings updates now emit durable audit events with previous-state metadata for review.

Completed outputs:

- [x] `convex/adminSettings.ts`
- [x] `src/routes/settings.tsx`

## Phase 8. Admin Dashboard Query Layer

- [x] Define dashboard query contract
- [x] Replace admin KPI calculations from `mock-data.ts`
- [x] Create backend query for team member counts
- [x] Create backend query for active deals summary
- [x] Create backend query for pipeline summary
- [x] Create backend query for overdue task summary
- [x] Create backend query for per-user workload aggregation
- [x] Create backend query for recent activity feed

Important dependency note:

- This phase depends on broader CRM entity migration.
- For now, use a staged adapter strategy if deals, leads, and tasks are not yet in Convex.

Acceptance criteria:

- Admin dashboard data comes from backend query contracts, even if some downstream CRM data is still transitional.

Phase 8 implementation notes:

- The admin dashboard now reads through `convex/adminDashboard.ts` instead of calculating KPI state directly in the route.
- Because deals, leads, tasks, and activity are not yet fully migrated to Convex, the dashboard uses a staged backend adapter that joins live Convex users with transitional CRM seed data.
- The route was reduced to a thin adapter and the admin dashboard page moved into the admin feature UI boundary.

Completed outputs:

- [x] `convex/adminDashboard.ts`
- [x] `src/features/admin/ui/admin-dashboard-page.tsx`
- [x] `src/routes/admin.tsx`

## Phase 9. Frontend Integration Swap

- [x] Introduce shared Convex provider/client wiring at app root
- [x] Replace admin login UI calls with backend use cases
- [x] Replace settings user management UI calls with backend use cases
- [x] Replace audit log UI calls with backend queries
- [x] Replace admin dashboard UI data sources with backend queries
- [x] Remove admin dependence on local storage as source of truth

Acceptance criteria:

- Admin UI is reading and writing against Convex-backed data paths.
- Browser local storage is no longer the authoritative admin backend.

Phase 9 implementation notes:

- Critical admin runtime paths now use Convex-backed auth/session, settings, audit, user-management, and dashboard queries.
- The admin smoke suite now asserts that key admin files no longer import `auth-store.ts`.

## Phase 10. Validation, Security Hardening, And Rollout

- [x] Add schema-level validation
- [x] Add use-case tests for admin workflows
- [x] Add permission enforcement tests
- [x] Add audit event contract tests
- [x] Add migration tests for seed/local users if needed
- [x] Add operational admin bootstrap path for first admin user
- [x] Add backup/export approach for admin tables
- [x] Document rollout and recovery steps

Acceptance criteria:

- Core admin backend workflows are tested.
- The first admin bootstrap path is documented and safe.
- The admin module can be used without relying on local browser state as the source of truth.

Phase 10 implementation notes:

- Schema validation was tightened for admin audit event types and aggregate types in `convex/schema.ts`.
- A repo-native smoke suite now validates admin workflows against the deployed backend using `ConvexHttpClient` and deployment admin auth.
- The smoke suite also verifies permission rejection for a non-admin identity and checks that critical admin paths no longer import `auth-store.ts`.
- Operational scripts now exist for first-admin bootstrap and JSON backup export.
- Rollout and recovery steps are documented in a dedicated admin operations document.

Completed outputs:

- [x] `convex/adminOps.ts`
- [x] `scripts/admin-backend-smoke.mjs`
- [x] `scripts/bootstrap-admin.mjs`
- [x] `scripts/export-admin-backup.mjs`
- [x] `docs/admin-rollout-and-recovery.md`

## Recommended Implementation Order

- [x] Phase 0. Discovery And Target Design
- [x] Phase 1. Admin Domain Modeling
- [x] Phase 2. Convex Schema Foundation
- [x] Phase 3. Admin Repositories And Ports
- [x] Phase 4. Authentication And Session Backend
- [x] Phase 5. User Management Use Cases
- [x] Phase 6. Audit Logging Backend
- [x] Phase 7. Workspace And Security Settings Backend
- [x] Phase 8. Admin Dashboard Query Layer
- [x] Phase 9. Frontend Integration Swap
- [x] Phase 10. Validation, Security Hardening, And Rollout

## Current Implementation Risks To Resolve

- [ ] Plaintext password storage in current demo auth model
- [ ] Permissions enforced only in client-side code paths
- [x] Audit logs stored in browser local storage
- [x] User management state stored in browser local storage
- [ ] Admin dashboard metrics derived from mock data instead of durable backend state
- [x] Settings panels not yet backed by durable persistence

## First Concrete Build Slice Recommendation

Start with this smallest end-to-end backend slice:

- [x] Create Convex schema for `users` and `audit_events`
- [x] Implement `ListUsers`
- [x] Implement `CreateUser`
- [x] Implement `UpdateUserProfile`
- [x] Persist `auth.signin` and `user.created` events
- [x] Rewire Settings > User management to read/write via Convex

Why this slice first:

- It removes the highest-risk admin local-storage dependency.
- It creates the core identity and audit foundation needed by later phases.
- It gives the app its first real admin backend without requiring full CRM migration first.

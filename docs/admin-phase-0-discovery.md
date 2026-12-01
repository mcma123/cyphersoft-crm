# Admin Backend Phase 0 Discovery And Target Design

This document completes Phase 0 for the admin backend and database work in `cyphersoft-crm`.

It defines:

- the authoritative admin domain model
- the first Convex schema draft
- command/query boundaries for admin use cases
- audit event contracts
- the migration order from local storage to Convex

## 1. Current Admin Surface Analysis

Current admin-related UI surfaces:

- `src/routes/admin.tsx`
  - admin dashboard
  - team workload metrics
  - workspace-wide activity summary
- `src/routes/audit-logs.tsx`
  - audit event list
- `src/routes/admin-login.tsx`
  - admin-only sign-in path
- `src/routes/settings.tsx`
  - user management
  - workspace settings
  - security settings
  - integrations and billing placeholders

Current backend/storage behavior:

- users are stored in browser local storage
- sessions are stored in browser local storage
- audit events are stored in browser local storage
- admin permissions are evaluated client-side from static profile matrices
- dashboard metrics are computed from mock CRM data

Primary backend gaps:

- no durable user store
- no secure password handling
- no server-enforced permissions
- no durable audit log
- no backend settings persistence
- no backend query model for admin reporting

## 2. Authoritative Admin Domain Model

### Core Entities

#### User

Represents a workspace identity that can sign in and operate within the CRM.

Suggested fields:

- `id`
- `fullName`
- `username`
- `passwordHash`
- `status`
- `profileId`
- `initials`
- `createdAt`
- `createdByUserId`
- `updatedAt`
- `updatedByUserId`
- `lastLoginAt`
- `isBootstrapAdmin`

Suggested statuses:

- `active`
- `invited`
- `disabled`

#### Profile

Represents a named bundle of access rules and business visibility.

Suggested profile records:

- `sales_only`
- `sales_plus_development`
- `product_stock_manager`
- `sales_manager`
- `admin`

Profile is the business-facing label. Permission policy is the machine-readable capability set.

#### Permission Policy

Represents the authoritative capability matrix used by backend checks.

Suggested structure:

- `moduleKey`
- `allowedActions`

Authoritative rule:

- Backend permission checks must not rely on UI-only gating.

#### Session

Represents an authenticated access context for a signed-in user.

Suggested fields:

- `id`
- `userId`
- `issuedAt`
- `expiresAt`
- `revokedAt`
- `ipAddress`
- `userAgent`
- `kind`

Suggested kinds:

- `team`
- `admin`

Decision note:

- Session persistence may live in Convex or in a signed token/session adapter with Convex-backed revocation and audit state.

#### Audit Event

Represents an immutable fact about a meaningful admin or security action.

Suggested fields:

- `id`
- `occurredAt`
- `actorUserId`
- `actorDisplayName`
- `eventType`
- `aggregateType`
- `aggregateId`
- `detail`
- `data`
- `metadata`

#### Workspace Settings

Represents organization-level settings visible in the settings screen.

Suggested fields:

- `id`
- `companyName`
- `website`
- `currency`
- `timeZone`
- `updatedAt`
- `updatedByUserId`

#### Security Settings

Represents organization-level security defaults.

Suggested fields:

- `id`
- `requireStrongPasswords`
- `requireTwoFactorAuth`
- `autoSignOutMinutes`
- `updatedAt`
- `updatedByUserId`

## 3. Domain Glossary

- `User`: a workspace identity
- `Profile`: the named role a user is assigned
- `Permission policy`: the machine-readable action matrix derived from profile configuration
- `Session`: an authenticated access context
- `Audit event`: an immutable record of a meaningful action
- `Workspace settings`: organization metadata and defaults
- `Security settings`: security controls applied at workspace scope
- `Admin portal`: the restricted sign-in and admin-only surfaces
- `Bootstrap admin`: the first or protected admin account used to guarantee recoverability

## 4. Screen To Use Case Mapping

### Admin Login

Screen:

- `src/routes/admin-login.tsx`

Required backend use cases:

- `SignInAdmin`
- `SignOutUser`
- `RecordAuthEvent`
- `ValidateAdminAccess`

### Settings > User Management

Screen:

- `src/routes/settings.tsx`

Required backend use cases:

- `ListUsers`
- `CreateUser`
- `UpdateUserProfile`
- `DeactivateUser` or `DeleteUser`
- `EnsureUniqueUsername`
- `RecordUserAdminEvent`

### Audit Logs

Screen:

- `src/routes/audit-logs.tsx`

Required backend use cases:

- `ListAuditEvents`
- `FilterAuditEvents`

### Workspace Settings

Screen:

- `src/routes/settings.tsx`

Required backend use cases:

- `GetWorkspaceSettings`
- `UpdateWorkspaceSettings`
- `RecordSettingsEvent`

### Security Settings

Screen:

- `src/routes/settings.tsx`

Required backend use cases:

- `GetSecuritySettings`
- `UpdateSecuritySettings`
- `RecordSettingsEvent`

### Admin Dashboard

Screen:

- `src/routes/admin.tsx`

Required backend queries:

- `GetAdminOverview`
- `GetTeamWorkload`
- `GetRecentWorkspaceActivity`

Dependency note:

- These queries depend on broader CRM data migration for deals, leads, tasks, and activity.

## 5. First Convex Schema Draft

This is the recommended first durable schema boundary for the admin backend.

### `users`

Suggested fields:

- `fullName: string`
- `username: string`
- `passwordHash: string`
- `status: "active" | "invited" | "disabled"`
- `profileKey: string`
- `initials: string`
- `createdAt: string`
- `createdByUserId?: Id<"users">`
- `updatedAt?: string`
- `updatedByUserId?: Id<"users">`
- `lastLoginAt?: string`
- `isBootstrapAdmin?: boolean`

Suggested indexes:

- `by_username`
- `by_profileKey`
- `by_status`

### `audit_events`

Suggested fields:

- `occurredAt: string`
- `actorUserId?: Id<"users">`
- `actorDisplayName: string`
- `eventType: string`
- `aggregateType: string`
- `aggregateId: string`
- `detail: string`
- `data?: any`
- `metadata?: any`

Suggested indexes:

- `by_occurredAt`
- `by_actorUserId`
- `by_eventType`

### `workspace_settings`

Suggested fields:

- `companyName: string`
- `website: string`
- `currency: string`
- `timeZone: string`
- `updatedAt: string`
- `updatedByUserId?: Id<"users">`

Suggested indexes:

- no special index needed initially if this is a singleton record

### `security_settings`

Suggested fields:

- `requireStrongPasswords: boolean`
- `requireTwoFactorAuth: boolean`
- `autoSignOutMinutes: number`
- `updatedAt: string`
- `updatedByUserId?: Id<"users">`

Suggested indexes:

- no special index needed initially if this is a singleton record

### Deferred Tables

Not required in the first admin slice, but likely needed later:

- `sessions`
- `permission_policies`
- `integrations`

## 6. Command And Query Boundaries

### Commands / Mutations

- `createUser`
- `updateUserProfile`
- `deactivateUser`
- `signInAdmin`
- `signOutUser`
- `updateWorkspaceSettings`
- `updateSecuritySettings`
- `recordAuditEvent`

### Queries

- `listUsers`
- `getUserByUsername`
- `getAuditEvents`
- `getWorkspaceSettings`
- `getSecuritySettings`
- `getAdminOverview`
- `getTeamWorkload`
- `getRecentWorkspaceActivity`

### Internal Use Cases

- `enforcePermission`
- `hashPassword`
- `verifyPassword`
- `appendAuditEvent`
- `ensureBootstrapAdminExists`

## 7. Audit Event Contract Draft

Recommended canonical shape:

```json
{
  "id": "evt_123",
  "occurredAt": "2026-07-11T10:00:00.000Z",
  "actorUserId": "u1",
  "actorDisplayName": "Barry",
  "eventType": "user.created",
  "aggregateType": "user",
  "aggregateId": "u9",
  "detail": "Created user Jane Doe with profile Sales Only",
  "data": {
    "userId": "u9",
    "profileKey": "sales_only"
  },
  "metadata": {
    "source": "admin.settings.users"
  }
}
```

Recommended first event types:

- `auth.signin`
- `auth.signout`
- `auth.signin_failed`
- `user.created`
- `user.profile_changed`
- `user.disabled`
- `user.deleted`
- `settings.workspace_updated`
- `settings.security_updated`

## 8. Migration Order From Local Storage To Convex

Recommended migration order:

1. `users`
2. `audit_events`
3. `workspace_settings`
4. `security_settings`
5. `sessions`
6. admin dashboard query inputs

Reasoning:

- `users` and `audit_events` remove the highest-risk admin state from browser storage.
- settings depend on authenticated admin workflows and audit logging.
- session strategy should be decided after the first durable identity slice is in place.
- dashboard queries should follow once source CRM data is being migrated or adapted.

## 9. Phase 0 Decisions

- Use profile keys as durable backend identifiers instead of UI-only labels.
- Treat permission enforcement as a backend responsibility, with UI checks remaining advisory only.
- Treat audit logging as an immutable append-only stream.
- Start admin backend execution with `users` and `audit_events`.
- Keep the first implementation slice small and end-to-end rather than designing the entire CRM backend first.

## 10. Recommended Next Action

Start Phase 1 and Phase 2 together for the first slice:

- create an `admin` feature slice
- define `User`, `Profile`, `Session`, and `AuditEvent` domain models
- create initial Convex schema for:
  - `users`
  - `audit_events`
- then implement:
  - `ListUsers`
  - `CreateUser`
  - `UpdateUserProfile`

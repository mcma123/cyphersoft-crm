# Organization Management Execution Plan

This document is the execution plan for building the backend and database for the organization management section of `cyphersoft-crm`.

Rules for using this file:

- Treat each phase as a delivery checkpoint.
- Tick a phase only when its acceptance criteria are implemented and verified.
- Tick individual tasks as they are completed.
- Update this document when scope changes or implementation reveals a better boundary.

## Current State Summary

- [x] Frontend routes exist for `organizations`, `organization-contacts`, `organogram`, `contacts`, `qualified-leads`, `tasks`, `demos`, and `calendar`
- [x] Sidebar navigation and permission keys already include the organization management modules
- [x] Convex auth, admin, accounts, leads, deals, quotes, and invoices backends already exist as reference patterns
- [x] `qualified-leads` now runs as a Convex projection over `crm_leads` with organization linkage and deal conversion
- [x] Dedicated organization management Convex schema exists for organization records, contacts, decision processes, tasks, demos, calendar events, and `organizationId` CRM links
- [x] Shared repository contracts and Convex-backed organization management adapters exist in feature slices
- [x] Shared backend access gates exist for organization management modules in `convex/organizationManagementAccess.ts`
- [x] Organization management Convex functions now exist for organization listing, detail, create, update, archive, and options
- [x] Organization management feature slices exist for organizations, contacts, tasks, demos, and calendar domain modeling
- [x] Organization management screens no longer read directly from `src/lib/mock-data.ts`
- [x] Organization contacts and general contacts are now unified behind a durable contact model
- [x] Organogram data is now durable and queryable from Convex
- [x] Tasks, demos, and calendar entries are now durable and linked through backend workflows

## Scope

This plan covers the backend and database for these organization management modules:

- organizations
- organization contacts
- organogram
- contacts
- qualified leads
- tasks
- demos
- calendar

This plan also covers the relationships those modules need with existing backend capabilities:

- `crm_leads`
- `crm_deals`
- `crm_quotes`
- `crm_invoices`
- authenticated users and ownership
- admin permissions
- audit logging where operationally important

This plan does not yet cover:

- email or WhatsApp delivery execution for organization contacts
- external calendar sync with Google or Microsoft
- marketing automation journeys
- full replacement of generic `crm_accounts` outside organization-focused flows

## Target Backend Shape

The target design should follow these backend decisions:

- `qualified-leads` should be a filtered query over durable lead records, not a separate table.
- `organogram` should be a derived view over organization contacts plus a per-organization decision-process record.
- organizations should be modeled as a first-class domain table instead of forcing organization-specific fields into `crm_accounts`.
- contacts should move to one durable contact model with optional links to an organization, account, lead, or deal.
- tasks should support polymorphic links so they can be created from organizations, contacts, leads, demos, deals, quotes, or calendar workflows.
- calendar should be a query layer that combines durable meetings, demo schedules, and task reminders instead of remaining a disconnected mock list.

Suggested first tables:

- `crm_organizations`
- `crm_contacts`
- `crm_organization_decision_processes`
- `crm_tasks`
- `crm_demos`
- `crm_calendar_events`

Suggested first relationship extensions to existing tables:

- optional `organizationId` on `crm_leads`
- optional `organizationId` on `crm_deals`
- optional `organizationId` on `crm_quotes`
- optional `organizationId` on `crm_invoices`

## Phase 0. Discovery And Target Design

- [x] Confirm the authoritative organization domain model
- [x] Decide where organization data ends and generic CRM account data begins
- [x] Define the canonical relationship between organizations, contacts, leads, demos, tasks, and calendar events
- [x] Decide whether `contacts` becomes a single shared contact table with projections for organization and non-organization views
- [x] Define the target lifecycle for an organization from prospect to active customer
- [x] Define the target lifecycle for demos from scheduled to follow-up or deal conversion
- [x] Define the target lifecycle for tasks from creation to completion or auto-generation
- [x] Define the data ownership rules for organization records, linked sales users, and admin overrides
- [x] Define migration order from `src/lib/mock-data.ts` to Convex-backed queries and mutations

Acceptance criteria:

- Every organization management route maps to one or more backend use cases.
- Canonical ownership of organization, contact, task, demo, and calendar data is clear.
- No module depends on a fuzzy or duplicated definition of an organization contact.

Planned outputs:

- organization domain glossary
- entity relationship draft
- use case inventory
- migration order

Completed outputs:

- [x] [docs/organization-management-phase-0-discovery.md](./organization-management-phase-0-discovery.md)

## Phase 1. Organization Domain Modeling

- [x] Create a `organizations` feature slice for organization master data and organogram-related backend adapters
- [x] Create a `contacts` feature slice or shared CRM contact slice for durable people records
- [x] Create a `tasks` feature slice for activity work items
- [x] Create a `demos` feature slice for organization demo scheduling and outcomes
- [x] Create a `calendar` feature slice or query adapter for combined scheduling views
- [x] Extend the existing `leads` slice with organization-linking contracts needed by `qualified-leads`
- [x] Define `Organization` entity
- [x] Define `OrganizationStatus` contract
- [x] Define `OrganizationType` contract
- [x] Define `OrganizationDecisionProcess` entity
- [x] Define `Contact` entity with organization/account linkage
- [x] Define `ContactRole`, `DecisionRole`, and `InfluenceLevel` contracts
- [x] Define `Task` entity with linked-record reference contract
- [x] Define `Demo` entity with scheduling and outcome contracts
- [x] Define `CalendarEvent` projection contract

Acceptance criteria:

- Organization management business rules no longer live only in route files.
- Shared organization/contact/task/demo vocabulary is explicit and versionable.
- The target entities support both current screens and backend-driven workflows.

Completed outputs:

- [x] `src/features/organizations/`
- [x] `src/features/contacts/`
- [x] `src/features/tasks/`
- [x] `src/features/demos/`
- [x] `src/features/calendar/`
- [x] `src/features/leads/domain/lead-organization-link.ts`

## Phase 2. Convex Schema Foundation

- [x] Add `crm_organizations` table
- [x] Add `crm_contacts` table
- [x] Add `crm_organization_decision_processes` table
- [x] Add `crm_tasks` table
- [x] Add `crm_demos` table
- [x] Add `crm_calendar_events` table
- [x] Add optional `organizationId` linkage to `crm_leads`
- [x] Add optional `organizationId` linkage to `crm_deals`
- [x] Add optional `organizationId` linkage to `crm_quotes`
- [x] Add optional `organizationId` linkage to `crm_invoices`
- [x] Add indexes for organization name, owner, status, and region
- [x] Add indexes for contacts by organization, email, primary-contact flag, decision role, and influence
- [x] Add indexes for decision processes by organization
- [x] Add indexes for tasks by owner, due date, status, linked entity, and reminder time
- [x] Add indexes for demos by organization, date, status, salesperson, and follow-up date
- [x] Add indexes for calendar events by event date, owner, and source type

Suggested first indexes:

- `crm_organizations.by_name`
- `crm_organizations.by_ownerName`
- `crm_organizations.by_status`
- `crm_organizations.by_region`
- `crm_contacts.by_organizationId`
- `crm_contacts.by_email`
- `crm_organization_decision_processes.by_organizationId`
- `crm_tasks.by_ownerName`
- `crm_tasks.by_dueDate`
- `crm_demos.by_organizationId`
- `crm_demos.by_scheduledDate`
- `crm_calendar_events.by_startAt`

Acceptance criteria:

- Schema is deployable with `npx convex dev --once`.
- Organization management entities are represented durably with stable lookup paths.
- The schema supports current UI filters without full-table scans as the default query strategy.

Completed outputs:

- [x] `convex/schema.ts`

## Phase 3. Repositories, Ports, And Access Rules

- [x] Define repository interfaces for organizations
- [x] Define repository interfaces for contacts
- [x] Define repository interfaces for tasks
- [x] Define repository interfaces for demos
- [x] Define repository interfaces for calendar queries
- [x] Define query contracts for qualified leads
- [x] Define permission gates for organization viewers, editors, and deleters
- [x] Define permission gates for contact viewers and editors
- [x] Define permission gates for task and demo editors
- [x] Define ownership and reassignment rules for records assigned to sales users
- [x] Implement Convex-backed repositories and module entry points
- [x] Reuse existing auth and profile checks instead of introducing parallel authorization logic

Acceptance criteria:

- UI modules can depend on stable interfaces instead of `mock-data.ts`.
- Permission checks are enforced in backend functions for every write path.
- Record ownership rules are consistent with the existing Convex auth model.

Completed outputs:

- [x] `src/features/organizations/ports/`
- [x] `src/features/contacts/ports/`
- [x] `src/features/tasks/ports/`
- [x] `src/features/demos/ports/`
- [x] `src/features/calendar/ports/`
- [x] `src/features/leads/ports/qualified-lead-query-service.ts`
- [x] `src/features/organizations/infrastructure/`
- [x] `src/features/contacts/infrastructure/convex-contact-repository.ts`
- [x] `src/features/tasks/infrastructure/convex-task-repository.ts`
- [x] `src/features/demos/infrastructure/convex-demo-repository.ts`
- [x] `src/features/calendar/infrastructure/convex-calendar-query-service.ts`
- [x] `src/features/leads/infrastructure/convex-qualified-lead-query-service.ts`
- [x] `convex/organizationManagementAccess.ts`

## Phase 4. Organizations Backend

- [x] Implement `ListOrganizations`
- [x] Implement `GetOrganizationDetail`
- [x] Implement `CreateOrganization`
- [x] Implement `UpdateOrganization`
- [x] Implement `ArchiveOrganization` or `MarkOrganizationLost`
- [x] Implement organization filters for region, type, owner, and status
- [x] Implement search by organization name, location, and main contact details
- [x] Implement organization summary KPI query for total organizations, active customers, engaged, at risk, and total learners
- [x] Implement durable grade-band and current-solution storage
- [x] Implement stable organization ownership fields and created-by / updated-by tracking
- [x] Decide and implement how organizations relate to existing `crm_accounts`
- [x] Add audit events for organization lifecycle changes

Acceptance criteria:

- `/organizations` reads from Convex-backed queries.
- The organization detail panel is backed by durable organization records instead of inline mock joins.
- Organization status and ownership changes are auditable.

Completed outputs:

- [x] `convex/organizations.ts`
- [x] `convex/adminAudit.lib.ts`
- [x] `convex/schema.ts`
- [x] `src/routes/organizations.tsx`
- [x] `src/features/admin/domain/admin-audit-event.ts`

## Phase 5. Contacts And Organogram Backend

- [x] Implement `ListContacts`
- [x] Implement `ListOrganizationContacts`
- [x] Implement `CreateContact`
- [x] Implement `UpdateContact`
- [x] Implement `DeleteContact` or `ArchiveContact`
- [x] Implement primary-contact rules per organization
- [x] Implement durable decision role, influence, department, and preferred communication fields
- [x] Implement contact search by name, organization, email, phone, and role
- [x] Implement `GetOrganizationDecisionProcess`
- [x] Implement `CreateOrUpdateOrganizationDecisionProcess`
- [x] Implement organogram query that groups contacts into decision buckets for an organization
- [x] Implement risks, blockers, expected decision date, and sign-off chain persistence
- [x] Replace the route-level organogram derivation from `mock-data.ts`
- [x] Add audit events for contact and decision-process changes

Acceptance criteria:

- `/organization-contacts`, `/contacts`, and `/organogram` are driven by durable backend queries.
- Organization contact data is not duplicated across separate browser-only stores.
- Organogram output is reproducible from backend records.

Completed outputs:

- [x] `convex/contacts.ts`
- [x] `convex/organizationManagementAccess.ts`
- [x] `convex/adminAudit.lib.ts`
- [x] `convex/schema.ts`
- [x] `src/routes/organization-contacts.tsx`
- [x] `src/routes/contacts.tsx`
- [x] `src/routes/organogram.tsx`
- [x] `src/components/entity-form-dialog.tsx`
- [x] `src/features/admin/domain/admin-audit-event.ts`

## Phase 6. Qualified Leads And Organization Linkage

- [x] Extend the existing leads backend so a lead can optionally link to a `organizationId`
- [x] Define organization-specific lead qualification rules and score threshold strategy
- [x] Backfill or infer organization links for existing lead records where possible
- [x] Implement `ListQualifiedLeads` as a Convex query over `crm_leads`
- [x] Implement filters for owner, source, score band, organization, and conversion status
- [x] Implement conversion flows from qualified lead to organization-linked deal
- [x] Ensure lead conversion keeps organization linkage when a deal is created
- [x] Add summary KPIs for qualified-lead count, average score, and pipeline potential
- [x] Replace `/qualified-leads` dependency on `qualifiedLeads = leads.filter(...)` in `mock-data.ts`
- [x] Add audit events for qualification and conversion actions if those events are needed operationally

Acceptance criteria:

- `qualified-leads` is a backend projection, not a separate persisted copy.
- Lead-to-deal conversion preserves organization context.
- The route can be removed from direct dependence on mock lead arrays.

Completed outputs:

- [x] `convex/leads.ts`
- [x] `convex/deals.ts`
- [x] `convex/adminAudit.lib.ts`
- [x] `convex/schema.ts`
- [x] `src/routes/qualified-leads.tsx`
- [x] `src/features/leads/ports/qualified-lead-query-service.ts`
- [x] `src/features/leads/infrastructure/convex-qualified-lead-query-service.ts`
- [x] `src/features/organizations/infrastructure/convex-organization-mappers.ts`

## Phase 7. Tasks, Demos, And Calendar Backend

- [x] Implement `ListTasks`
- [x] Implement `CreateTask`
- [x] Implement `UpdateTask`
- [x] Implement `CompleteTask`
- [x] Implement `DeleteTask` or `CancelTask`
- [x] Implement task scope filters for mine, team, all, status, priority, and type
- [x] Implement linked-record references so tasks can point to organizations, contacts, leads, deals, demos, or internal work
- [x] Implement recurring-task support and reminder timestamps
- [x] Implement `ListDemos`
- [x] Implement `ScheduleDemo`
- [x] Implement `UpdateDemo`
- [x] Implement `RescheduleDemo`
- [x] Implement `CancelDemo`
- [x] Implement `CompleteDemo` with durable outcome capture
- [x] Implement automatic follow-up task creation from demo completion when required
- [x] Implement durable attendee, product, notes, and next-action fields for demos
- [x] Implement `ListCalendarEvents`
- [x] Implement `CreateCalendarEvent` for standalone meetings not represented by tasks or demos
- [x] Implement calendar query composition over meetings, demo schedules, and task reminders
- [x] Add audit events for material schedule changes when needed

Acceptance criteria:

- `/tasks`, `/demos`, and `/calendar` read from Convex-backed queries.
- Tasks and demos are linked to durable CRM records instead of free-text-only relationships.
- Calendar data reflects real backend events and derived reminders rather than a disconnected mock list.

Completed outputs:

- [x] `convex/tasks.ts`
- [x] `convex/demos.ts`
- [x] `convex/calendar.ts`
- [x] `convex/adminAudit.lib.ts`
- [x] `convex/schema.ts`
- [x] `src/routes/tasks.tsx`
- [x] `src/routes/demos.tsx`
- [x] `src/routes/calendar.tsx`
- [x] `src/features/admin/domain/admin-audit-event.ts`

## Phase 8. Frontend Integration And Route Refactor

- [x] Move organization management business logic out of route files and into feature slices
- [x] Create page hooks or adapters for organizations
- [x] Create page hooks or adapters for contacts
- [x] Create page hooks or adapters for tasks
- [x] Create page hooks or adapters for demos
- [x] Create page hooks or adapters for calendar
- [x] Rewire `/organizations` to use Convex-backed organization queries and mutations
- [x] Rewire `/organization-contacts` to use Convex-backed contact queries and mutations
- [x] Rewire `/organogram` to use Convex-backed contact and decision-process queries
- [x] Rewire `/contacts` to use Convex-backed contact queries and mutations
- [x] Rewire `/qualified-leads` to use the existing leads backend plus the new qualified-leads projection
- [x] Rewire `/tasks` to use Convex-backed task queries and mutations
- [x] Rewire `/demos` to use Convex-backed demo queries and mutations
- [x] Rewire `/calendar` to use Convex-backed calendar queries and mutations
- [x] Remove direct organization management dependencies on `src/lib/mock-data.ts`

Acceptance criteria:

- Route files become thin adapters again.
- Organization management modules use the same Convex integration pattern as existing migrated modules.
- `src/lib/mock-data.ts` is no longer the source of truth for these screens.

Completed outputs:

- [x] `src/features/organizations/ui/`
- [x] `src/features/contacts/ui/`
- [x] `src/features/tasks/ui/`
- [x] `src/features/demos/ui/`
- [x] `src/features/calendar/ui/`
- [x] `src/features/leads/ui/qualified-leads-page.tsx`
- [x] `src/routes/organizations.tsx`
- [x] `src/routes/organization-contacts.tsx`
- [x] `src/routes/organogram.tsx`
- [x] `src/routes/contacts.tsx`
- [x] `src/routes/qualified-leads.tsx`
- [x] `src/routes/tasks.tsx`
- [x] `src/routes/demos.tsx`
- [x] `src/routes/calendar.tsx`

## Phase 9. Seed Data, Import, Migration, And Backfill

- [x] Create `ensureSeedData` flows for new organization management tables where demo data is still needed
- [x] Seed organizations from the current mock dataset
- [x] Seed organization-linked contacts from the current mock dataset
- [x] Seed decision-process records from the current mock dataset
- [x] Seed demos, meetings, and tasks from the current mock dataset where useful for non-production environments
- [x] Map qualified leads to durable `crm_leads` records instead of a second seed list
- [x] Decide how to reconcile organization data with any existing account, quote, invoice, and lead records in Convex
- [x] Add import helpers for organizations and organization contacts if CSV import remains part of the product workflow
- [x] Add migration notes for environments that already contain lead, quote, or invoice data with organization names but no `organizationId`

Acceptance criteria:

- Developers can bootstrap the organization management backend into a usable state.
- Existing mock organization data has a defined path into Convex.
- Backfill strategy avoids permanent duplication between organization names and linked IDs.

Completed outputs:

- [x] `convex/organizationManagementSeed.ts`
- [x] `convex/organizations.ts`
- [x] `convex/contacts.ts`
- [x] `src/components/import-data-button.tsx`
- [x] `src/features/organizations/ui/use-organizations-page.ts`
- [x] `src/features/contacts/ui/use-organization-contacts-page.ts`
- [x] `docs/organization-management-phase-9-migration.md`

## Phase 10. Validation, Security Hardening, And Rollout

- [x] Add schema-level validation for organization-specific enums and required fields
- [x] Add use-case tests for organization CRUD
- [x] Add use-case tests for contact CRUD and primary-contact rules
- [x] Add use-case tests for decision-process persistence
- [x] Add use-case tests for qualified-leads queries and conversions
- [x] Add use-case tests for task workflows and recurring rules
- [x] Add use-case tests for demo completion and follow-up task generation
- [x] Add permission enforcement tests for all organization management modules
- [x] Add operational smoke tests against the deployed backend
- [x] Add backup/export approach for organization management tables
- [x] Document rollout steps, migration order, and recovery procedures

Acceptance criteria:

- Core organization management backend workflows are tested.
- Permission enforcement is verified server-side.
- The organization management section can run without browser-only data as the source of truth.

Completed outputs:

- [x] `convex/organizationManagementValidators.ts`
- [x] `convex/organizationManagementOps.ts`
- [x] `convex/schema.ts`
- [x] `convex/contacts.ts`
- [x] `scripts/organization-management-backend-smoke.mjs`
- [x] `scripts/export-organization-management-backup.mjs`
- [x] `docs/organization-management-rollout-and-recovery.md`

## Recommended Implementation Order

- [x] Phase 0. Discovery And Target Design
- [x] Phase 1. Organization Domain Modeling
- [x] Phase 2. Convex Schema Foundation
- [x] Phase 3. Repositories, Ports, And Access Rules
- [x] Phase 4. Organizations Backend
- [x] Phase 5. Contacts And Organogram Backend
- [x] Phase 6. Qualified Leads And Organization Linkage
- [x] Phase 7. Tasks, Demos, And Calendar Backend
- [x] Phase 8. Frontend Integration And Route Refactor
- [x] Phase 9. Seed Data, Import, Migration, And Backfill
- [x] Phase 10. Validation, Security Hardening, And Rollout

## Current Implementation Risks To Resolve

- [ ] Existing backend modules that store organization names as strings do not yet have durable `organizationId` links

## First Concrete Build Slice Recommendation

Start with this smallest end-to-end backend slice:

- [ ] Create `crm_organizations`
- [ ] Create `crm_contacts`
- [ ] Create `crm_organization_decision_processes`
- [ ] Implement `ListOrganizations`
- [ ] Implement `GetOrganizationDetail`
- [ ] Implement `ListOrganizationContacts`
- [ ] Implement `GetOrganizationDecisionProcess`
- [ ] Rewire `/organizations`, `/organization-contacts`, and `/organogram`

Why this slice first:

- It establishes the canonical organization record before downstream modules start linking to it.
- It removes the highest-risk duplication between organizations, organization contacts, and organogram data.
- It creates the durable relationship foundation needed by qualified leads, demos, tasks, quotes, and invoices.

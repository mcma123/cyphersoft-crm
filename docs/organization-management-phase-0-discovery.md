# Organization Management Phase 0 Discovery And Target Design

This document completes Phase 0 for the organization management backend and database work in `cyphersoft-crm`.

It defines:

- the authoritative organization management domain model
- the target relationships between organizations, contacts, leads, demos, tasks, and calendar data
- the first Convex schema draft
- command/query boundaries for the organization management modules
- the migration order from `src/lib/mock-data.ts` to Convex-backed workflows

## 1. Current Organization Management Surface Analysis

Current organization management UI surfaces:

- `src/routes/organizations.tsx`
  - organization list
  - organization detail panel
  - organization KPIs
  - inline joins to organization contacts, demos, deals, and decision process data
- `src/routes/organization-contacts.tsx`
  - organization contact list
  - filters by organization, position, and decision role
- `src/routes/organogram.tsx`
  - per-organization decision map
  - contact grouping by leadership, teaching, finance, IT, and board
  - decision process and blockers display
- `src/routes/contacts.tsx`
  - generic contacts screen
  - currently disconnected from organization-contact records
- `src/routes/qualified-leads.tsx`
  - qualified lead summary
  - list of leads with score threshold logic
- `src/routes/tasks.tsx`
  - task KPIs
  - list and kanban views
  - scope filters for mine, team, and all
- `src/routes/demos.tsx`
  - demo pipeline board
  - list view
  - upcoming demos panel
- `src/routes/calendar.tsx`
  - monthly view
  - upcoming meeting list

Current backend/storage behavior:

- all eight organization management routes still read directly from `src/lib/mock-data.ts`
- organization contacts and generic contacts are modeled as separate mock arrays
- organogram state is derived in the route from `organizations`, `organizationContacts`, and `decisionProcesses`
- qualified leads is derived as `leads.filter((lead) => lead.score >= 75)` in mock data
- tasks, demos, and meetings are independent mock lists without durable backend linkage
- the existing Convex backend already persists `crm_accounts`, `crm_leads`, `crm_deals`, `crm_quotes`, and `crm_invoices`
- existing quotes and invoices still store organization names as strings rather than durable `organizationId` references

Primary backend gaps:

- no durable organization master record
- no durable organization decision-process record
- no durable shared contact model
- no durable task or demo workflows
- no backend calendar composition
- no organization-linked qualified-leads projection
- no durable linking strategy between organization records and existing leads, deals, quotes, or invoices

## 2. Authoritative Organization Management Domain Model

### Core Entities

#### Organization

Represents an organization account in the CRM with organization-specific profile data.

Suggested fields:

- `id`
- `name`
- `type`
- `status`
- `location`
- `region`
- `website`
- `phone`
- `email`
- `sizeLabel`
- `learnerCount`
- `gradeBands`
- `currentSolutions`
- `ownerUserId`
- `ownerName`
- `notes`
- `lastContactAt`
- `nextFollowUpAt`
- `createdAt`
- `updatedAt`
- `createdByUserId`
- `updatedByUserId`

Suggested statuses:

- `Prospect`
- `Engaged`
- `Active customer`
- `At risk`
- `Lost`

Suggested types:

- `Primary`
- `High Organization`
- `Combined`
- `Private`
- `Public`
- `International`

Authoritative rule:

- organizations should be first-class records and must not remain implicit string values across the app.

#### Contact

Represents a person known to the CRM and optionally linked to an organization and other CRM records.

Suggested fields:

- `id`
- `fullName`
- `title`
- `position`
- `department`
- `email`
- `phone`
- `whatsapp`
- `preferredCommunicationMethod`
- `relationshipStrength`
- `isPrimaryForOrganization`
- `organizationId?`
- `accountId?`
- `ownerUserId?`
- `ownerName`
- `notes`
- `createdAt`
- `updatedAt`
- `createdByUserId`
- `updatedByUserId`

Design decision:

- use one durable contact model and expose organization-contact and generic-contact views through queries instead of persisting two parallel contact systems.

#### Organization Contact Context

Represents organization-specific influence and decision-making metadata for a contact linked to an organization.

Suggested fields:

- `contactId`
- `organizationId`
- `decisionRole`
- `influenceLevel`
- `isPrimary`

Implementation note:

- this can live directly on `crm_contacts` when a contact belongs to one organization, or in a join-style table if the app later needs one contact linked to multiple organizations.
- the current app shape supports a simpler first version where an organization contact belongs to one organization record.

#### Organization Decision Process

Represents the decision path, blockers, and expected close motion for an organization.

Suggested fields:

- `id`
- `organizationId`
- `initiator`
- `evaluator`
- `budgetOwner`
- `signOff`
- `influencer`
- `process`
- `expectedDecisionAt`
- `risks`
- `createdAt`
- `updatedAt`
- `createdByUserId`
- `updatedByUserId`

Authoritative rule:

- organogram is a projection over organization contacts plus organization decision process, not its own isolated data silo.

#### Task

Represents a unit of work linked to one or more CRM records.

Suggested fields:

- `id`
- `title`
- `description`
- `type`
- `status`
- `priority`
- `dueDate`
- `reminderAt`
- `ownerUserId?`
- `ownerName`
- `linkedEntityType`
- `linkedEntityId`
- `linkedEntityLabel`
- `isRecurring`
- `recurrenceRule?`
- `completedAt?`
- `createdAt`
- `updatedAt`
- `createdByUserId`
- `updatedByUserId`

Suggested linked entity types:

- `organization`
- `contact`
- `lead`
- `deal`
- `demo`
- `calendar_event`
- `internal`

#### Demo

Represents a product demo scheduled for an organization and its stakeholders.

Suggested fields:

- `id`
- `organizationId`
- `contactId?`
- `salespersonUserId?`
- `salespersonName`
- `scheduledDate`
- `scheduledTime`
- `type`
- `productLabel`
- `attendees`
- `status`
- `outcome`
- `notes`
- `nextAction`
- `followUpDate`
- `createdAt`
- `updatedAt`
- `createdByUserId`
- `updatedByUserId`

Suggested statuses:

- `Scheduled`
- `Completed`
- `Cancelled`
- `Rescheduled`
- `No-show`

#### Calendar Event

Represents a scheduled item shown on the calendar, either standalone or derived from another module.

Suggested fields:

- `id`
- `title`
- `startAt`
- `endAt`
- `ownerUserId?`
- `ownerName`
- `attendeeLabel`
- `sourceType`
- `sourceId?`
- `locationMode`
- `notes`
- `createdAt`
- `updatedAt`
- `createdByUserId`
- `updatedByUserId`

Suggested source types:

- `meeting`
- `demo`
- `task_reminder`
- `follow_up`

### Derived Views

#### Qualified Lead

Represents a lead projection, not a separate persisted entity.

Authoritative definition:

- a qualified lead is a durable `crm_lead` record that meets the qualification threshold and query filters
- the first implementation should keep the current threshold behavior of `score >= 75`
- organization linkage should be optional at first but strongly preferred where a lead clearly refers to an organization

#### Organogram View

Represents a derived query result for one organization made from:

- the organization record
- the organization's linked contacts
- the organization decision-process record

## 3. Domain Glossary

- `Organization`: the durable organization account record
- `Organization contact`: a contact linked to an organization with decision metadata
- `Generic contact`: the same durable contact model queried without organization-specific filtering
- `Decision process`: the approval chain and blockers for one organization
- `Qualified lead`: a lead projection that satisfies qualification rules
- `Demo`: a scheduled or completed organization-facing product session
- `Task`: a durable work item assigned to a user and linked to a CRM record
- `Calendar event`: a scheduled item shown in the unified calendar view
- `Linked entity`: the durable record a task, demo, or event points to
- `Organization linkage`: the optional but preferred use of `organizationId` on adjacent CRM records

## 4. Screen To Use Case Mapping

### Organizations

Screen:

- `src/routes/organizations.tsx`

Required backend use cases:

- `ListOrganizations`
- `GetOrganizationDetail`
- `CreateOrganization`
- `UpdateOrganization`
- `ArchiveOrganization` or `MarkOrganizationLost`
- `ListOrganizationSummaries`

Required related queries:

- `ListOrganizationContactsByOrganization`
- `ListDemosByOrganization`
- `ListDealsByOrganization`
- `GetOrganizationDecisionProcess`

### Organization Contacts

Screen:

- `src/routes/organization-contacts.tsx`

Required backend use cases:

- `ListOrganizationContacts`
- `CreateOrganizationContact`
- `UpdateOrganizationContact`
- `ArchiveOrganizationContact`
- `SetPrimaryOrganizationContact`

### Organogram

Screen:

- `src/routes/organogram.tsx`

Required backend queries:

- `ListOrganizationOptions`
- `GetOrganogramView`
- `GetOrganizationDecisionProcess`

Required backend commands:

- `CreateOrUpdateOrganizationDecisionProcess`

### Contacts

Screen:

- `src/routes/contacts.tsx`

Required backend use cases:

- `ListContacts`
- `CreateContact`
- `UpdateContact`
- `ArchiveContact`

### Qualified Leads

Screen:

- `src/routes/qualified-leads.tsx`

Required backend queries:

- `ListQualifiedLeads`
- `GetQualifiedLeadSummary`

Required backend commands:

- `LinkLeadToOrganization`
- `ConvertLeadToDeal`

Dependency note:

- this screen should reuse `crm_leads` and `crm_deals`, not create a separate qualified-leads table.

### Tasks

Screen:

- `src/routes/tasks.tsx`

Required backend use cases:

- `ListTasks`
- `CreateTask`
- `UpdateTask`
- `CompleteTask`
- `DeleteTask` or `CancelTask`
- `ListTaskSummary`

### Demos

Screen:

- `src/routes/demos.tsx`

Required backend use cases:

- `ListDemos`
- `ScheduleDemo`
- `UpdateDemo`
- `RescheduleDemo`
- `CancelDemo`
- `CompleteDemo`
- `CreateFollowUpTaskFromDemo`

### Calendar

Screen:

- `src/routes/calendar.tsx`

Required backend queries:

- `ListCalendarEvents`
- `ListUpcomingCalendarEvents`

Required backend commands:

- `CreateCalendarEvent`
- `UpdateCalendarEvent`
- `DeleteCalendarEvent`

Dependency note:

- calendar should compose standalone meetings, demo schedules, and task reminders instead of remaining a disconnected mock list.

## 5. First Convex Schema Draft

This is the recommended first durable schema boundary for the organization management backend.

### `crm_organizations`

Suggested fields:

- `name: string`
- `type: string`
- `status: string`
- `location: string`
- `region: string`
- `website: string`
- `phone: string`
- `email: string`
- `sizeLabel: string`
- `learnerCount: number`
- `gradeBands: string[]`
- `currentSolutions: string[]`
- `ownerUserId?: Id<"users">`
- `ownerName: string`
- `notes: string`
- `lastContactAt: string`
- `nextFollowUpAt: string`
- `createdAt: string`
- `updatedAt: string`
- `createdByUserId: Id<"users">`
- `updatedByUserId: Id<"users">`

Suggested indexes:

- `by_name`
- `by_ownerName`
- `by_status`
- `by_region`
- `by_updatedAt`

### `crm_contacts`

Suggested fields:

- `fullName: string`
- `title: string`
- `position: string`
- `department: string`
- `email: string`
- `phone: string`
- `whatsapp: string`
- `preferredCommunicationMethod: string`
- `relationshipStrength: string`
- `organizationId?: Id<"crm_organizations">`
- `accountId?: Id<"crm_accounts">`
- `ownerUserId?: Id<"users">`
- `ownerName: string`
- `decisionRole?: string`
- `influenceLevel?: string`
- `isPrimaryForOrganization: boolean`
- `notes: string`
- `createdAt: string`
- `updatedAt: string`
- `createdByUserId: Id<"users">`
- `updatedByUserId: Id<"users">`

Suggested indexes:

- `by_organizationId`
- `by_accountId`
- `by_email`
- `by_ownerName`
- `by_decisionRole`
- `by_influenceLevel`

### `crm_organization_decision_processes`

Suggested fields:

- `organizationId: Id<"crm_organizations">`
- `initiator: string`
- `evaluator: string`
- `budgetOwner: string`
- `signOff: string`
- `influencer: string`
- `process: string`
- `expectedDecisionAt: string`
- `risks: string`
- `createdAt: string`
- `updatedAt: string`
- `createdByUserId: Id<"users">`
- `updatedByUserId: Id<"users">`

Suggested indexes:

- `by_organizationId`
- `by_expectedDecisionAt`

### `crm_tasks`

Suggested fields:

- `title: string`
- `description: string`
- `type: string`
- `status: string`
- `priority: string`
- `dueDate: string`
- `reminderAt: string`
- `ownerUserId?: Id<"users">`
- `ownerName: string`
- `linkedEntityType: string`
- `linkedEntityId: string`
- `linkedEntityLabel: string`
- `isRecurring: boolean`
- `recurrenceRule?: string`
- `completedAt?: string`
- `createdAt: string`
- `updatedAt: string`
- `createdByUserId: Id<"users">`
- `updatedByUserId: Id<"users">`

Suggested indexes:

- `by_ownerName`
- `by_dueDate`
- `by_status`
- `by_priority`
- `by_linkedEntity`
- `by_reminderAt`

### `crm_demos`

Suggested fields:

- `organizationId: Id<"crm_organizations">`
- `contactId?: Id<"crm_contacts">`
- `salespersonUserId?: Id<"users">`
- `salespersonName: string`
- `scheduledDate: string`
- `scheduledTime: string`
- `type: string`
- `productLabel: string`
- `attendees: string[]`
- `status: string`
- `outcome: string`
- `notes: string`
- `nextAction: string`
- `followUpDate: string`
- `createdAt: string`
- `updatedAt: string`
- `createdByUserId: Id<"users">`
- `updatedByUserId: Id<"users">`

Suggested indexes:

- `by_organizationId`
- `by_contactId`
- `by_scheduledDate`
- `by_status`
- `by_salespersonName`
- `by_followUpDate`

### `crm_calendar_events`

Suggested fields:

- `title: string`
- `startAt: string`
- `endAt: string`
- `ownerUserId?: Id<"users">`
- `ownerName: string`
- `attendeeLabel: string`
- `sourceType: string`
- `sourceId?: string`
- `locationMode: string`
- `notes: string`
- `createdAt: string`
- `updatedAt: string`
- `createdByUserId: Id<"users">`
- `updatedByUserId: Id<"users">`

Suggested indexes:

- `by_startAt`
- `by_ownerName`
- `by_sourceType`

### Existing Table Extensions

#### `crm_leads`

Suggested additions:

- `organizationId?: Id<"crm_organizations">`

Reason:

- lets qualified-leads and lead conversion preserve organization context without duplicating organization names across modules.

#### `crm_deals`

Suggested additions:

- `organizationId?: Id<"crm_organizations">`

Reason:

- lets organization detail pages and demo-to-deal workflows query durable linked deals.

#### `crm_quotes`

Suggested additions:

- `organizationId?: Id<"crm_organizations">`

Reason:

- preserves a durable organization link while keeping `organizationName` during migration for compatibility.

#### `crm_invoices`

Suggested additions:

- `organizationId?: Id<"crm_organizations">`

Reason:

- allows invoice history and organization commercial reporting to join on durable organization IDs.

### Deferred Or Optional Structures

Not required in the first organization management slice:

- separate `crm_contact_links` join table
- external calendar sync credentials
- communication logs for email, call, and WhatsApp delivery

## 6. Command And Query Boundaries

### Commands / Mutations

- `createOrganization`
- `updateOrganization`
- `archiveOrganization`
- `createContact`
- `updateContact`
- `archiveContact`
- `setPrimaryOrganizationContact`
- `upsertOrganizationDecisionProcess`
- `linkLeadToOrganization`
- `createTask`
- `updateTask`
- `completeTask`
- `deleteTask`
- `scheduleDemo`
- `updateDemo`
- `rescheduleDemo`
- `cancelDemo`
- `completeDemo`
- `createCalendarEvent`
- `updateCalendarEvent`
- `deleteCalendarEvent`

### Queries

- `listOrganizations`
- `getOrganizationDetail`
- `listOrganizationOptions`
- `listContacts`
- `listOrganizationContacts`
- `getOrganizationDecisionProcess`
- `getOrganogramView`
- `listQualifiedLeads`
- `getQualifiedLeadSummary`
- `listTasks`
- `getTaskSummary`
- `listDemos`
- `getDemoSummary`
- `listCalendarEvents`
- `listUpcomingCalendarEvents`

### Internal Use Cases

- `enforceOrganizationPermission`
- `normalizeOrganizationName`
- `resolveOrganizationLinkByName`
- `appendOrganizationAuditEvent`
- `createFollowUpTaskFromDemo`
- `composeCalendarProjection`
- `syncOrganizationCommercialLinks`

## 7. Relationship Decisions

- `qualified-leads` is a query over `crm_leads`; it is not a standalone persistence boundary.
- `organogram` is a derived view over `crm_contacts` and `crm_organization_decision_processes`.
- `contacts` and `organization-contacts` should use the same durable contact store with different filters and projections.
- `organizations` should remain organization-specific and not be collapsed into `crm_accounts`, because the organization route needs learner count, grade bands, decision process, and organization-contact-specific semantics that do not fit the current generic account shape cleanly.
- existing tables that still store organization names as strings should keep those fields during migration, but new work should progressively attach `organizationId`.
- tasks, demos, and calendar events need linked-record references so they stop depending on string matching such as `demos.filter((demo) => demo.organization === organization.name)`.

## 8. Migration Order From Mock Data To Convex

Recommended migration order:

1. `crm_organizations`
2. `crm_contacts`
3. `crm_organization_decision_processes`
4. `/organizations`
5. `/organization-contacts`
6. `/organogram`
7. `crm_leads.organizationId` and `/qualified-leads`
8. `crm_tasks`
9. `crm_demos`
10. `crm_calendar_events`
11. `organizationId` backfill for deals, quotes, and invoices

Reasoning:

- the organization record must exist first so downstream modules can link to it durably
- organization contacts and decision process remove the highest-risk duplication across three screens
- qualified leads should build on the existing leads backend rather than block the first organization slice
- tasks, demos, and calendar depend on linked organization and contact records
- commercial tables can adopt `organizationId` once the canonical organization registry exists

## 9. Phase 0 Decisions

- Build a first-class `crm_organizations` table instead of trying to stretch `crm_accounts` to cover organization-specific semantics.
- Use one durable contact model and query projections for `contacts` and `organization-contacts`.
- Treat `qualified-leads` as a derived query over `crm_leads`.
- Treat `organogram` as a derived view over contacts plus a decision-process record.
- Add optional `organizationId` links to adjacent CRM tables instead of attempting a big-bang rename of every organization-name string field.
- Prioritize the organization, contact, and organogram slice first because it creates the linking foundation needed by demos, tasks, quotes, invoices, and lead conversion.

## 10. Recommended Next Action

Start Phase 1 and the first part of Phase 2 together for the smallest durable slice:

- create the `organizations` feature slice
- define `Organization`, `Contact`, and `OrganizationDecisionProcess` domain models
- add initial Convex schema for:
  - `crm_organizations`
  - `crm_contacts`
  - `crm_organization_decision_processes`
- then implement:
  - `ListOrganizations`
  - `GetOrganizationDetail`
  - `ListOrganizationContacts`
  - `GetOrganogramView`

# Organization Management Phase 9 Migration Notes

This document captures the durable bootstrap, import, and backfill strategy for the organization management backend.

## Seed Strategy

The non-production bootstrap path now uses the existing mock organization-management dataset as infrastructure input and writes durable Convex records through `api.organizations.ensureSeedData`.

The seed flow creates records in this order:

1. `crm_organizations`
2. `crm_contacts`
3. `crm_organization_decision_processes`
4. `crm_tasks`
5. `crm_demos`
6. `crm_calendar_events`

The mutation is idempotent at the record level:

- organizations are skipped when the same normalized organization name already exists
- organization contacts are skipped when the same email already exists
- decision processes are skipped when a process already exists for the organization
- tasks, demos, and meetings are skipped when their stable seed keys already exist

The organization-management page hooks call this mutation on first load for users who can view the relevant module, matching the existing self-seeding pattern already used by products.

## Import Strategy

Two backend import mutations now support durable CSV/XLSX ingestion from the shared import dialog:

- `api.organizations.importOrganizations`
- `api.contacts.importOrganizationContacts`

The frontend import dialog remains generic and feature-agnostic. It now supports async backend imports and reports backend failures instead of pretending rows were only added to local demo state.

Expected matching rules:

- organization imports treat `name` as the canonical organization identifier during import
- organization-contact imports resolve the organization by `organization` or `organizationName`
- duplicate organization imports are skipped when the same organization name already exists
- duplicate organization-contact imports are skipped when the same email already exists

## Existing Data Reconciliation

`api.organizations.reconcileExistingOrganizationLinks` backfills durable `organizationId` links for existing records that still only store organization names.

Current backfill targets:

- `crm_leads.company -> crm_organizations.name`
- `crm_deals.account -> crm_organizations.name`
- `crm_quotes.organizationName -> crm_organizations.name`
- `crm_invoices.organizationName -> crm_organizations.name`

Matching uses normalized exact matching first and then normalized fuzzy containment matching.

This is intentionally conservative:

- it links existing records to an already-created organization
- it does not create new organizations from free-text quote, invoice, lead, or deal names
- unresolved records remain unchanged for manual review

## Operational Sequence

Recommended order for a non-production environment:

1. Run `api.organizations.ensureSeedData`
2. Run `api.organizations.reconcileExistingOrganizationLinks`
3. Use `api.organizations.importOrganizations` for additional organization batches
4. Use `api.contacts.importOrganizationContacts` for additional organization-contact batches

## Limitations

- `crm_accounts` remains a parallel CRM entity and does not yet hold a durable `organizationId`
- fuzzy name matching is intentionally simple and may require manual cleanup for ambiguous organization names
- quotes and invoices with legacy organization names that do not match any seeded or imported organization remain unlinked

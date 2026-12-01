# School Management Phase 9 Migration Notes

This document captures the durable bootstrap, import, and backfill strategy for the school management backend.

## Seed Strategy

The non-production bootstrap path now uses the existing mock school-management dataset as infrastructure input and writes durable Convex records through `api.schools.ensureSeedData`.

The seed flow creates records in this order:

1. `crm_schools`
2. `crm_contacts`
3. `crm_school_decision_processes`
4. `crm_tasks`
5. `crm_demos`
6. `crm_calendar_events`

The mutation is idempotent at the record level:

- schools are skipped when the same normalized school name already exists
- school contacts are skipped when the same email already exists
- decision processes are skipped when a process already exists for the school
- tasks, demos, and meetings are skipped when their stable seed keys already exist

The school-management page hooks call this mutation on first load for users who can view the relevant module, matching the existing self-seeding pattern already used by products.

## Import Strategy

Two backend import mutations now support durable CSV/XLSX ingestion from the shared import dialog:

- `api.schools.importSchools`
- `api.contacts.importSchoolContacts`

The frontend import dialog remains generic and feature-agnostic. It now supports async backend imports and reports backend failures instead of pretending rows were only added to local demo state.

Expected matching rules:

- school imports treat `name` as the canonical school identifier during import
- school-contact imports resolve the school by `school` or `schoolName`
- duplicate school imports are skipped when the same school name already exists
- duplicate school-contact imports are skipped when the same email already exists

## Existing Data Reconciliation

`api.schools.reconcileExistingSchoolLinks` backfills durable `schoolId` links for existing records that still only store school names.

Current backfill targets:

- `crm_leads.company -> crm_schools.name`
- `crm_deals.account -> crm_schools.name`
- `crm_quotes.schoolName -> crm_schools.name`
- `crm_invoices.schoolName -> crm_schools.name`

Matching uses normalized exact matching first and then normalized fuzzy containment matching.

This is intentionally conservative:

- it links existing records to an already-created school
- it does not create new schools from free-text quote, invoice, lead, or deal names
- unresolved records remain unchanged for manual review

## Operational Sequence

Recommended order for a non-production environment:

1. Run `api.schools.ensureSeedData`
2. Run `api.schools.reconcileExistingSchoolLinks`
3. Use `api.schools.importSchools` for additional school batches
4. Use `api.contacts.importSchoolContacts` for additional school-contact batches

## Limitations

- `crm_accounts` remains a parallel CRM entity and does not yet hold a durable `schoolId`
- fuzzy name matching is intentionally simple and may require manual cleanup for ambiguous school names
- quotes and invoices with legacy school names that do not match any seeded or imported school remain unlinked

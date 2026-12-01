# Purpose

This slice owns organization master data and organization decision-process domain contracts.

## Ownership

- Owns organization entities, organization status/type rules, organization decision-process contracts, and future organization backend adapters and UI

## Local Contracts

- Keep organization-specific business vocabulary here instead of route files or `src/lib/mock-data.ts`.
- Organization records are first-class CRM entities and should not be reduced to generic account strings.
- Organogram-specific decision-process semantics should remain aligned with the organization domain.

## Work Guidance

- Deep link: `/organizations?organization=<id>` selects that organization (and opens its panel) even when it is not on the current page; `useOrganizationsPage(linkedOrganizationId)` keeps the first-row auto-selection from replacing it.

- The organization "Account owner" field is a dropdown of active CRM users (`useAssignableOwners`); free-text owners cannot be created. Create defaults to the current user. Edit shows an unmatched legacy owner as a read-only "(current, not a CRM user)" option that is kept unless a CRM user is chosen. `createOrganization`/`updateOrganization` accept `ownerUserId` and resolve through `resolveOwnerSelection`, so the stored `ownerName` is always the user's canonical name and unknown typed names are rejected; update no longer clears `ownerUserId` for an unchanged owner. `importOrganizations` resolves file owners with `resolveImportedOwner` (canonical CRM user, else the importer); existing organizations keep their owner.
- Important files:
  - `domain/organization.ts`
  - `domain/organization-decision-process.ts`
  - `ports/organization-repository.ts`
  - `ports/organization-decision-process-repository.ts`
  - `ports/organization-management-permission-service.ts`
  - `application/organization-management-backend-dependencies.ts`
  - `infrastructure/convex-organization-repository.ts`
  - `infrastructure/convex-organization-decision-process-repository.ts`
  - `ui/use-organizations-page.ts`
  - `ui/organizations-page.tsx`
  - `ui/use-organogram-page.ts`
  - `ui/organogram-page.tsx`
- Seed/bootstrap and organization-link reconciliation behavior should remain aligned with the organization domain because it defines the canonical organization identity used by downstream CRM records.
- Bulk organization deletion is admin-only, confirmed in the UI, and implemented through the Convex organization mutation so related organization-management records are cleaned up consistently.
- Every Organizations editor may reassign selected organizations to themselves or another active, organization-enabled user. Selection may span every filtered page, reassignment is batched in groups of 100, and only Organization ownership changes.
- Organization detail reads should tolerate records that were deleted while the page was still subscribed, returning an empty detail state instead of throwing through the route boundary.
- Shared organization-management calendar mapping must preserve optional conference, attendee, provider-link, and cancellation fields used by the Calendar slice.
- Shared task mapping must preserve optional imported contact names while remaining compatible with existing task records.
- Organizations is the canonical destination for Account migration exports. Its importer safely merges by normalized organization name or website, preserves populated organization-profile fields and linked records, and stores the Account table metrics on the Organization record. Organizations are the only company table (the legacy `crm_accounts` table was removed); `dealsCount`/`openDeals`/`totalValueZar`/`contactName` are refreshed from linked deals by `syncOrganizationDealMetrics` (`convex/deals.ts`), and Settings > Dropdown fields manages `organizationIndustry` / `organizationEmployeeBand`.
- Organization profiles store an optional Terms value limited to `Third term` or `Fourth term`; the value is available in create/edit forms, organization imports, detail views, and organization-to-Lead prefill.
- The Organizations workspace retains its summary cards, filters, and detail panel while presenting the Account-style table columns and editable migrated fields.
- The Organizations directory uses validated 30-, 50-, or 100-record pages with a default of 100. Filters apply before pagination, summary cards describe the complete filtered result set, and the list can temporarily expand while preserving the selected organization for the restored detail pane.
- Selecting an organization opens the organization engagement sheet while retaining the directory's secondary detail pane. The sheet defaults to the primary linked contact, supports organization email, tasks, notes, call/demo activity, and prefilled Lead creation, and falls back to the Organization's contact fields when no linked contact exists.
- The engagement sheet's Create an Email uses the shared `RecordEmailDialog` (templates, variables, attachments) and still sends to the contact chosen in the sheet through `organizationEmails.sendOrganizationEmail`.
- Organization pop-up calls: the **Add Call** button (top row, after Create an Email) logs one call per press for the chosen contact through `organizations.addOrganizationCall`, like the Lead pop-up. The Add activity form has no Calls made input (it sends 0), so saving a note or booking a demo never counts a call; `logOrganizationActivity` still accepts an optional `callsMade` from older tabs.
- Organization activity is durable and contributes atomically to the signed-in user's daily activity totals. Organization-to-Lead creation preserves the Organization link, assigns the signed-in user, warns about matching active Leads, and lets the user intentionally continue.
- Organizations archive is real archive metadata (`archivedAt`/`archivedByUserId`), independent of status: `organizations.archiveOrganization` no longer sets status Lost, and `organizations.setOrganizationsArchived({ organizationIds, archived })` archives or restores at most 100 organizations per call (the client batches). Sales users may archive/restore only organizations they own (durable owner id, else normalized owner name); sales managers and administrators may archive any. The whole batch is authorized before any change; actions are idempotent and audited (`organization.archived` / `organization.restored`).
- The Organizations page has an Active/Archived toggle (`ArchiveScopeToggle`) passed as `archiveScope` to `listOrganizations` and `listOrganizationIds`, so lists, summary cards, and Select All cover only the chosen scope. Filter options, `listOrganizationOptions` (organization pickers, organogram), and global search exclude archived organizations.
- Archived organizations reject edits, reassignment, activity logging, and organization email with "Restore this organization before editing it."; deletion remains available. The detail pane shows an Archived badge and an Archive/Restore organization button, and hides Edit while archived.
- Selection mode offers Archive/Restore (n) and, in the Active view, "Archive linked leads", which calls `recordArchives.archiveLinkedLeads({ source: "organization" })` in batches of 100. It archives every lead linked to the selected organizations, skips leads the user may not archive, and leaves the organizations active.
- Organizations saved views use the shared private `crm_saved_views` workspace (`module: "organizations"`) through `useSavedViewsWorkspace` and `SavedViewsBar`. `application/organization-views.ts` maps search text, the region/type/status/owner exact filters, page size, and the Active/Archived scope (`options.archiveScope`) into the shared configuration; `"all"` means no filter. Named views save manually (Save / Discard for unsaved changes; Save as new view builds a new view on top of a saved one), close/reopen, and delete only the view. `organizations.getSavedViewCounts` returns the active All Organizations total and each view total using the same `matchingOrganizations` logic as `listOrganizations`. Switching views resets pagination, selection, the open engagement sheet, and the detail selection.
- Organizations sort: options and accessors live in dependency-free `convex/organizationSort.lib.ts` (re-exported by `application/organization-sort.ts`): Recently updated default, Date added, Name, Learner count, Total value, Last contact, Next follow-up. Stored in the view as `options.sortKey`/`sortDir` via `organizationViewSort`/`withOrganizationViewSort`. `listOrganizations` and `listOrganizationIds` accept an optional `sort` arg that `matchingOrganizations` normalizes and applies with `sortRecords` before slicing, so pages and Select All share one order; changing the sort resets to page 1.
- Selection uses the shared `SelectionToolbar` (Select all spans the complete filtered set via `listOrganizationIds`) with Archive/Restore, Archive linked leads, Reassign, and Delete actions; bulk archive and delete confirmations use `BulkConfirmDialog`.
- `application`, `ports`, `infrastructure`, and `ui` directories are the intended execution boundary.

- Bulk update (multi-field): in the Active view, Organizations editors open "Bulk update" (`BulkFieldUpdateDialog`) and add one or more column/value pairs (max 10, each field once), applied together through `organizations.bulkUpdateOrganizationFields({ organizationIds, updates: [{ field, value }] })` (≤100 ids per call, batched client-side with `runBulkUpdateInBatches`). The handler normalizes every update first, then runs `applyOrganizationFieldUpdate` per field in one transaction (any invalid value rolls the batch back) and returns `combineBulkOutcomes` (an organization counts once: changed if any field changed). Allowlist (`convex/organizationBulkUpdate.lib.ts`, import-free; canonical status/type/term lists are passed in by `organizations.ts`): owner (Organizations assigners only; same assignable-owner rules, synchronized owner fields, and `organization.reassigned` audit as reassignment), status (canonical statuses), region (required text, max 100), type (canonical organization types), terms (`Third term`/`Fourth term`; the "No term (clear)" sentinel maps to "" and unsets the field), city (text max 100, empty clears), nextFollowUpAt "Next follow-up date" (`YYYY-MM-DD` matching the form's date input, empty clears). Archived or missing organizations are skipped; each changed organization/field is audited (`organization.updated` with the changed field name). The toast reports updated / unchanged / skipped counts.
- Bulk email: "Email selected" (Active view, Organizations editors) opens the shared `RecordBulkEmailDialog` with module `organizations`; each organization resolves to its primary emailable contact, else the organization email, and the result step offers follow-up tasks linked to each emailed organization.

## Verification

- `node --test --experimental-strip-types tests/organization-bulk-fields.test.ts`

- `npx tsc --noEmit`
- `npm run test:organization-pagination`
- `npm run test:organization-reassignment`
- `node --test --experimental-strip-types tests/organization-archive.test.ts`
- `node --test --experimental-strip-types tests/organization-views.test.ts`

## Child DOX Index

- No deeper child DOX docs yet.
- Organization names in the list are `RecordLink`s (open in a new tab). `?organization=<id>` keeps its organization open on first load (the saved-view reset skips the first run) and closing the panel clears `?organization=`.

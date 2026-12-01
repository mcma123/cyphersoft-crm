# Purpose

This slice owns durable CRM contact contracts and future contact queries and mutations.

## Ownership

- Owns shared contact entities, organization-contact decision metadata, and future contact UI/backends for both `contacts` and `organization-contacts`

## Local Contracts

- Keep one durable contact model and expose organization or generic views through filters and projections.
- Organization-contact decision metadata should stay canonical here instead of route-local derivations.
- Contact ownership and linkage fields should support organizations first without blocking broader CRM reuse.

## Work Guidance

- Contact email callbacks retain optional `messageDocument` through drawer/page/action wiring. Shared single and bulk composers use the same formatting controls.

- Important files:
  - `domain/contact.ts`
  - `ports/contact-repository.ts`
  - `infrastructure/convex-contact-repository.ts`
  - `ui/use-organization-contacts-page.ts`
  - `ui/organization-contacts-page.tsx`
  - `ui/use-contacts-page.ts`
  - `ui/contacts-page.tsx`
- `application`, `ports`, `infrastructure`, and `ui` directories are the intended execution boundary.
- Keep contact page state and Convex wiring inside this slice rather than route files.
- Organization-contact import behavior should stay aligned with the durable contact model and organization-link validation rules in this slice.
- Organization-contact rows expose per-contact edit/update/delete actions in addition to bulk deletion, and single-contact deletion should keep the linked organization record intact.
- Bulk contact deletion is admin-only, confirmed in the UI, audited in Convex, and should detach dependent demos rather than deleting unrelated organizations.
- Bulk organization-contact deletion is admin-only, confirmed in the UI, and should detach dependent demos rather than deleting unrelated organization records.
- Shared contact rows expose an Add to Forecast deep link; Forecast import preserves the Contact and deduplicates by Contact and product.
- Generic Contacts spreadsheet imports accept retained Zoho business fields through `application/contact-spreadsheet.ts`; provider IDs, provider owners, and audit metadata must not cross the application boundary.
- Every contact belongs to one organization (`organizationId`, required on create and update); there is no account link or contact role. Contact imports assign ownership to the authenticated importer, deduplicate by normalized email then contact name plus organization, link each row to an existing organization by name (the Zoho "Account Name" column, also "Organization Name"/"Organization"/"Company"; payload field `organizationName`), and otherwise create a minimal Prospect organization (needs Organizations edit; reported as `organizationsCreated`).
- Imported contact metadata includes first/last name, mobile, email opt-out, last activity, source timestamps, and the populated Mailing Address fields. Empty Zoho-only field families remain omitted.
- The optional route `q` value initializes and stays synchronized with Contact search so global results open a filtered Contacts list.
- Contacts can be archived and restored (`contacts.setContactsArchived`, at most 100 ids, idempotent, audited `contact.archived`/`contact.restored`). Contacts editors may archive only contacts they own (durable `ownerUserId`, else owner-name match); sales managers and administrators may archive any. Every row is authorized before any change. `listContacts` takes `archiveScope` (`active` default, `archived`) and projects `archivedAt` plus server-computed `canArchive`; Organization Contacts and organogram projections always exclude archived contacts. Archived contacts must be restored before editing; deletion remains allowed. The Contacts page shows the shared Active/Archived toggle, and selection mode is available to editors as well as deleters; Archive/Restore act only on selected rows with `canArchive`, after confirmation.
- Generic Contacts supports irreversible 2-3 record merging for users with edit and delete access. The master keeps its ID, selected profile values are server-sourced, and demos, organization activity, tasks, and Contact-sourced Forecast records move to it.

- Contact owners are chosen from a dropdown of active CRM users (`api.users.listAssignableOwners`, defaulting to the current user on create). `contacts.createContact`/`updateContact` accept `ownerUserId` and resolve owners through `convex/ownerSelection.lib.ts`: unknown typed names are rejected, an unchanged legacy owner is kept, and an omitted owner on update keeps the existing owner. Organization-contact imports map file owners to the canonical CRM user, otherwise the importer.

- Contacts saved views (Phase 4): the workspace (search, exact Organization/Owner/Region filters, Active/Archived scope) lives in the shared `useSavedViewsWorkspace({ module: "contacts" })`; `application/contact-views.ts` owns the pure default/normalize/criteria mapping. Views are private, save manually (Save / Discard for unsaved changes; Save as new view builds a new view on top of a saved one), close/reopen, and delete only the view; the shared `SavedViewsBar` shows reactive counts from `contacts.getSavedViewCounts`, which uses the same `filterContactDocuments` path as `listContacts`. Switching views resets selection. The route `q` value is applied only when it changes, so a saved view keeps its own search.
- Contacts sort: `application/contact-sort.ts` (Recently updated default, Date added, Name, Last name falling back to the last word of the full name, Last activity). Stored in the view as `options.sortKey`/`sortDir` via `contactViewSort`/`withContactViewSort`; `useContactsPage` sorts the loaded contacts client-side and the `SortMenu` sits in the page toolbar.
- `listContacts` is unpaginated, so selection mode and Select All already span the complete filtered result; no separate id query is needed. Selection uses the shared `SelectionToolbar`, and archive/restore and delete confirmations use `BulkConfirmDialog`.

- Bulk update (multi-field): the "Bulk update" button opens `BulkFieldUpdateDialog`, where editors add one or more column/value pairs (max 10, each field once) applied together through `contacts.bulkUpdateContactFields({ contactIds, updates: [{ field, value }] })` (Contacts edit, at most 100 ids per call). Every update is parsed first, then `applyContactFieldUpdate` runs per field in one transaction (any invalid value rolls back) and `combineBulkOutcomes` counts each contact once. Allowlist (`convex/contactBulkUpdate.lib.ts`, import-free; its option lists mirror `organizationManagementValidators.ts`): `organization` (an active organization id; an empty value would remove the link, so every contact is skipped), `owner` (a CRM user id resolved through `resolveOwnerSelection`), `department` (text max 100, empty clears), and `decisionRole`, `influenceLevel`, `relationshipStrength`, `preferredCommunicationMethod` (canonical option lists; the "None (clear)" sentinel maps to "" which the schema's optional unions accept). Link removals are applied last (`orderContactBulkUpdates`). Archived contacts, and changes that would leave a contact without an organization, are skipped; each changed contact/field is audited `contact.updated` with the changed field name only. The client batches by 100 (`runBulkUpdateInBatches`) and reports `bulkUpdateSummary`.
- Phase 5 bulk email: in the Active view, "Email selected" opens the shared `RecordBulkEmailDialog` (module `contacts`), which resolves each contact's own email (opt-out, archive, and suppression respected) and offers follow-up tasks after sending.
- "Contact left the organization" (`contacts.markContactLeftOrganization`, row action on active organization-linked contacts): archives the contact under the owner-only archive rules (unlinking is refused because contacts must keep an organization), optionally creates the replacement contact at the same organization owned by the actor (inheriting primary-contact status), and optionally moves active Leads at that organization whose email equals the old contact's email to the replacement (email, contact name, first/last name, phone when given) with an attributed lead note and a `lead.updated` audit (`contactReplaced`). The old contact is audited with `leftOrganization: true`.

- Contact detail drawer (`ui/contact-detail-sheet.tsx`): clicking a row outside selection mode (or `/contacts?contact=<id>`) opens it. Editing needs Organization contacts edit for organization-linked contacts, otherwise Contacts edit; archived contacts are read-only until restored.
  - Actions: WhatsApp (`wa.me` from mobile, then WhatsApp, then phone via `contactWhatsAppNumbers` + `getLeadWhatsAppUrl`; records `contacts.recordContactWhatsAppContact`), Create an Email (shared `RecordEmailDialog` with templates, variables, and attachments → `contactEmails.sendContactEmail`, personal `@<company email domain>` sender, opt-out and suppression enforced), Schedule Meeting (shared `RecordMeetingAction`, calendar edit), Create Task (`LeadTaskAction` with `linkedEntityType: "contact"`, tasks create), Contact left, Add to Forecast.
  - Contact information saves through `contacts.updateContact` with the full record (it overwrites omitted fields); `mobile` and `emailOptOut` are patched only when sent.
  - Activity, notes, and demo booking use `contacts.logContactActivity` (rules in `convex/contactActivity.lib.ts`) and `crm_contact_activity_entries`; counts are added to today's `crm_activity_logs`, note text never goes into audit data. Booking a demo needs Demos edit and an organization-linked contact; the demo is linked to the contact's single open Deal (`sourceContactId`), else a single open Lead at the organization with the same email.
- Convert to lead: the drawer button (`onConvertToLead`, hidden for archived contacts, disabled without an email) and the selection-toolbar "Convert to lead (n)" action both need `can("leads","create")` and confirm with `BulkConfirmDialog`. They call `leads.convertContactToLead` / `leads.convertContactsToLeads` (client batches of 100). Mapping and duplicate rules live in `convex/contactLead.lib.ts`: New lead, source "Existing Contact", data source "Contacts module", company = organization else contact name, region = mailing province else organization region, owner = contact owner if they can work leads else the converter, `sourceContactId` set. Contacts without email or archived are skipped; a contact with an open lead (same `sourceContactId`, or same organization/company and matching email or name) counts as "already a lead". The contact itself is never changed.

## Verification

- `npx tsc --noEmit`
- `npm run test:contact-zoho-import`
- `npm run test:crm-record-merge`
- `npm run test:record-archive`
- `node --test --experimental-strip-types tests/contact-views.test.ts`
- `node --test --experimental-strip-types tests/contact-bulk-update.test.ts`
- `npm run test:contact-lead-convert`
- `npm run test:contact-details`

## Child DOX Index

- No deeper child DOX docs yet.
- Region filter: a type-to-search Region picker (`SearchSelect`, `contact-views.ts` `region`); the contact's mailing province, else its organization's region, matched on the server ignoring case.
- Owner filter: a type-to-search Owner picker (`ownerName` view filter, options from `listContacts` `filters.owners`), saved with views.
- Contact names in the list are `RecordLink`s (open in a new tab). `?contact=<id>` falls back to `contacts.getContactById` when the list doesn't contain the contact (other view, filters, archived), so a contact opened in a new tab always shows.

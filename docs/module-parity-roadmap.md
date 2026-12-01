# CRM Module Parity Roadmap — from user-session transcript

## Context

A CRM user (sales lead) reviewed the app and asked that **every module behave like Leads** ("like an online shop — whichever tab you're in, you can add to cart"). Concretely they want, everywhere: saved views, multi-select, mass field updates, mass delete, archive, and mass email. Their immediate pain is **Tasks**: ~120 tasks show as overdue even though the work is done, and they cannot bulk-email the linked people (e.g. "follow up on email + price list"), bulk-mark Done, or get prompted to create a follow-up task afterwards.

This file is the checkbox tracker for the work. Each phase box is ticked only after its verification passes. Execution happens later, phase by phase.

## Transcript → requirements

| # | Transcript statement | Requirement |
|---|---|---|
| R1 | "Whatever you've done in Leads… the functionality needs to be on everything" | Lead-style list workspace in all modules |
| R2 | "being able to save the view" | Saved views in every list module |
| R3 | "select multiple … and update" / "mass update certain fields throughout" | Multi-select + Select All filtered + bulk field update everywhere |
| R4 | "a lead could leave the organization" | Bulk/quick update of contact fields (email, contact person, organization link) |
| R5 | "from any module, archive a lead or mass delete" | Archive/restore + bulk delete everywhere, incl. acting on linked Leads |
| R6 | "Even in the tasks… sending an email after mass selecting" | Bulk email from Tasks (and other modules) to linked records |
| R7 | "send an email with the price list" | Email attachments, incl. a stored reusable price list |
| R8 | "once it's sent… on the very same page, update the status to Done" | Post-send bulk status update on same page |
| R9 | "120 of them are overdue" | Bulk status update for Tasks; fix Overdue counting |
| R10 | "after marking something Done… ask if you want to create a follow-up task" | Follow-up task prompt (single + bulk), linked to same record |

## Current-state gaps (verified in code)

- Saved views only in Leads (`convex/leadViews.ts`) and Deals (`convex/dealViews.ts`).
- Selection/bulk toolbars are bespoke per module (Leads toolbar inline in `src/routes/leads.tsx`); no shared component.
- Tasks: only `deleteTasks` is bulk; no bulk status, no `listTaskIds` (Select All limited to loaded list), no email.
- "Overdue" is both a stored status and derived (`isOverdueTask`, `convex/tasks.ts:237`) → KPI vs column mismatch.
- Archive exists only for Quotes (`quotes.setQuotesArchived`); Organizations' `archiveOrganization` just sets `Lost`.
- Multi-recipient email exists only in Forecast (`forecastEmailActions.sendCampaign`); attachments only for quote PDFs (`quoteEmails.ts`); no Convex file storage used anywhere; no price-list document.
- No follow-up prompt anywhere; only `createFollowUpTaskForDemo` (`convex/demos.ts:146`) auto-creates one.

## Phases

### [x] Phase 1 — Tasks: bulk status + follow-up prompt (R8, R9, R10)
Fastest relief for the 120 overdue tasks. Complete: deployed and manually verified.
- [x] Select All across the filtered set — no separate `listTaskIds` needed: `tasks.listTasks` is unpaginated and already returns the complete filtered result, so selection spans it. Editors can now select (previously delete-only).
- [x] `tasks.updateTasksState` (status and/or priority) mutation: ≤100 ids, Task edit authorization, `completionTimestampForStatus`, audits each change (`task.completed` when newly Done).
- [x] Tasks toolbar: "Mark done", "Set status", "Set priority" with confirmation (List + Kanban), batched by 100 in `use-tasks-page.ts`.
- [x] Overdue is derived (not Done and due date before today, or legacy stored `Overdue`) for the KPI, Kanban column and status filter; `Overdue` is not a bulk target. No stored-data backfill was needed: legacy `Overdue` rows can be fixed with bulk "Mark done" / "Set status".
- [x] Follow-up prompt after Done (card/list Done, detail drawer, bulk): "Create a follow-up task?" with title (single only) and due date (default +3 days). Copies owner, priority, contact and linked record.
- [x] `tasks.createFollowUpTasks` bulk mutation (≤100), stores `crm_tasks.sourceTaskId` (indexed), skips sources that already have an open follow-up.
- [x] Tests: `npm run test:task-bulk-status` (`convex/taskFollowUp.lib.ts`, `src/features/tasks/application/follow-up-task-defaults.ts`, `bulk-task-state.ts`).
- [x] Deployed with `npx convex dev --once` (adds `crm_tasks.by_sourceTaskId`); `updateTasksState` and `createFollowUpTasks` present in `convex function-spec`; `npm run build` passes. Live data: 465 tasks, 122 derived Overdue, 0 stored `Overdue`.
- [x] Manual check on `/tasks` (signed-in user): Overdue KPI = Overdue column, Select All, Mark done, Set status/priority, follow-up prompt (single + bulk).

### [ ] Phase 2 — Shared bulk email engine + attachments + Tasks email (R6, R7, R8)
Code complete and deployed; phase box is ticked after the manual check below.
- [x] Convex file storage: `crm_email_attachments` (name, storageId, contentType, size, kind `price_list|general`, active, uploader). Single admin/sales-manager-managed **price list** (Settings > Price list; replacing deactivates, never deletes, earlier versions); per-send ad-hoc uploads owned by the uploader. `convex/emailAttachments.ts`.
- [x] Recipient resolution (`convex/bulkEmails.ts` + pure `convex/bulkEmail.lib.ts`): Task → Lead email; Deal contact email then source Lead; Contact (opt-out respected); Organization primary emailable contact then Organization email; Demo contact/Lead/Organization; Account emailable contact. Missing and suppressed sources are reported, not sent.
- [x] Bulk send action `bulkEmailActions.sendTaskBulkEmail`: personal sender, suppression, dedupe by normalized address, merge fields (`{{first_name}}`, `{{name}}`, `{{company}}`, `{{sender_name}}`), up to 3 attachments (10 MB each, 20 MB total), ≤100 recipients from ≤500 tasks, idempotent per request key (`crm_bulk_emails` / `crm_bulk_email_messages`), Resend idempotency per stored message, accepted-send-only activity/contact timestamps, `lead|deal|organization.email_sent` + `task.email_sent` audits.
- [x] Shared `src/components/bulk-email-dialog.tsx` (same visual language as `email-composer-dialog.tsx`): recipient preview (resolved / skipped with reasons), merge-field buttons, price-list checkbox, file upload, result summary.
- [x] Tasks: "Email selected" → send → result summary → **"Mark N emailed tasks Done"** → Phase 1 follow-up prompt.
- [x] Tests: `npm run test:bulk-email` (dedupe, missing/suppressed reporting, organization contact choice, templating, content and attachment validation).
- [x] Deployed with `npx convex dev --once`; functions present in `convex function-spec`.
- [ ] Manual check on `/tasks` (note: deployment has `RESEND_TEST_MODE=false`, so sends are real): upload a price list in Settings, select a task linked to your own lead/contact email, email it with the price list, mark Done, create follow-up.
- Known limit: 50 of the 122 overdue tasks are `internal` (imported without a resolvable record), so they are reported as skipped; link them to records to email them.

### [ ] Phase 3 — Archive & restore across modules (R5)
Code complete and deployed; phase box is ticked after the manual check below. Decision: owner-only — sales users archive only their own records; sales managers and administrators archive any.
- [x] Optional `archivedAt/archivedByUserId` on `crm_leads`, `crm_deals`, `crm_contacts`, `crm_organizations`, `crm_tasks`, `crm_accounts`; shared rules in `convex/recordArchive.lib.ts` (idempotent, audited, independent of status).
- [x] Bulk `setLeadsArchived`, `setDealsArchived`, `setContactsArchived`, `setOrganizationsArchived`, `setTasksArchived`, `setAccountsArchived` (≤100, authorize all rows first). Archived rows excluded from lists, Select All ids, saved-view counts, filter options, summaries, pickers, global search, Forecast Campaigns/KPIs/audiences, and bulk email; shared `ArchiveScopeToggle` (Active / Archived) with Restore in every module. Archived records are read-only until restored; delete still allowed.
- [x] Organizations' `archiveOrganization` is now a real archive (status unchanged, no more `Lost`).
- [x] Cross-module "Archive linked leads" (`recordArchives.archiveLinkedLeads`) from Tasks, Deals, and Organizations selections; leads you may not archive are skipped and reported.
- [x] Bulk delete added for Accounts (`deleteAccounts`) and Products (`deleteProducts`) with existing permission rules and audits.
- [x] Tests: `test:record-archive`, `test:lead-archive`, `test:deal-archive`, `test:organization-archive`, `test:task-archive`, `test:account-archive`; related suites pass. (`test:forecast-dashboard` fails at HEAD already: Node cannot resolve an extensionless import in `forecastPipeline.lib.ts`.)
- [x] Deployed with `npx convex dev --once`; functions present in `convex function-spec`.
- [ ] Manual check: archive/restore one own record in each module; confirm a sales user cannot archive another owner's record; Archive linked leads from Tasks; archived lead disappears from Leads, global search, Campaigns, and bulk email.

### [ ] Phase 4 — Shared list-workspace kit + saved views everywhere (R1, R2)
Code complete and deployed; phase box is ticked after the manual check below.
- [x] Shared presentation kit: `src/components/selection-toolbar.tsx` (`SelectionToolbar`, `StartSelectionButton`) and `src/components/bulk-confirm-dialog.tsx`, adopted in Tasks, Organizations, Contacts, Accounts, and Demos (Leads/Deals keep their existing toolbars).
- [x] Generic saved views: `crm_saved_views` keyed by user + module and `convex/savedViews.ts` (same contract as `leadViews.ts`: private, auto-save, close/reopen, rename, delete view only); `crm_lead_views` / `crm_deal_views` untouched.
- [x] Shared `SavedViewsBar` (`src/components/saved-views-bar.tsx`) + `useSavedViewsWorkspace` adopted in Tasks, Organizations, Contacts, Accounts, Demos, each with a module `getSavedViewCounts` query that reuses its list filtering.
- [x] Select All: Organizations keeps `listOrganizationIds` across pages; Tasks, Contacts, Accounts, and Demos list queries are unpaginated and already return the full filtered set (no extra ids query needed). Demos bulk delete now batches by 100.
- [x] Tests: `test:saved-views`, `test:task-views`, `test:organization-views`, `test:contact-views`, `test:account-views`, `test:demo-views`.
- [x] Deployed with `npx convex dev --once`; functions present in `convex function-spec`.
- [ ] Manual check: in each module create a view, change filters (auto-saves), close and reopen it, check counts, rename, delete; Select All + a bulk action through the shared toolbar.

### [ ] Phase 5 — Bulk field update + bulk email parity in every module (R3, R4, R6)
Code complete and deployed; phase box is ticked after the manual check below.
- [x] Per-module "Bulk update" (filter-style multi-field `BulkFieldUpdateDialog`: column + exact value rows; `bulkUpdate<Module>Fields({ids, updates})`, ≤100 records and ≤10 fields per call in one transaction, archived skipped, audited): Leads (status, owner, source, next action/date, organization, terms, loss reason, rating, industry, organization type, state); Deals (owner, status, next action, follow-up date, close date, lead source, loss reason); Organizations (owner, status, region, type, terms, city, next follow-up date); Contacts (role, organization, account, owner, department, decision role, influence level, relationship strength, preferred communication); Tasks (owner, type, due date, status, priority); Demos (salesperson, status limited to Cancelled/No-show, type, next action, follow-up date).
- [x] "Contact left the organization": Leads `replaceLeadContact` (previous contact kept as an attributed note) and Contacts `markContactLeftOrganization` (archive or unlink, optional replacement contact, optional update of matching Leads at that organization).
- [x] Bulk email engine generalized (`previewBulkEmail` / `sendBulkEmail` by module) and wired into Leads, Deals, Organizations, Contacts, and Demos via `RecordBulkEmailDialog`; Tasks keep their email → Mark done flow.
- [x] Follow-up tasks after any bulk email (`createBulkEmailFollowUpTasks`, once per batch, linked to each recipient record).
- [x] Tests: `test:bulk-update`, `test:lead-bulk-update`, `test:deal-bulk-fields`, `test:organization-bulk-fields`, `test:contact-bulk-update`, `test:task-bulk-fields`, `test:demo-bulk-fields`.
- [x] Deployed with `npx convex dev --once`; functions present in `convex function-spec`.
- [ ] Manual check: Bulk update in each module; Email selected from Leads/Deals/Organizations/Contacts/Demos (real sends) then Create follow-up tasks; Contact left flow on a lead and on a contact.

## Open decisions (confirm before the relevant phase)
1. ~~Price list~~ — implemented in Phase 2 as a single admin/sales-manager-managed file.
2. ~~Archive ownership~~ — implemented in Phase 3 as owner-only for sales users; managers and administrators may archive any record.
3. ~~Bulk email shape~~ — implemented in Phase 2 as one personalized email per unique recipient.
4. ~~Follow-up default due date and owner~~ — implemented in Phase 1 as +3 calendar days (editable) and the source task's owner; change if the team prefers otherwise.

## Conventions for execution
Follow AGENTS.md contracts: thin routes, rules in `domain`/`application`/`*.lib.ts`, `requireX` guards + `ConvexError`, audit via `appendAdminAuditEvent` (add types in `convex/adminAudit.lib.ts` and `src/features/admin/domain/admin-audit-event.ts`), keep permission matrices in sync (`static-permission-service.ts`, `src/lib/auth-store.ts`, `convex/organizationManagementAccess.ts`), batch ≤100, update owning AGENTS.md files, add `test:*` scripts.

## Verification (per phase)
- `npx tsc --noEmit`; new `npm run test:*` for the phase; existing related tests (`test:task-access`, `test:task-details`, `test:lead-views`, `test:deal-views`, `test:quote-archive`).
- `npx convex dev --once` + `npx convex function-spec` for backend changes.
- Manual: `npm run dev` → Tasks: select overdue tasks → email with price list (`RESEND_TEST_MODE`) → mark Done → follow-up prompt creates linked tasks; repeat parity checks per module.
- Tick the phase box in `docs/module-parity-roadmap.md` only after the above pass.

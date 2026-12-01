# Purpose

This slice owns deal pipeline behavior and UI.

## Ownership

- Owns deal entities, repository interfaces, pipeline use cases, and deals page UI

## Local Contracts

- Deal stage and status rules should remain canonical in the domain layer.
- Summary and pipeline grouping calculations belong in the application layer.
- UI should consume feature adapters and use cases instead of mutating route-local mock state.
- Deals owns the opportunity Pipeline and hosts the shared Quotes workspace as a second subpage. Quotes still owns quote, invoice, review, delivery-note, and Sales behavior; Deals must not duplicate those workflows or render a nested application shell.
- The deal pipeline imports CSV/Excel through a bulk Convex upsert keyed by normalized deal name and account, and exports its round-trip column shape as XLSX or CSV.
- Zoho deal imports retain description, lead source, loss reason, and last activity, normalize source stages into the canonical pipeline, and assign ownership to the authenticated importer regardless of spreadsheet owner text.
- Deal editors can select and delete individual, multiple, or all filtered deals from table and Kanban views; read-only Deal viewers cannot delete. The deals bootstrap lock must prevent deleted demo deals from respawning after the pipeline is cleared.
- Deal filters use case-insensitive exact-value AND matching across the complete persisted dataset. Filter-option queries remain independent of active filters, and table-column visibility is a browser-local presentation preference that does not alter Kanban cards.
- Deal search is debounced, case-insensitive partial matching over identifying fields. It combines with exact filters and scopes summaries, Kanban/table results, exports, and bulk selection.
- Deals have their own free-text **Tag** (independent of the linked Lead's tag): filter/table column, deal form field, and bulk-update field (`tag` in `convex/dealBulkUpdate.lib.ts`, deal-only, blank removes it). The Sort menu's **Date added** group (Any time, Today, Yesterday, Past 7 days) filters by the deal's `createdAt` on the server (rows, Kanban, summaries, Select All, view counts) and is saved in the deal view as `addedPeriod`.
- Deal saved views are private to each authenticated Deals viewer, including read-only users. Named views persist exact filters, search, Table/Kanban mode, visible columns, and open state in Convex; changes save manually (an amber dot and "Unsaved changes" with Discard / Save; "Save as new view" builds a new view on top of a saved one without changing it; `sameDealViewConfiguration`), closed tabs can be reopened, and deleting a view never deletes Deal records. All Deals and named tabs show counts derived from the same pipeline-visibility, filter, and search rules as the Deals workspace.
- A deal starts when a quote is created: the Deals module shows opportunities at 40% (Quote awaiting approval) or later, including Closed Won, regardless of value (`isDealPipelineVisible` in `convex/dealVisibility.lib.ts`). Positive-value Closed Lost records remain visible as history. Earlier stages (0-20%) live in Leads and Campaigns and are excluded consistently from rows, summaries, filters, exports, saved-view counts, search, and bulk selection. Stage pickers and the bulk "Change stage" list offer only `DEAL_PIPELINE_STAGES` (40/50/80/100); new deals default to Quote awaiting approval. Reopening a lost or won deal through its status returns it to Quote awaiting approval (`classificationForStatus`, `stageForStatusChange`), and the server then reclassifies it so an approved quote lifts it to 50%.
- Loss reason is a dropdown of the fixed `LOSS_REASONS` (`convex/lossReasons.lib.ts`, `ui/loss-reason-select.tsx`); `deals.createDeal`/`updateDeal` reject other values except a record's unchanged legacy text, which stays selectable. Imports keep historic free text.
- Deal stage and probability are one classification: Uncontacted 0%, Contacted 10%, Demo Given 20%, Quote Pending Approval 40%, Quote Sent 50% (shown as "Quote approved"), Approved 80% (shown as "Customer approved"), and Closed Won 100%; display labels come from `DEAL_STAGE_LABEL`. Closed Lost is the sole exception at Contacted/0%; reopening a closed deal through a stage change resets its status to On Track.
- Deal editors can bulk-classify manually selected or all filtered Deals. Large selections batch in groups of 100, stage and probability update atomically, each change is audited as `forecast.probability_changed`, and active At Risk/Blocked statuses are preserved. "Mark customer approved (80%)" (`CUSTOMER_APPROVAL` in `application/bulk-update-deals.ts`) passes `onlyFromProbability: 50`, so only quote-approved deals move to 80% and the rest are reported as skipped.
- Create and detail editors treat stage as the editable classification field and render probability as derived read-only data. Imports and legacy stage values must normalize into the same canonical mapping.
- Deal table rows open a detail drawer outside selection mode. Every Deals viewer may edit the persisted Deal information in that drawer, including stage, status, probability, value, ownership display, dates, and follow-up fields. Broader create/import/delete, activity, demo, and email actions retain their existing permissions.
- Deal-detail submissions persist Deal-only history while incrementing the authenticated user's current-day Activity totals; linked Lead history must remain unchanged.
- Deal email sends require the authenticated user's configured `@<company email domain>` sender identity and use it for both From and Reply-To.
- Deal rows, Kanban cards, and the detail drawer expose linked quote viewing. All quotes linked to the deal are viewable by deal viewers. One editable quote opens directly at `/deals?section=quotes&quote=<id>`, a read-only quote (created by another user) opens the shared `QuotePreviewDialog`, multiple quotes open a chooser, and no linked quotes render a disabled action.
- A quote opened while a deal drawer is open carries `returnDeal` in the Deals search; closing the quote preview (`QuotesWorkspace` `onPreviewClose`) navigates back to `?deal=<id>`, reopening that drawer with the pipeline search intact. Quotes opened without an open drawer, or from the Quotes tab, close back to the quotes list.
- The Quotes tab and embedded workspace require both Deals and Quotes access. `quoteSection` records the shared workspace section in the URL, while quote/opportunity/organization inputs are translated by the Deals navigation adapter. Switching subpages keeps Pipeline hooks mounted to preserve active saved views, filters, search, and display state, but closes Pipeline dialogs.
- Authorized Deal-id route deep links load only pipeline-visible Deals independently of the active saved view and open the existing detail drawer.

## Work Guidance

- Deal email wrappers forward optional `messageDocument` from the shared composer to the send action; never discard formatting while adapting the recipient.

- Deal drawer demo bookings atomically save the demo, activity, and a pending confirmation email to the current saved prospect email. The UI shows the recipient and delivery status and offers permission-gated retry. Stable submission keys prevent duplicate demos and counters after repeated saves; retries send email only. Like Lead bookings, a missing/invalid or suppressed recipient, or missing personal sender settings, no longer block the booking: the demo and activity are saved without a confirmation email and the toast gives the reason (`confirmationSkippedReason`).
- Activity parity with Leads: the Deal drawer's Chat on WhatsApp records contact (`deals.recordDealWhatsAppContact`, moves the deal to Contacted), and Deals selection has **Log activity** (shared `LeadBulkActivityDialog` with `noun="deal"`, `deals.bulkLogDealActivity`, batches of 100): Call made and/or an impromptu completed demo per deal on a past or today date.

- Next actions are Tasks: Deals have no Next Action / Next Action Date (follow-up) fields. The Deal drawer's "Create task" (`LeadTaskAction` with a `deal` link, Task creators only) records the next step. "Last Contact" (table column keyed `lastContactedAt` for saved views, drawer row) shows the mapped `lastActivityAt`, the latest update to the Deal or its Lead; the shared Lead "Last Contact Date" is read-only.
- Deal capture and both editors reuse Company, Contact's Name, Email, Lead Owner, Lead Source, and Description instead of duplicating their Lead equivalents. Additional fields are defined in `domain/deal-lead-fields.ts` and rendered by `ui/deal-lead-fields.tsx`; owner selection uses active user IDs. New deals require first/last name, company, and email; incomplete legacy deals remain editable.
- Shared prospect details live on the linked Lead, project reactively into Deal queries, and synchronize through authenticated backend helpers. Deal creation atomically creates its Lead and one primary opportunity; legacy deals acquire a Lead only when shared details change. Shared edits require Leads edit access; deal-only fields retain existing permissions. Stage/status remain independent from Lead Status.
- Deal details expose Create quote for Quotes creators, opening the shared Quotes workspace within Deals with opportunity and company prefilled and retaining the quote sourceDealId link.
- A Deal backed by a delivered quote reads its grand total from that quote and renders Value read-only. Backend updates reapply quote authority; Lead lifecycle ensures must not replace the quote amount.

- Important files:
  - `domain/deal.ts`
  - `application/list-deals-overview.ts`
  - `application/deal-spreadsheet.ts`
  - `application/deal-quote-links.ts`
  - `application/deal-views.ts`
  - `infrastructure/export-deals-file.ts`
  - `infrastructure/in-memory-deal-repository.ts`
  - `ui/deals-page.tsx`
  - `ui/use-deals-page.ts`
  - `ui/use-deal-views-workspace.ts`
  - `ui/deal-views-bar.tsx`
  - `ui/deal-detail-sheet.tsx`
  - `ui/deal-quote-picker-dialog.tsx`
  - `ui/use-linked-deal-quotes.ts`
  - `ui/deal-email-dialog.tsx` (thin wrapper over the shared `RecordEmailDialog`: templates, variables, attachments → `dealEmails.sendDealEmail`)

- Kanban columns are the four deal stages plus a Closed lost column grouped by status (`dealKanbanColumn`). Cards can be dragged between deal stages (shared `useKanbanDrag`, rule `canDropDealOnStage` in `domain/deal.ts`); nothing can be dropped into Closed lost, so losing a deal goes through the drawer where the loss reason is chosen. Drops call `deals.updateDealStage`, so stage↔probability and Closed Won/reopen status rules stay server-side. Columns are grouped client-side from `getOverview` stages so stage counts and totals follow a pending move. Drag is off in selection mode, the Archived scope, and for non-editors.
- Deals have an Active / Archived scope (`ArchiveScopeToggle`, local page state, not saved in views). `deals.getOverview` and `deals.listDealIds` accept `archiveScope`; filter options and saved-view counts use active deals only. Selection mode offers Archive / Restore (`deals.setDealsArchived`, batches of 100) and "Archive linked leads" (`recordArchives.archiveLinkedLeads` with source `deal`). Archiving is owner-only: sales users may archive only deals they own (canonical Lead owner id, else Lead/Deal owner name); sales managers and administrators may archive any deal, and a batch containing a non-owned deal is rejected. Archived deals reject detail edits, stage/status/classification changes, activity, and email until restored; deletion still works.

- Deals "Bulk update" (Active view, Deal editors) uses the shared filter-style `BulkFieldUpdateDialog`: pick a column, pick or type the exact value, add it, and add more columns before applying. `deals.bulkUpdateDealFields({ dealIds, updates })` applies every update to at most 100 deals per call in one transaction (client batches via `runBulkUpdateInBatches`); columns are Owner, Status, Close date, Lead source, and Loss reason (the fixed list; "No reason" clears). Lead source on Lead-linked deals is saved on the Lead and re-projected; Close date and Loss reason are stored on the deal. Allowlist and value rules live in `convex/dealBulkUpdate.lib.ts`. Owner must be an active assignable CRM user; for Lead-linked deals the Lead owner fields and owner user id change and are re-projected to every linked Deal (plus the primary opportunity owner), audited as `lead.reassigned`; standalone deals change `ownerName`. Status applies the same classification invariant as `updateDealStatus`. Archived deals are skipped. Each changed deal is audited as `deal.updated` (field and old/new value) and refreshes its activity/Last Contact.
- Deals "Email selected" (Active view) opens the shared `RecordBulkEmailDialog` with module `deals`: recipients resolve from the deal contact email, then the source Lead; after sending, follow-up tasks can be created for each emailed record.

- Deals sorting: `application/deal-sort.ts` (options in `convex/dealSort.lib.ts`: Recently updated, Date added, Name, Account, Value, Close date, Probability, Last activity = `lastContactedAt`; default updatedAt desc) is applied client-side in `useDealsPage` to the table rows and to each Kanban stage's cards, since `deals.getOverview` returns the complete filtered pipeline. The sort is part of the saved view configuration (`crm_deal_views.sort`, optional; `dealViews` rejects unknown keys, legacy views fall back to the default) and the `SortMenu` sits beside the filter popover.
- A lead-linked Deal's Description is its Lead's read-only "Lead source details" (detail sheet and edit dialog); `dealLeadDetails` only sets it when creating a new Lead. Standalone Deals keep an editable Description.

## Verification

- `npx tsc --noEmit`
- `npm run test:kanban-drag`
- `npm run test:deal-views`
- `npm run test:deal-quote-links`
- `npm run test:deal-lead-details`
- `npm run test:deal-demo-confirmation`

## Child DOX Index

- No deeper child DOX docs yet.
- Region filter: `region` comes from `mapDeal` (the linked lead's Region, else the organization's); also shown as a table column.
- 80% (`Approved` stage) is labelled **Proforma invoice** and can't be chosen by hand: the stage pickers disable it (`isManualStageChoice`), Kanban won't drop into it (`canDropDealOnStage`), and the "Mark customer approved (80%)" bulk action was removed. It is set only when a quote is approved as an invoice. View buttons name the linked document (quote / proforma invoice / invoice).
- Closed won (100%) is likewise never chosen by hand: stage/status pickers disable it (`isManualStatusChoice`), Kanban won't drop into it, and bulk status no longer offers it. It is set when a Sales Manager marks the invoice paid.
- Deep link `/deals?status=<status>` (Home dashboard Won Deals / Lost Deals cards) switches to All Deals, Active scope, with only that Status filter, then removes the param (`parseDealsWorkspaceSearch` keeps it).
- Record names/numbers in this module's lists and boards are shared `RecordLink`s (`src/components/record-link.tsx`): left click works as before, right-click > Open link in new tab opens the record's deep link.

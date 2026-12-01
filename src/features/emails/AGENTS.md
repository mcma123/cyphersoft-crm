# Purpose

This slice owns the Emails module (`/emails`): the page shell with Send, Templates, Reports, and Settings sections, the Send page, bulk-email templates, signatures, sender settings, and the price list panel.

## Ownership

- Owns email template presentation, filtering/sorting, and Convex integration under `src/features/emails`.
- Owns the Emails page shell, URL navigation, the Send page, and the Settings section (sender settings, signature, price list) moved here from `src/features/settings`.
- Server rules live in `convex/emailTemplates.lib.ts` (shared, browser-safe) and `convex/emailTemplates.ts` (queries/mutations).

## Local Contracts

- CC on one-to-one emails: `ui/team-cc-select.tsx` (`TeamCcSelect`) picks any other active team member (admins, sales managers, salespeople) from `emailCc.listCcTeamMembers`; values are user ids. It sits under the recipients in `RecordEmailDialog` (via the composer's `extraFields` slot) and under To in `QuoteEmailDialog`, and resets on every open. Each send action takes `ccUserIds` and resolves addresses with `internal.emailCc.resolveCcEmails` (see `convex/AGENTS.md`). Bulk sends have no CC.
- `ui/record-email-dialog.tsx` (`RecordEmailDialog`) is the one-to-one "Create an Email" composer used by the Lead, Deal, Contact, and Organization drawers: the Send composer (templates, variables, price list and files, Save as template via `TemplateEditorSheet`) with a one-recipient preview. Each module keeps its own send action (`leadEmails`, `dealEmails`, `contactEmails`, `organizationEmails`), which accepts `templateId` / `attachmentIds` and fills in the variables on the server.
- Merge fields, subject/body limits, and rendering come from `convex/bulkEmail.lib.ts` via `convex/emailTemplates.lib.ts`; never redefine them in the UI.
- Client validation (`validateEmailTemplate`) is advisory; Convex re-validates every write and enforces ownership, sharing, and the 100-templates-per-user limit.
- `src/routes/emails.tsx` stays a thin binding (`validateSearch: parseEmailsSearch`, `component: EmailsPage`); route registration does not live here.
- Access: the page requires `can("emails")` (else `NoAccess`); Send and Templates require `can("emails", "edit")`; view-only profiles see Reports (their own sends) and Settings. Server rules stay authoritative.

## Work Guidance

### Shell and navigation

- `application/emails-navigation.ts`: `parseEmailsSearch` accepts `section: "send" | "templates" | "reports" | "settings"`, an optional `templateId`, and the report filter params (only with `section=reports`); `resolveEmailsSection` falls back to `send` for editors and `settings` for view-only profiles (also when a view-only user requests send/templates); `sendWithTemplateSearch(templateId)` builds the "use template" link.
- `ui/emails-page.tsx` (`EmailsPage`): AppShell header "Emails" and URL-driven Tabs (tab change navigates). The Send tab stays mounted (`forceMount`, hidden when inactive) so a draft survives tab switches. Templates `onUseTemplate` navigates to `section=send&templateId=...`.
- Settings section renders `EmailSettingsPanel` (personal sender + "Name in emails"), `SignatureSettingsSection`, and `PriceListPanel` (everyone downloads; admins/sales managers upload/replace/remove, enforced in `convex/emailAttachments.ts`). User-facing copy refers to this place as "Emails > Settings".
- Sender rules: personal sender addresses use the Company Profile sender domain (`emailSenderDomain`, default `DEFAULT_COMPANY_PROFILE.emailSenderDomain`); the browser submits only the local part; Convex validates, enforces uniqueness, and builds the address. Sender settings are separate from login email fields.

### Send page

- `ui/use-email-send.ts` (`useEmailSend`): module choice (only modules passing the client hint: Leads `assign`, others `edit`; server `canEmailFromModule` is authoritative), 300 ms debounced search, Only mine, Leads/Deals `filters` (reset on module change and new email), selection of ids capped at 1,000 (`MAX_SELECTED_RECIPIENTS` = `MAX_LARGE_BULK_EMAIL_RECIPIENTS`; preview and send pass `allowLargeBatch: true`), `selectAllMatching` (one `emailRecipients.listRecipientIds` call with the list's arguments; notices for skipped or too many matches), live `bulkEmails.getBulkEmailProgress` as `liveResult`, `stalled` (`isBulkEmailStalled`, rechecked every 30 s) and `resume` (re-sends with the same request key), recipients from `emailRecipients.searchRecipients` (limit 100), debounced `bulkEmails.previewBulkEmail({module, ids})`, sender status, attachments, templates, and `bulkEmailActions.sendBulkEmail` with `templateId`.
- One `requestKey` per compose session. After the first send attempt the recipient selection is locked so a retry with the same key cannot target a different audience. `reset` ("Start a new email") makes a new key, clears the selection, remounts the composer, and clears `templateId` from the URL.
- `ui/send-panel.tsx` (`SendPanel({templateId?, onTemplateChange})`): step 1 Recipients (module select, search, Sort/When, a "Filters" field for Leads and Deals (`ui/recipient-filters.tsx` `RecipientFilters`: field + existing value from `leads.listLeadFilterOptions`/`deals.listDealFilterOptions`, removable chips, Clear filters), Only mine switch, the match count "N leads match · showing first 100" from `searchRecipients.total`, results table with checkboxes; rows without a sendable address are muted and not selectable; "Select visible" adds emailable visible rows; "Select all N matching" appears when the list is truncated and is disabled above 1,000), step 2 Compose (inline `BulkEmailComposer` with the template picker, "Save as template" opening `TemplateEditorSheet`, live progress for sends over 100 with a "Resume sending" button once the batch is stalled, and `FollowUpTasksAction` on the result after sending finishes). Shows a callout linking to Emails > Settings when no sender is configured. Single column on small screens, two columns from `xl`.
- A `templateId` search param preselects that template once the list loads; picking a template (or saving a new one) replaces the URL param.
- `ui/approved-quotes-panel.tsx` (`ApprovedQuotesPanel`, below the two steps) lists quotes approved by a sales manager whose opportunity is at 50% (`quotes.listApprovedQuotesForEmail`, owner-scoped like other quote document actions; returns `null` and hides for profiles that cannot email quotes). Each row opens the shared `QuoteEmailDialog` prefilled with the opportunity contact email, so the quote PDF, multi-recipient rules, approval gate, and email log stay in one place. Quotes are never attached to bulk sends because each quote belongs to one customer.

### Templates

- All message editors and formatted previews use shared `EmailBodyEditor`/`EmailBodyPreview`. Templates carry optional serialized `bodyDocument` through create/edit/duplicate, selection, and Save as template; bulk sends pass `messageDocument` and preserve it for retries. Regular template limits count visible text. Saved signatures display at half their prior size through shared `signatureDisplayWidth`; stored PNGs are unchanged.

- `ui/use-email-templates.ts` exposes `useEmailTemplates()`, `useEmailTemplate(id)`, and `emailTemplateRefs` (= `api.emailTemplates`); the hook accepts plain string ids and casts them to Convex ids.
- `ui/templates-panel.tsx` exports `TemplatesPanel({ onUseTemplate? })`: search, Mine/Shared/All filter, stored sort (`cyphersoft:emails:templates:sort:v1`), and card actions (use, edit, duplicate, share/unshare, archive).
- `ui/template-editor-sheet.tsx` exports `TemplateEditorSheet({ open, onOpenChange, initial?, templateId?, onSaved? })`; without `templateId` it creates (also used for "Save as template").
- Templates are private to their owner unless shared. Only `sales_manager`/`admin` share/unshare and may edit or archive shared templates owned by others. Archive is a soft delete. Duplicates belong to the caller and start unshared.
- Users without `can("emails", "edit")` (e.g. Product / Stock Manager) see a no-permission message instead of the library.
- `application/template-sort.ts` owns sort options (Recently updated default, Name, Last used, Date added) and the scope/search filter.

### Signatures

- Every active user may draw, replace, disable, or remove only their own email signature; server rules live in `convex/emailSignature.lib.ts` (browser/test safe: content ID, size and dimension limits, HTML snippet) and `convex/emailSignatures.ts` (queries/mutations, audited as `settings.email_signature_updated`).
- `ui/signature-pad.tsx` exports `SignaturePad` (ref: `SignaturePadHandle` with `undo`, `clear`, `isEmpty`, `exportSignature`). It is a dependency-free canvas with pointer events (`touch-action: none`), quadratic smoothing, and devicePixelRatio scaling. Ink is always `#111827` on a white pad in both themes; exports crop to the drawing plus padding, keep a transparent background, render at up to 2x (max 400px), and return `{ blob, width, height }` PNG.
- `ui/use-email-signature.ts` wraps upload (`generateSignatureUploadUrl` -> POST -> `saveMySignature`), `setSignatureEnabled`, and `removeMySignature`.
- Signature upload and preview URLs use `src/lib/convex-storage-url.ts` against the active `useConvex().url`; shared attachment uploads and price-list downloads use the same helper. Same-host HTTP storage URLs become HTTPS when the connection is HTTPS, without rewriting signed query strings. Deployment requirements live in `docs/email-storage-deployment.md`; verify transport rules with `npm run test:email-storage`.
- `ui/signature-settings-section.tsx` exports `SignatureSettingsSection` (Card with white-background preview, Draw/Redraw dialog, Remove confirmation, and the "Add my signature to outgoing emails" switch). The Emails shell mounts it; do not create routes here.
- Outgoing emails embed the enabled signature as an inline CID image (`cid:crm-signature`) after the message body; a missing, disabled, or unreadable signature sends the email unchanged. Plain-text bodies never include it.

### Reports

- The `approval` kind (internal quote/invoice approval emails) appears in Reports like other kinds and folds into the chart's "Other" slice; skipped colleagues without an email show as failures with "Recipient has no email set up".
- Section `reports` (icon `BarChart3`) is available to everyone with `can("emails")`, including view-only profiles (they get Reports + Settings). `convex/emailReports.ts` is authoritative: admins and sales managers see every sender (optional sender filter); everyone else is pinned to their own `senderUserId` regardless of client params (`canSeeAllEmailReports` in `convex/emailLog.lib.ts`).
- `application/email-report-filters.ts` owns report URL state: `preset`, `start`/`end` (custom only), `period`, `kind` (comma-separated kinds), `status`, `sender`, `tab` (table Sent/Failed). `parseEmailReportSearch` drops malformed values; `parseEmailsSearch` keeps them only when `section=reports`; defaults (Last 30 days, period per preset: this year -> month, last 3 months -> week, else day, tab all) are omitted from the URL. `customRangeError` validates custom ranges client-side so invalid ranges skip the queries instead of throwing. `emailLogTableStatus`: the global Status filter wins over the table tab. `emailLogRecordLink` maps lead/deal/contact/quote targets to `/leads?lead=`, `/deals?deal=`, `/contacts?contact=`, `/quotes?quote=`; organizations link to `/organizations` (no deep-link param yet).
- `ui/use-email-reports.ts`: `useEmailReport` (`emailReports.getEmailReport`), `useEmailLog` (`usePaginatedQuery` over `emailReports.listEmailLog`, 25 then 50 per Load more), `useEmailLogExport` (`useConvex().query(emailReports.exportEmailLog)` then `infrastructure/export-email-log.ts`, CSV/XLSX named `email-report-<start>-to-<end>.<ext>`, max 10,000 rows).
- `ui/reports-panel.tsx` composes `email-report-filters.tsx` (preset, custom dates, Day/Week/Month, type multi-select popover, status, sender for managers, Reset), `email-report-charts.tsx` (KPI cards; stacked Sent vs Failed bars; success-rate line; donut by type; failures by reason; sender bars for managers), and `email-log-table.tsx` (All/Sent/Failed tabs, 300 ms debounced search, horizontally scrollable table, failure tooltip with raw message/code/status, row click opens `email-log-detail-sheet.tsx`). `email-log-cells.tsx` holds the shared status badge, date formatting, and record link.
- Chart colors: sent `#0f8a5f` light / `#008300` dark, failed `#e0262d` / `#e66767`, success-rate blue, email types use fixed per-kind categorical slots (color follows the type, never its rank); Forecast campaign and Meeting invitation always fold into the gray "Other" slice. Pairs were checked with the dataviz palette validator; keep the stacked order and legends as secondary encoding.
- Data source contract: Reports read only `crm_email_log`. Every server send path (bulk, Lead/Deal/Contact/Organization one-to-one, quote/invoice, demo confirmation, Forecast campaign, meeting invitation) must record each attempt, success and failure, via `internal.emailLog.recordEmailAttempt` (or `safeWriteEmailAttempt` inside mutations) with a stable `sourceRef`, and throw `toResendSendError(error)` so Resend codes such as `rate_limit_exceeded` reach the failure reasons. Logging must never fail a send. History from before the log existed is filled by `npx convex run emailLog:backfillEmailLog '{}'` (idempotent; see `convex/AGENTS.md` for sources and sourceRef schemes). Backfilled bulk rows carry the unmerged template subject.
- Reports show a truncation alert when a range exceeds 15,000 rows (charts then cover the newest rows). Log search is substring over recipient, subject, sender, and linked record, applied in memory per page (max 2,000 scanned rows), so a page may be short with Load more still available.

## Verification

- `npx tsc --noEmit`
- `npx tsc --noEmit -p convex`
- `npm run test:email-document` (safe rendering, template persistence, legacy sends, and retry snapshots)
- `node --test --experimental-strip-types tests/email-templates.test.ts`
- `node --test --experimental-strip-types tests/email-signature.test.ts`
- `node --test --experimental-strip-types tests/email-log.test.ts` (email log rules, report ranges/buckets/aggregation, report access)
- `npm run test:email-sender-settings`, `npm run test:bulk-email`
- `npm run build` (regenerates `src/routeTree.gen.ts` for `/emails`)

## Child DOX Index

- No deeper child DOX docs yet.

- Booking links: templates and bulk sends may use `{{booking_link}}` (rendered as a "Choose a meeting time" link per recipient). Emails → Settings shows `booking-settings-section.tsx`: the viewer's booking readiness, and (admins and sales managers) the automatic booking email for Google Ads form leads: on/off, shared template, round-robin team with readiness, and the times offered on booking links. Rules live in `convex/AGENTS.md`.

- The Leads Filters also include **Next follow-up** (a date or "No follow-up"), e.g. to email the leads whose follow-up is due today.
- The Leads Filters include **Probability** (e.g. "10% · Contacted" to follow up with contacted leads); Leads and Deals show probability values with `formatProbability`.

- Send recipients: "Sort / show" (Name, Recently added, uploaded, reassigned, updated; options depend on the module via `recipientSortsFor`) and "When" (Any time, Today, Last 7/30 days) narrow the list so users can Select all and bulk send; date sorts add a relative-date column. Selection survives sort changes.

- Email signature: users can draw a signature or upload a PNG/JPEG/WebP image (`imageFileToSignaturePng` resizes to ≤ 800px and converts to PNG; saved with `source: "uploaded"`). Uploaded images show at half their stored width (max 400px) in previews and emails.

- Booking settings: per-day hours table, gap between appointments, max bookings per day, notice, days ahead, and the message shown after booking (also used in confirmation emails and the Google invite).
- Emails > Send lead and deal recipient filters include Region (same rules as the Leads and Deals pages). Several regions can be ticked at once (`MultiSearchSelect`, applied as ticked, one chip per region); a recipient in any of them matches. `normalizeRecipientFilters` lets `region` repeat (once per value, ignoring case) for leads and deals.
- The Leads **Product Interested** filter lists every product (the managed list, Active Products, and any other product on active leads) and matches leads that have that product among theirs.
- Emails from **Quotes** (client hint `can("quotes", "edit")`): rows are the quotes the user can see (salespeople their own, Sales Managers/Admins all), shown as contact or organization with "QT0012 · Organization · products". `QuoteRecipientFilters` (`ui/recipient-filters.tsx`) adds one or more Product filters (any match; options from `emailRecipients.listQuoteFilterOptions`, only products on visible quotes) and an optional Status (Draft, Sent, Accepted, Declined, Invoiced). Use it to email everyone quoted for a product, e.g. Cuberoid, with a template.
- A Google Calendar appointment-page link typed into a template or email is sent as each recipient's CRM booking link (same as `{{booking_link}}`), so bookings appear in the CRM Calendar; if the sender's Google Calendar is not booking-ready the original link is sent. See `convex/AGENTS.md`.

# Forecast Remodel and Email Engagement

## Purpose

Forecast is a sales workspace built on `crm_deals`. It uses seven fixed probabilities, keeps source Leads and Contacts intact, and supports product-specific, user-confirmed email touchpoints through the official Convex Resend component.

| Probability | Meaning                                                       | Set by      |
| ----------- | ------------------------------------------------------------- | ----------- |
| 0%          | Uncontacted lead                                              | automatic   |
| 10%         | Contacted (accepted email, WhatsApp click, logged call)       | automatic   |
| 20%         | Demo given (demo Completed or demos given logged)             | automatic   |
| 40%         | Quote created, awaiting sales manager approval                | automatic   |
| 50%         | Quote approved by a sales manager; ready to email to customer | automatic   |
| 80%         | Invoice conversion approved by a sales manager; awaiting payment | automatic/manual |
| 100%        | Closed won; invoice paid                                      | paid/manual |

The rules live in `convex/forecastRules.lib.ts`; `reclassifyDealOpportunity` in `convex/leadOpportunity.lib.ts` applies them after each lifecycle event. Automation moves up to the highest step the evidence supports; only quote events move a quote stage down (approved quote edited back to review or returned: 50% to 40%; quote declined: lower). Archiving, restoring, or deleting a quote never lowers a deal. 80%, 100%, and Closed Lost are never changed automatically. A sales manager approving a quote's invoice conversion raises its deal to 80%, and marking that invoice paid raises it to 100%. Users may still classify manually in either direction; Deals has a bulk "Mark customer approved (80%)" action that only moves 50% deals. Closed-lost deals stay in Deals and are excluded from the active Forecast workspace.

The 2026-10 ladder change is applied to existing data by `convex/forecastReclassify.ts` (`npx convex run forecastReclassify:run '{"dryRun":true}'`, then `'{"dryRun":false}'`): every 80% deal becomes 50%, 100% and Closed Lost stay, and everything else is recomputed from evidence (the old 20%+ counts as contacted).

## Architecture

- `crm_deals` remains the canonical forecast opportunity; every active Lead owns one primary Deal.
- Legacy Lead-linked duplicate Deals remain stored for history. Campaigns and Quote selectors expose only the highest-probability, most-recent primary Deal.
- Standalone Deals remain visible. Disqualified Leads are excluded, and Converted Leads reuse their primary opportunity.
- Leads start at 0%, or 20% when durable contact evidence already exists. New manual, imported, and Organization-created Leads receive their opportunity automatically.
- Forecast notes are append-only and carry author and timestamp fields.
- Templates belong to exactly one product and may optionally target one probability.
- Campaign preview revalidates recipients, groups them by product, and recommends an exact-probability template before a product-wide template.
- Confirmed campaigns send at most 100 separate personalized messages immediately through Resend's individual email endpoint; recipients are never exposed via CC/BCC.
- Unknown or unresolved template variables block activation and sending. Approved variables are `{{contact_first_name}}`, `{{contact_name}}`, `{{company_name}}`, `{{salesperson_name}}`, and `{{product_name}}`.
- The CRM activity is persisted before the external request, changes to sent only after Resend accepts it, and records direct API failures. `lastContactedAt` advances after acceptance, while webhook events preserve later delivered, bounced, complained, delayed, and failed states.
- `RESEND_TEST_MODE` defaults to safe delivery unless explicitly set to `false`; production must set it to `false` deliberately.
- Email delivery follows the [Convex Resend component](https://www.convex.dev/components/resend) and its [official implementation guide](https://github.com/get-convex/resend).

## UI contract

- Five stage cards filter a searchable opportunity table that loads server-filtered pages of 30 records and preserves selection across pages.
- Lead details and bulk selection expose all five classifiers. Lead details can open a prefilled Quote linked to the same opportunity, and the Quote form also provides an Opportunity selector.
- KPIs show active opportunities, raw value, weighted value, overdue follow-ups, and stale contacts.
- Filters cover probability, product, owner, last-contact age, and missing email.
- A central import sheet has Leads and Contacts tabs; source modules also provide an Add to Forecast entry point. The Leads tab can bulk-add every eligible candidate for one selected product in bounded batches, independent of its search filter.
- Administrators can confirm removal of selected opportunities or every active Lead-imported opportunity. Removal is bounded, audited, and preserves source CRM records and historical email activity.
- Selecting an opportunity opens a controlled side drawer with source/contact/organization data, product, value, probability, quote recommendation, next action, follow-up date, notes, and email history.
- Admins manage templates. Forecast editors can import, update, add notes, preview campaigns, and send campaigns. Read-only Forecast users cannot mutate data.

## Delivery checklist

- [x] Create this durable architecture and checklist; add it to the documentation DOX index.
- [x] Create the Forecast feature slice and DOX contract; make the route a thin adapter.
- [x] Add the canonical probability type, labels, validation, stage colors, and weighted-value rules.
- [x] Add deal source/contact fields, linked quote field, and forecast notes, templates, campaigns, and activities.
- [x] Add an idempotent probability backfill and validation report.
- [x] Add Forecast view/edit/send and admin template authorization boundaries.
- [x] Add workspace, drawer, candidate, import, update, note, template, preview, immediate-send, and delivery-event operations.
- [x] Add source-module and central Forecast import entry points, including an idempotent bulk-add control for all eligible Leads.
- [x] Paginate Campaigns opportunities in 30-record pages and add confirmed administrator bulk-removal controls.
- [x] Replace the old route-local Forecast UI with the stage strip, KPIs, filters, selectable list, responsive states, and populated drawer.
- [x] Add product-specific template management, personalization validation, preview, and confirmed immediate bulk sending.
- [x] Add `/resend-webhook` and durable email activity status handling.
- [x] Add audit events for imports, probability changes, template changes, and campaign initiation.
- [x] Reconcile every active Lead to one primary opportunity and automate monotonic contact, quote, approval, and payment transitions.
- [x] Configure `RESEND_WEBHOOK_SECRET` in the deployment and register the public `/resend-webhook` URL in Resend.
- [ ] Complete an administrator-reviewed staged email delivery test, then explicitly set production `RESEND_TEST_MODE=false`.

## Verification and acceptance

- [x] Only 0%, 10%, 20%, 40%, 50%, 80%, and 100% persist.
- [x] Existing deals map without converting active Closing deals directly to 100%.
- [x] Active Leads preserve their sources and resolve to one primary opportunity without deleting legacy duplicates.
- [ ] A selected row opens the correct populated drawer and edits reactively persist.
- [ ] Notes retain opportunity, author, and timestamp.
- [ ] Templates never cross product boundaries; exact-stage templates win over product-wide templates.
- [ ] Unsafe/unknown/unresolved personalization is rejected.
- [ ] Invalid recipients are excluded while valid recipients remain sendable.
- [ ] A campaign sends individual emails immediately with retry-safe component IDs and stored snapshots.
- [ ] Webhook statuses remain visible in the opportunity history.
- [ ] Permissions distinguish read-only, Forecast editor/sender, and administrator template manager access.
- [ ] Deals, Leads, Contacts, Quotes, invoices, and existing PDF email delivery remain operational.
- [ ] Run `npx tsc --noEmit`, ESLint, `npm run build`, `npx convex dev --once`, `npx convex function-spec`, and targeted Convex data inspection.

## Phase 2 (out of scope)

Recurring nurture sequences remain out of scope. Lifecycle classification automation is limited to the explicit contact, quote, approval, and payment events described above.

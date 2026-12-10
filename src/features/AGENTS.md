# Purpose

This subtree contains the CRM feature slices.

## Ownership

- Owns all feature-specific domain, application, ports, infrastructure, and UI code

## Local Contracts

- Each feature slice should prefer this structure:
  - `domain`
  - `application`
  - `ports`
  - `infrastructure`
  - `ui`
- Replace mock-backed repositories feature by feature instead of doing a big-bang migration.
- Keep feature UIs calling use cases or feature adapters rather than reimplementing business logic.

## Work Guidance

- Manual email composition across feature slices uses the shared rich-text editor; adapters retain optional serialized documents alongside compatible plain-text fields. Emails and Forecast templates preserve formatting through selection and delivery.

- Deals and Demos share transactionally queued demo confirmations, delivery feedback, and email-only retries; Calendar projects the same durable booking.

- Quotes owns the shared active and archived quote workspace, bulk document selection, restoration, and guarded deletion in both standalone and embedded Deals hosts.

- Current migrated slices:
  - `admin`
  - `products`
  - `stock`
  - `activity`
- These are the best reference patterns for future slices.

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- `src/features/assistant/AGENTS.md`
  - Scope: AI assistant UI (Ask AI drawer, maximized page, floating quick chat, voice input, tool-result cards) over `convex/ai`
- `src/features/admin/AGENTS.md`
  - Scope: admin feature
- `src/features/activity/AGENTS.md`
  - Scope: activity reporting feature
- `src/features/deals/AGENTS.md`
  - Scope: Deals pipeline, shared Lead prospect capture/editing, and embedded Quotes host navigation
- `src/features/demos/AGENTS.md`
  - Scope: demo scheduling feature
- `src/features/dev-work/AGENTS.md`
  - Scope: dev-work feature
- `src/features/tracker/AGENTS.md`
  - Scope: sales manager Easy Task Tracker (one task list: priority, status, due, next step, history log; admins can also edit any sales manager's tracker)
- `src/features/calendar/AGENTS.md`
  - Scope: calendar feature
- `src/features/contacts/AGENTS.md`
  - Scope: shared CRM contacts feature
- `src/features/emails/AGENTS.md`
  - Scope: Emails module (page shell, Send page, templates, signatures, sender settings, price list)
- `src/features/whatsapp/AGENTS.md`
  - Scope: WhatsApp module (bulk WhatsApp follow-ups through Zernio: Send, Templates, Reports, Settings)
- `src/features/forecast/AGENTS.md`
  - Scope: Forecast analytics dashboard, Campaigns workspace, imports, notes, and email engagement
- `src/features/leads/AGENTS.md`
  - Scope: leads feature
- `src/features/lead-intelligence/AGENTS.md`
  - Scope: shared Google Analytics and Ads intelligence reports, connection, and reauthorization UI
- `src/features/legal/AGENTS.md`
  - Scope: public privacy-policy and terms-of-service content
- `src/features/products/AGENTS.md`
  - Scope: products feature
- `src/features/reports/AGENTS.md`
  - Scope: live CRM reports feature
- `src/features/dropdown-options`
  - Scope: user-managed dropdown fields: `useDropdownOptions`/`useAddDropdownOption`, `DropdownOptionSelect` (managed list plus a record's legacy value), the Lead/Deal `RecordTagSelect`, the lead `ProductInterestSelect` (multi-select over `dropdownOptions.listProductInterestOptions`: managed list + Active Products, inline add), and the Settings > Dropdown fields panel (`DropdownSettingsPanel`) over Convex `dropdownOptions`
  - No dedicated AGENTS.md yet; rules live in `convex/dropdownOptions.lib.ts`
- `src/features/settings/AGENTS.md`
  - Scope: authenticated self-service settings UI
- `src/features/quotes/AGENTS.md`
  - Scope: shared Quotes workspace, standalone Quotes host, and document workflows
- `src/features/messages/AGENTS.md`
  - Scope: Team Messages, Slack-style channels, DMs, threads, mentions and record cards
- `src/features/organizations/AGENTS.md`
  - Scope: organization management feature
- `src/features/stock/AGENTS.md`
  - Scope: read-only stock reporting derived from products
- `src/features/tasks/AGENTS.md`
  - Scope: task workflow feature

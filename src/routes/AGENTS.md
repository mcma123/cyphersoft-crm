# Purpose

This subtree contains route adapters and app-level route composition.

## Ownership

- Owns route registration, route metadata, provider shell composition, and route-to-feature binding

## Local Contracts

- Keep routes thin.
- Route files should primarily:
  - define route metadata
  - connect a route path to a feature page/component
  - host root-level provider composition where needed
- Do not move business rules back here from feature slices.

## Work Guidance

- Settings > Company profile (admins; `CompanyProfilePanel` and `CompanyLogoPanel` in `settings.tsx`) edits the deployment's Company Profile through `convex/companyProfile.ts`: company and legal name, website, email, phone, address (one line per row), VAT and registration numbers, banking (account name, bank, branch, account number, payment terms), email identity (sender domain, system sender name, sign-off; blanks show their defaults), currency/time zone, and the document logo (PNG/JPEG up to 1 MB, preview, replace, remove). There is no separate quote payment settings panel.

- Important files:
  - `__root.tsx`
  - `admin.tsx`
  - `admin.users.$userId.tsx`
  - `contacts.tsx`
  - `organogram.tsx`
  - `organizations.tsx`
  - `tasks.tsx`
  - `demos.tsx`
  - `calendar.tsx`
  - `lead-intelligence.tsx`
  - `lead-intelligence_.google-analytics.tsx`
  - `products.tsx`
  - `stock.tsx`
  - `settings.tsx`
  - `privacy-policy.tsx`
  - `terms-of-service.tsx`
- `index.tsx` should remain a route-level dashboard composition layer that consumes live Convex dashboard queries instead of embedding hardcoded CRM metrics.
- `forecast.tsx` is a thin binding to the Forecast feature page; the Forecast/Campaigns subpage switch, filtering, imports, notes, and email engagement belong in `src/features/forecast`.
- `activity.tsx` remains a thin binding to the Activity feature and validates only the selected report, optional admin target user, and date-range search state; reporting rules and rendering stay in `src/features/activity` and Convex.
- `tracker.tsx` is a thin binding to `src/features/tracker/ui/tracker-page.tsx` and validates only the optional admin target `userId`; tracker rules stay in `src/features/tracker` and `convex/tracker*.ts`.
- `reports.tsx` should remain a thin binding to `src/features/reports/ui/reports-page.tsx`; report charts and KPIs should derive from persisted Convex records instead of route-local arrays.
- `__root.tsx` is the right place for future global provider integration such as Convex React provider wiring.
- `__root.tsx` also owns injecting public runtime env needed by browser hydration, currently `VITE_CONVEX_URL` for Convex.
- `emails.tsx` is a thin binding to `src/features/emails/ui/emails-page.tsx` with `validateSearch` from `src/features/emails/application/emails-navigation.ts` (`section`, `templateId`).
- `settings.tsx` owns route-level composition for self-service profile/password panels (with a note linking to Emails > Settings, where email sender, signature, and price list now live) admin-only workspace/user-management settings panels, and the Dropdown fields section (admins and sales managers, `DropdownSettingsPanel` from `src/features/dropdown-options`); integrations and billing are intentionally excluded. User management distinguishes reversible disablement from confirmed permanent deletion, and only disabled non-protected accounts expose the permanent-delete action.
- `admin.users.$userId.tsx` must remain a thin binding to the admin user-detail feature page.
- `index.tsx` owns dashboard-to-module navigation wiring; keep metric cards and CTA buttons deep-linking into the relevant live module pages rather than duplicating module workflows locally.
- `deals.tsx` delegates search validation to the Deals feature for Pipeline create/record links and embedded Quotes navigation (`section=quotes`, `quoteSection`, quote/opportunity/organization). The feature owns subpage composition and retains Pipeline view state; quote workflows stay owned by Quotes.
- `quotes.tsx` delegates lightweight workspace-section/quote and Lead-opportunity search validation to Quotes. Legacy Quotes/Items links remain valid, while invoices, delivery notes, and Sales also retain their section on refresh. Explicit `section=quotes` without a quote clears the preview for approved notifications; both hosts reuse the same shell-free workspace.
- `organizations.tsx` and `organogram.tsx` should remain thin bindings to `src/features/organizations/ui/*-page.tsx`.
- `contacts.tsx` remains a thin binding to `src/features/contacts/ui/contacts-page.tsx`.
- Contacts accepts an optional `q` search parameter; Leads and Deals accept optional record-id deep links used by the app-shell global search.
- The retired `/qualified-leads` module must remain absent from route registration, sidebar navigation, and dashboard KPI cards. Qualification remains part of the canonical `/leads` workflow and reporting.
- The retired `/organization-contacts` module must remain absent from route registration and sidebar navigation. Its underlying records may still support internal workflows such as Demos.
- The retired `/ai-clinic` and `/orders` modules must remain absent from route registration and sidebar navigation. Archived AI Clinic rows may remain in backend storage but must not be exposed through public module functions.
- `leads.tsx` presents the canonical lead field set; Excel/CSV normalization and persistence must remain delegated to the leads feature hook and Convex mutations.
- `leads.tsx` passes role permissions and persistence callbacks into the lead-detail drawer; the editable lead-information form and its validation remain owned by the Leads feature slice.
- The New Lead dialog omits Organization (`industry`), Data Source, Reason for Loss, and Annual Revenue; imports and existing lead records retain their canonical storage fields.
- New Lead's Lead Owner dropdown uses the shared assignable-user query and submits the selected user ID; leaving it blank retains the authenticated-user default.
- `leads.tsx` owns only lead search/filter, page-size selection, and page-selection UI coordination; paginated querying, matching, exact-value options, column definitions, persisted visibility, and pagination resets stay in the Leads feature slice and Convex boundary.
- `leads.tsx` composes the Leads saved-view bar and binds the active feature-owned workspace configuration to the existing list controls. Saved-view creation, manual Save / Save as new view (Leads), close/reopen, deletion, and per-user persistence remain in the Leads feature slice and Convex boundary.
- Lead selection mode may coordinate table and Kanban highlighting locally. Bulk opportunity classification must confirm the selected count and target stage before delegating batched updates to the Leads feature and Convex boundary; bulk reassignment and deletion retain their existing authorization rules.
- Lead selection mode may open the shared 2-3 record merge comparison, while duplicate checks, field sourcing, relationship movement, and authorization remain in the Leads feature and Convex boundary.
- `tasks.tsx`, `demos.tsx`, and `calendar.tsx` should remain thin bindings to their feature `ui/*-page.tsx` modules.
- Lead Intelligence routes remain thin bindings; Google and Meta source selection, report orchestration, and rendering belong to `src/features/lead-intelligence`.
- `privacy-policy.tsx` and `terms-of-service.tsx` must remain public, thin bindings to the legal feature pages so OAuth-provider review links work without authentication.
- `book.$token.tsx` is public (no `AppShell`): a thin binding to `src/features/booking/ui/booking-page.tsx`, where `{{booking_link}}` recipients pick a time. It must stay unauthenticated and `noindex`.
- `landing.tsx` is the public OAuth-review homepage. It must visibly identify the product as "Cyphersoft CRM", describe the Google-connected features without requiring sign-in, and link the same privacy policy submitted in Google Auth Platform.
- `index.tsx` shows "Today's New Leads" and "New Leads (90 days)" from `dashboard.getOverview` `newLeadsToday`/`newLeads90d` (company-wide, active Leads by `createdAt` in the workspace time zone), linking to `/leads?added=today|90d`; `leads.tsx` validates `added` with `isAddedPeriod`.

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- This subtree is currently shallow enough that no deeper DOX split is required.

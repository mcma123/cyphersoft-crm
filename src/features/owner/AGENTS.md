# Purpose

The Owner Portal (`/owner`): one phone-first screen for the business owner (the Admin of each company). It shows whether the business is growing, where the money is, and what needs attention.

## Ownership

- `ui/owner-page.tsx`: the page and its sections (AI summary, KPI cards, trend charts, funnel, money owed, products, activity, team).
- `ui/owner-cards.tsx`: shared pieces (Section, KpiCard, ChangeBadge, TargetsCard + dialog, AttentionList, BarList).
- `ui/owner-format.ts`: rand formatting, period labels, % change.
- Backend:
  - `convex/ownerPortal.ts`: queries, targets, the nightly snapshot and the digest input.
  - `convex/ownerPortalActions.ts`: the AI summary.
  - `convex/ownerPortal.lib.ts`: pure figures.

## Local Contracts

- **Access:** admins only.
  - Every public function calls `requireAdminViewer`.
  - The module key `owner` is granted only to the Admin profile in `static-permission-service.ts`, `auth-store.ts` and `permission-policy.ts`.
- **All figures come from `buildOwnerOverview`** in `convex/ownerPortal.lib.ts`. Keep the UI free of business rules.
  - **Revenue** is non-Draft, non-Cancelled invoices, counted on their invoice date. This differs from Reports, which includes Drafts.
  - **Cash** is payment rows. A Paid invoice without enough payment rows counts its remainder on its paid date.
  - **Overdue** means more than `PAYMENT_TERMS_DAYS` (30) after the invoice date, because invoices have no due date.
- **Periods** compare with the same stretch of days one step earlier (`resolveOwnerPeriods`).
- **Trends** always cover the last 12 months.
  - Point-in-time values (open pipeline, money owed) are rebuilt from record dates.
  - Saved `owner_metric_snapshots` rows override that rebuild for past days only. Today is always live.
  - The snapshot cron runs at 21:30 UTC.
- **AI summary:**
  - `summaryFacts` gives the model totals, product names and counts only: no customer, contact or staff names.
  - It is cached in `owner_ai_summaries` per `preset:day`.
- **Weekly digest:**
  - `notificationEmailActions.sendOwnerDigest`, Mondays at 05:45 UTC, sent to active admins.
  - It has its own preference, `ownerDigest`, an admin-only toggle (`ADMIN_ONLY_PREFERENCES`).
  - The email log kind is `owner_digest`.
- **Errors** are shown with `readableErrorMessage`.

## Verification

- `npm run test:owner-portal`
- `npx tsc --noEmit` (root) and `cd convex && npx tsc --noEmit -p .`

# Purpose

This slice owns the customizable CRM reports experience derived from persisted leads, deals, invoices, and invoice-item snapshots.

## Ownership

- Owns the Reports page, its Convex query binding, and reporting presentation for `/reports`

## Local Contracts

- Reports must derive from persisted Convex records, not route-local arrays or `src/lib/mock-data`.
- Metrics should stay explicit about their source tables so revenue and funnel counts remain defensible.
- Reports widget layouts and non-custom date presets are persisted per account; custom date ranges remain session-only.
- Date filtering uses lead creation dates, deal close dates, and invoice dates. Invalid or missing natural dates are excluded.
- Product sales include paid invoices only and aggregate pre-tax invoice-item line totals by durable product id. VAT, fees, and discounts are not allocated to products.
- Demo conversion KPIs (`buildDemoConversions` in `convex/reports.lib.ts`) use `crm_demos` with status Completed. Lead-to-demo is the share of the period's scoped leads (created in range) with a completed demo linked through `sourceLeadId` or a Deal's `sourceLeadId`, counted once per lead. Demo-to-win is the share of demos completed in range (scoped by the demo salesperson) whose `sourceDealId` deal, a Closed Won deal from the same source Lead, or the Lead's primary opportunity is Closed Won.
- Meta ads ROI (`ui/meta-ad-report.tsx`, `ui/use-meta-ad-report.ts`) is shown to admins only, below the widgets, for the page period (the salesperson picker does not apply). `reports.getMetaAdConversions` (admin-only query) groups Meta lead-form submissions made in the period by exact ad (`meta_lead_form_submissions.adId`) with `convex/metaAdReport.lib.ts`: leads = submissions that created a Lead (repeats by existing leads are shown separately), demos = leads with a Completed demo (same linkage as Lead-to-demo), won = a Closed Won deal from the lead or its primary opportunity, revenue = those deals' value, plus a per-salesperson split by Lead Owner. Spend comes from `metaIntelligenceActions.getAdSpend` (admin-only, cached) for the returned `spendRange` and is joined client-side by `mergeMetaAdSpend` (cost per lead/demo/win, ROI = revenue ÷ spend). Without Meta spend the lead figures still show.
- Route files should only bind `/reports` to this slice.

## Work Guidance

- Important files:
  - `ui/use-reports-overview.ts`
  - `ui/reports-page.tsx`
  - `domain/reports-dashboard.ts`
  - `convex/reports.ts`

## Verification

- `npx tsc --noEmit`
- `npx convex dev --once`
- `npx convex function-spec`
- `npm run test:reports-dashboard`

## Child DOX Index

- No deeper child DOX docs yet.
- Salesperson filter: Admins and Sales Managers get a Salesperson picker (`src/components/salesperson-picker.tsx`) beside the reporting period; `reports.getOverview` takes `salespersonUserId` and returns `salespeople`. The server ignores it for salespeople. The previous figures stay on screen while new ones load.

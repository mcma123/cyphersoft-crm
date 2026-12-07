# Lead Hunter

Prospecting tools, one sub-page each (routes `src/routes/lead-hunter_.*.tsx`, tabs in `ui/lead-hunter-nav.tsx`).

- **B2B Lead Finder** (`ui/b2b-lead-finder-page.tsx`): finds decision makers through the Apify actor
  `getprospect/b2b-leads-finder`. Backend: `convex/leadHunter.ts` (queries, "Add to Leads"),
  `convex/leadHunterActions.ts` (Apify calls; async run + scheduled `pollB2bRun`), pure helpers in
  `convex/leadHunter.lib.ts` (tested by `npm run test:lead-hunter`).
- **Google Scraper**: planned; shown as "Soon" in the nav.

Rules:
- The Apify token is `APIFY_API_TOKEN` in the Convex env only; never send it to the browser or commit it.
- Every active user can search (module key `lead-hunter`). Spend is capped per run with `maxTotalChargeUsd`.
- Results are prospects (`lead_hunter_prospects`); they become `crm_leads` only via "Add to Leads", which
  skips emails that already exist as leads.

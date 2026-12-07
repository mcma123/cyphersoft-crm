# Lead Hunter

Prospecting tools, one sub-page each (routes `src/routes/lead-hunter_.*.tsx`, tabs in `ui/lead-hunter-nav.tsx`).

- **B2B Lead Finder** (`ui/b2b-lead-finder-page.tsx`): finds decision makers through the Apify actor
  `getprospect/b2b-leads-finder`. Backend: `convex/leadHunter.ts` (queries, "Add to Leads"),
  `convex/leadHunterActions.ts` (Apify calls; async run + scheduled `pollB2bRun`), pure helpers in
  `convex/leadHunter.lib.ts` (tested by `npm run test:lead-hunter`).
- **Google Maps Scraper** (`ui/google-maps-scraper-page.tsx`): finds businesses through the Apify actor
  `compass/crawler-google-places`. Backend: `convex/leadHunterMaps.ts` (queries, "Add to Leads"),
  `convex/leadHunterMapsActions.ts` (async run + scheduled `pollMapsRun`), pure helpers in
  `convex/leadHunterMaps.lib.ts`; categories in `convex/leadHunterMapsCategories.lib.ts` (from the actor schema).
  No free count exists, so the page shows a cost estimate; Apify's minimum spend cap is $0.50. Reviews,
  images, competitor analysis and paid leads enrichment are switched off explicitly.
- Shared: Apify fetch helpers in `convex/leadHunterApify.ts`, access checks in `convex/leadHunterAccess.ts`,
  inputs and badges in `ui/lead-hunter-shared.tsx`.

Rules:
- The Apify token is `APIFY_API_TOKEN` in the Convex env only; never send it to the browser or commit it.
- Every active user can search (module key `lead-hunter`). Spend is capped per run with `maxTotalChargeUsd`.
- Results are prospects (`lead_hunter_prospects`) or places (`lead_hunter_places`); they become `crm_leads`
  only via "Add to Leads", which links instead of duplicating when the email (or, for places, the phone) is
  already on a lead.

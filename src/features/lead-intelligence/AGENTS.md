# Purpose

This slice owns the shared, read-only Google Analytics, Google Ads, and Meta Ads intelligence workspace.

## Local Contracts

- Every active CRM profile may view reports; only administrators may connect, configure, refresh, or disconnect shared provider accounts.
- Keep route files thin and keep report types and UI orchestration in this slice.
- Provider tokens and external API calls remain server-only in Convex.
- Administrators can reauthorize an existing workspace connection without deleting its saved source configuration; Google OAuth must display the account chooser during both connect and reconnect.
- Google source configuration must distinguish an empty GA4 discovery response from a broken selector, identify the connected account, and offer reload/reconnect guidance. An OAuth test-user grant does not provide Analytics property access.
- Administrators see a "Google Ads lead forms → bucket" panel on the Google page when it is ready: last sync time, last error, and **Sync now** (`googleIntelligenceActions.syncLeadFormsNow`). The automatic 10-minute sync and its rules are documented in `convex/AGENTS.md`.
- The Meta page has the same admin panel, "Meta lead forms → bucket" (`metaIntelligenceActions.syncMetaLeadFormsNow`). When the connection lacks `leads_retrieval` (`leadFormsAllowed` false) it asks the admin to Reconnect Meta and explains the Leads Access requirement instead of offering Sync now.
- A Google Ads customer is sufficient to make Google Lead Intelligence ready. GA4 is optional; only the Analytics report may require it, while Ads reports must remain available in Ads-only mode.
- Google Ads production-access failures must direct administrators to the OAuth Cloud project's API Overview, show other users a contact-admin message, preserve the Google request ID, and never expose a raw Convex stack trace.
- Search Terms means paid Google Ads search terms. Do not imply Search Console coverage.
- Reports are observational and must not write attribution or enrichment back to CRM leads. Only the lead form syncs create Leads.
- Meta Ads uses a separate workspace OAuth connection and one selected ad account. Views mean impressions, Viewers mean unique reach, and post engagement includes paid-ad activity only; never imply that individual viewer identities are available.
- Meta OAuthException code 200 with `API access blocked` is an app/Business Portfolio restriction: persist `access_blocked`, stop dashboard retries, and direct administrators to Meta App Dashboard and Business Support Home/Account Quality before reconnecting.

## Verification

- `npm run test:google-intelligence`
- `npm run test:meta-intelligence`
- `npm run test:meta-lead-forms`
- `npx tsc --noEmit`

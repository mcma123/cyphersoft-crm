# Lead Intelligence Google integration

Lead Intelligence is a shared, read-only workspace for a selected Google Ads customer with optional GA4 reporting. All active CRM profiles can view its reports. Only administrators can connect the workspace Google account, select sources, edit brand terms, force a refresh, or disconnect it.

## Runtime boundary

- Browser UI: `src/features/lead-intelligence`
- Durable settings, encrypted tokens, and cache: `convex/googleIntelligence.ts`
- OAuth and Google API calls: `convex/googleIntelligenceActions.ts`
- OAuth callback transport: `/calendar-oauth/google/callback`, shared with the already-registered Google web client and dispatched by an isolated state prefix
- Calendar OAuth remains a separate per-user connection and is not changed or reused.

The integration requests `openid`, `email`, Analytics read-only, and Google Ads scopes. It never modifies GA4 or Google Ads data and does not write attribution back to CRM leads.

The consent flow always displays Google's account chooser. Select the Google identity that has access to the required GA4 properties and Google Ads accounts; adding an identity as an OAuth test user only permits consent and does not grant Analytics or Ads account access.

Source discovery reports the number of Analytics accounts returned by Google. When Google returns no GA4 properties, the configuration dialog identifies the connected account, explains that Analytics access is missing, and offers reload and reconnect actions instead of presenting an apparently broken empty selector. Grant the connected identity at least Viewer access to the required GA4 property before reloading.

A Google Ads customer is sufficient to complete configuration. In Ads-only mode, Insights, Brand Report, Search Terms, and When & Where Ads Showed remain available; the Analytics tab stays disabled until an administrator adds a GA4 property.

## Configuration

The integration accepts dedicated variables and falls back to the existing Calendar Google client where appropriate:

- `LEAD_INTELLIGENCE_APP_URL` (fallback: `CALENDAR_APP_URL`)
- `LEAD_INTELLIGENCE_OAUTH_CALLBACK_ORIGIN` (fallback: `CALENDAR_OAUTH_CALLBACK_ORIGIN`, then `CONVEX_SITE_URL`)
- `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` (fallback: Calendar Google client values)
- `GOOGLE_OAUTH_ENCRYPTION_KEY` (fallback: `CALENDAR_OAUTH_ENCRYPTION_KEY`)

The existing Google Calendar callback URI must remain registered in Google Cloud. Lead Intelligence reuses that exact URI to avoid a second redirect registration, while state routing keeps its OAuth state and stored connection separate from Calendar. Enable the Google Analytics Admin API, Google Analytics Data API, and Google Ads API for the OAuth project.

Google Ads production accounts require the OAuth client's Cloud project to have Explorer, Basic, or Standard API access. Test access works only with Google Ads test accounts. This read-only integration should begin with Explorer access from the project's Google Ads API Overview page. Developer tokens are sunset and must not be sent with requests.

## Google production verification

Use `Support Your Schools CRM` as the Google Auth Platform app name and `https://syscrm.mmfshub.co.za/landing` as the public homepage. The homepage, privacy policy, and terms pages must remain public and use the same product identity.

The Google Cloud project owner or editor must verify the `mmfshub.co.za` Domain property in Google Search Console using a DNS TXT record, then keep `mmfshub.co.za` in the OAuth consent screen's authorized domains. Verification performed by a Google account that is not an owner or editor of the OAuth project will not satisfy Google's production review.

## Reports and caching

The UI exposes Analytics, Insights, Brand Report, Search Terms, and When & Where Ads Showed. Report responses are cached for 15 minutes for the workspace. When Google is temporarily unavailable, a cached response may be served for up to 24 hours and is visibly marked stale. Google privacy thresholds and low-volume omissions still apply.

Brand classification is deterministic: configured terms are normalized and matched as case-insensitive whole words or phrases. Insights compare the selected range with the immediately preceding equal-length range.

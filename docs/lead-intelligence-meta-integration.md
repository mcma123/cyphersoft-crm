# Lead Intelligence Meta Ads integration

Meta Ads Intelligence is a shared, read-only dashboard for one selected company ad account. Every active CRM profile may view reports. Only administrators may connect Meta, select the account, force a refresh, reconnect, or disconnect.

## Runtime boundary

- Browser UI: `src/features/lead-intelligence`
- Durable connection, OAuth state, and cache: `convex/metaIntelligence.ts`
- OAuth and Graph API reporting: `convex/metaIntelligenceActions.ts`
- OAuth callback: `/meta-oauth/callback` on the public Convex HTTP-action origin

Meta credentials and storage are isolated from Google Intelligence and Calendar. The integration requests only `ads_read`, uses App Secret Proof for Graph API calls, encrypts the long-lived user token at rest, and never modifies Meta assets or CRM records.

## Meta app setup

Create a Business-type app in Meta for Developers under the Business Portfolio that owns the ad account and add the Marketing API and business login capability. Configure:

- App domain: `syscrm.mmfshub.co.za`
- Homepage: `https://syscrm.mmfshub.co.za/landing`
- Privacy policy: `https://syscrm.mmfshub.co.za/privacy-policy`
- Terms: `https://syscrm.mmfshub.co.za/terms-of-service`
- Valid OAuth redirect URI: `<META_ADS_OAUTH_CALLBACK_ORIGIN>/meta-oauth/callback`

The Meta user who connects the CRM must be able to read the target ad account in Business Suite. The CRM discovers accessible accounts after OAuth, so no ad account ID is stored in deployment configuration.

## Convex deployment variables

- `META_ADS_APP_ID`
- `META_ADS_APP_SECRET`
- `META_ADS_TOKEN_ENCRYPTION_KEY`: base64-encoded 32-byte key
- `META_ADS_APP_URL`: public CRM origin, normally `https://syscrm.mmfshub.co.za`
- `META_ADS_OAUTH_CALLBACK_ORIGIN`: public HTTPS Convex HTTP-action origin
- `META_GRAPH_API_VERSION`: optional pinned version; defaults to `v26.0`

All variables are server-only. Never expose them through `VITE_*` variables or commit production values.

## Reports and caching

Views map to impressions and Viewers map to unique reach. Paid post engagement uses Meta's `post_engagement` action. The dashboard shows daily trends, the ten most recently created ads, age/gender audience data, platform/placement data, and country/region data. Meta does not expose individual viewer identities, and privacy or delivery thresholds may omit breakdown rows.

Responses are cached for 15 minutes. A cached response may be shown for up to 24 hours during temporary provider failures and is visibly marked stale. Expired or revoked tokens move the connection to a reauthorization-required state.

## API access blocked

Meta may return OAuthException code `200` with `API access blocked` even while the stored token has a future expiry date. When the identity and token-debug endpoints are blocked too, this is an app or Business Portfolio restriction rather than a report-query or Graph-version problem.

The CRM marks the connection as blocked and stops automatic report retries. An administrator must review the Meta App Dashboard alerts, confirm the app is Live with the required `ads_read` access and business verification, and check Business Support Home or Account Quality. Use Meta's trace ID from the CRM error when opening a support case. After Meta clears the restriction, use **Reconnect Meta** and select the ad account again.

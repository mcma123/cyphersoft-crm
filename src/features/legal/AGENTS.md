# Purpose

This subtree owns public legal and trust content for the CRM.

## Ownership

- Public privacy-policy and terms-of-service page content
- Shared presentation for public legal pages

## Local Contracts

- Keep these pages accessible without authentication.
- Keep provider-data disclosures aligned with the integrations actually used by the app.
- Google disclosures must cover both per-user Calendar access and the administrator-managed shared Analytics/Ads reporting connection.
- Meta disclosures must cover the administrator-managed, read-only Ads reporting connection, shared workspace access, aggregate audience data, encrypted credentials, and disconnect behavior.
- Route adapters in \`src/routes\` must remain thin.
- Review material policy changes with qualified legal counsel before publication.

## Verification

- \`npx tsc --noEmit\`
- \`npm run build\`

## Child DOX Index

- This subtree is shallow enough that no deeper DOX split is required.

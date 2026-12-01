# Email storage deployment

The Emails module uploads drawn signatures, general attachments, and the shared price list to Convex storage. An HTTPS CRM page cannot POST to an HTTP storage URL, even when the Convex WebSocket connection already uses WSS. Signature previews and price-list downloads also need secure URLs.

## Hosting configuration

Set `CONVEX_CLOUD_ORIGIN` in the **self-hosted Convex backend container environment** to its externally reachable HTTPS API origin. For the current deployment:

```env
CONVEX_CLOUD_ORIGIN=https://support-your-organization-crm-database-and-bac-c511d2-187-124-215-81.sslip.io
```

Restart/redeploy the backend service after changing this setting. The public HTTPS reverse proxy must route API and `/api/storage/*` requests to the backend API service (normally container port 3210). Keep existing persistent volumes. This is a backend service setting, not a `npx convex env set` application variable. The backend's [official Docker configuration](https://github.com/get-convex/convex-backend/blob/main/self-hosted/docker/docker-compose.yml) exposes this setting.

Set the CRM's `VITE_CONVEX_URL` to the same HTTPS API origin in both build and runtime environments, then rebuild/redeploy the CRM. The HTTP-action origin (`CONVEX_SITE_ORIGIN` / `VITE_CONVEX_SITE_URL`) is separate and must not replace the API origin for storage uploads.

## Application behavior

`src/lib/convex-storage-url.ts` compares storage URLs with the active Convex client's URL. It upgrades HTTP to HTTPS only for a matching host and port when the client uses HTTPS. Only the scheme is replaced so upload tokens, escaped paths, and query strings remain intact. Existing HTTPS URLs, unrelated hosts, local HTTP deployments, and null previews are preserved.

`useEmailSignature` applies this to uploads and saved previews. `useEmailAttachments` applies it to general/price-list uploads and price-list download URLs. Server-side signature embedding still reads the stored PNG directly and uses an inline CID attachment; ownership, validation, enable/disable, and removal rules remain authoritative in Convex.

## Verification

- Run `npm run test:email-storage`, `npm run test:email-signature`, `npm run test:bulk-email`, `npx tsc --noEmit`, and `npm run build`.
- In the deployed HTTPS CRM, draw and save a signature. Confirm the upload POST uses HTTPS, then reload and verify the saved preview. Replace the signature and verify the enabled switch persists when toggled.
- Send an explicitly authorized test email and confirm the enabled signature appears. Disable it and confirm subsequent emails omit it.
- Upload a general attachment. As an administrator or sales manager, upload/replace the price list and verify its download URL uses HTTPS.
- Check for mixed-content errors. Back-Forward Cache WebSocket disconnects followed by successful reconnections are separate from storage upload failures.

Repository changes do not update Dokploy settings or deploy services. Live email delivery verification requires an authorized test recipient.

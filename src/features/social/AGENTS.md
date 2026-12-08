# Social Media CMS (Zernio API v2)

Compose, schedule and publish posts to Facebook, Instagram, LinkedIn, TikTok, YouTube, X, Threads and Bluesky.

## Access
- Module key `social`: admins and sales managers only.
- Server check: `canUseSocial` in `convex/social.ts`.
- Connecting or disconnecting accounts and turning on the webhook are **admin only**, because Zernio bills per connected account.

## Backend
- **`convex/zernioV2.ts`:** `zernioV2()`.
  - Base URL `https://api.zernio.com/v2`.
  - Uses the same `ZERNIO_API_KEY` as WhatsApp.
  - POST and PATCH calls get an `Idempotency-Key`.
- **`convex/social.lib.ts`** (pure, tested by `npm run test:social`):
  - Platform rules and `validateSocialDraft`.
  - `buildZernioPost`, which puts each destination's settings in `platformOptions`.
  - `mapZernioPost`, `mapZernioAccount`, and the error and validation helpers.
- **`convex/social.ts`:** queries, `savePost` and the internal mutations.
  - Drafts stay in the CRM. Posts set to publish now or scheduled are sent to Zernio by `socialActions.submitPost`.
  - `submitPost` runs `/posts/validations` first, then `POST /posts` with key `crm-social-<postId>-v<submitVersion>`.
  - When a scheduled post is edited, `submitVersion` goes up. The old Zernio post is deleted and the new one created.
- **`convex/socialActions.ts`:** all calls to Zernio.
  - The profile is reused from WhatsApp, or the default profile, or a new one.
  - Accounts are synced, and connections go through `POST /connections`, then the selection step and `/complete`.
  - Media goes straight from the browser to Zernio. If CORS blocks that, it goes to Convex storage and is relayed, up to 100 MB.
  - Post actions: cancel (`DELETE`), retry (`/retries`), refresh, metrics, and webhook registration.
- **Status updates:**
  - Instantly: `POST /zernio-social-webhook` in `http.ts`, using a Standard Webhooks signature and the secret stored in `social_settings`.
  - Backup: a cron every 15 minutes (`social.dispatchRefresh`).

## Frontend
- Route `src/routes/social.tsx` (`?tab=compose|posts|accounts&edit=<postId>`).
- Components in `src/features/social/ui/*`.
- Connecting accounts keeps the pending connection id in `sessionStorage` while the user is on the platform's sign-in page.

## Phase 2 (planned)
Zernio automations, meaning auto-replies, comment-to-DM and workflows. Every user can build them, and an admin or manager activates them. See the plan in the session notes.

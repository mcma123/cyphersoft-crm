# Purpose

This subtree contains shared non-feature-specific application helpers and local data/service adapters.

## Ownership

- Owns shared app helpers that are not feature-specific and do not belong in `src/core`
- Owns local session/auth utilities, mock seed data, app-local configuration helpers, and low-level utility functions under `src/lib`

## Local Contracts

- Keep `src/lib` focused on app-local helpers, not domain business logic.
- Feature-specific business rules should live in feature slices, not here.
- `mock-data.ts` is still a seed/demo data source and should be treated as infrastructure input, not the permanent public API of the app.
- Server-only environment helpers must stay server-safe and avoid leaking secrets into browser bundles.
- Authentication/session helpers here should remain thin and should not accumulate unrelated feature rules.
- While `auth-store.ts` remains as a legacy permission definition, keep its profile matrix aligned with the canonical static permission service in `src/features/admin/infrastructure`.
- Retired module keys such as `ai-clinic` and `orders` must remain absent from both permission definitions and seed data.
- Lead delete permissions mirror Lead edit permissions in the legacy matrix; backend row-level enforcement limits ordinary sales users to leads they own.
- Deal delete permissions mirror Deal edit permissions for sales-only, sales-plus-development, sales-manager, and administrator profiles; product/stock managers remain read-only.
- Task delete permissions mirror Task edit permissions in the legacy matrix; backend row-level enforcement limits ordinary sales users to their own tasks.
- Organization assignment permission mirrors Organization edit permission for sales-only, sales-plus-development, sales-manager, and administrator profiles.

## Work Guidance

- `archive-error-toast.ts` shows archive/restore failures. Ownership refusals ("belongs to someone else") get a specific title, the server-provided list of blocked records and owners, and a 15-second toast with a close button; it reads `ConvexError.data` rather than transport-wrapped messages.
- Quote delete permissions mirror Quote edit permissions; backend enforcement limits ordinary sales users to their own quotes and protects invoice-linked quotes.

- Important files:
  - `config.server.ts`
  - `auth-store.ts`
  - `auth-error-message.ts`
  - `use-session.ts`
  - `mock-data.ts`
  - `utils.ts`
- `config.server.ts` is for server-only reads and should keep secrets out of client code.
- `convex-storage-url.ts` upgrades HTTP storage URLs only when their host and port match an HTTPS Convex client. It preserves signed URL bytes and leaves local HTTP, unrelated hosts, and missing previews unchanged. Verify with `npm run test:email-storage`.
- `convex-client.ts` owns public Convex client URL resolution and may read `VITE_CONVEX_URL`, `CONVEX_CLOUD_ORIGIN`, or `NEXT_PUBLIC_DEPLOYMENT_URL` from Vite env, SSR runtime env, or the root-shell public runtime env injected into the browser.
- `auth-error-message.ts` owns normalization of raw auth/provider failures into plain-English sign-in feedback. Provider-internal invalid-account and invalid-secret codes must produce the same generic credential error, while rate limiting remains understandable without exposing internal identifiers.
- `mock-data.ts` is still widely referenced by legacy/demo flows, so shape changes here can have broad impact.
- Demo Deal rows in `mock-data.ts` use the canonical Contacted/20%, Quote Sent/50%, Approved/80%, and Closed Won/100% classifications.
- Lead and qualified-lead demo rows no longer belong in `mock-data.ts`; both workspaces read persisted Convex records and support a genuinely empty database state.
- As Convex adoption increases, prefer replacing `mock-data.ts` consumers with repository adapters instead of expanding direct usage.

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- No deeper child DOX docs yet.

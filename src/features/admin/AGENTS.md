# Purpose

This slice owns admin backend-facing domain models and future admin use cases.

## Ownership

- Owns admin entities, permission/profile semantics, session contracts, audit event contracts (including quote, invoice, delivery-note, inventory-deduction, Forecast opportunity deletion, and Forecast campaign email events), admin settings domain models, admin quote payment settings, and admin dashboard feature UI

## Local Contracts

- Keep admin domain models independent from `src/lib/auth-store.ts`.
- Use durable backend-oriented keys for profiles and event types rather than UI-only labels.
- Permission enforcement semantics belong to this slice, even if current UI checks still use legacy helpers elsewhere.
- Future admin UI and backend adapters should be built around this slice instead of extending local-storage-first auth shapes.

## Work Guidance

- Quote editors have delete permission, with server ownership checks limiting ordinary sales users to their own quotes and invoice-linked quotes protected. Quote archive, restore, and deletion are durable audit event types.

- Important files:
  - `domain/admin-user.ts`
  - `domain/admin-profile.ts`
  - `domain/permission-policy.ts`
  - `domain/admin-session.ts`
  - `domain/admin-audit-event.ts`
  - `domain/admin-settings.ts`
  - `ui/admin-dashboard-page.tsx`
  - `ui/admin-user-detail-page.tsx`
- `application`, `ports`, `infrastructure`, and `ui` directories exist as the future execution boundary for later phases.
- Admin user details must remain admin-only, never expose stored password material, and invalidate a target user's existing sessions after an administrator sets a new password.
- Every active profile has self-service Activity access, but cross-user Activity visibility remains administrator-only.
- Sales managers have read/write access (`view`, `create`, `edit`, and `export`) to Products, Stock, and Reports, plus delete access to Products; other delete access remains separately restricted.
- All Leads editors have delete permission for the guarded, audited bulk-removal workflow. Ordinary sales profiles remain owner-scoped, while sales managers and administrators may delete any lead; other delete permissions remain separately restricted.
- Every profile with Deal edit access also has Deal delete access; product/stock managers retain read-only Deal access.
- Profiles with Task edit access also receive Task delete capability, but ordinary sales users remain owner-scoped while sales managers and administrators may delete any task.
- Quote review submission, approval, return, and approval invalidation are durable audit event types.
- Organizations editors have Organization assignment permission, and `organization.reassigned` is a durable audit event type.
- Personal email sender changes use the durable `settings.email_sender_updated` audit event.
- `contact.merged` and `lead.merged` are durable audit events. The legacy `account.*` events and Account aggregate were removed with the Accounts table.
- Every active profile has read-only Lead Intelligence access; its workspace Google connection and source configuration remain administrator-only.

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- No deeper child DOX docs yet.

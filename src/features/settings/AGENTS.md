# Purpose

This slice is reserved for authenticated self-service settings UI shared by every profile. It currently has no source files: the email sender settings and Price list panels moved to `src/features/emails/ui` (Emails > Settings).

## Ownership

- Owns no email UI any more. `EmailSettingsPanel` (personal sender + "Name in emails") and `PriceListPanel` live in `src/features/emails/ui` and render in Emails > Settings (`/emails?section=settings`).
- `src/routes/settings.tsx` no longer has Email or Price list tabs; its My profile tab shows a note linking to Emails > Settings.

## Local Contracts

- Do not reintroduce email sender, signature, or price-list UI here; extend `src/features/emails` instead (its AGENTS.md carries the sender rules).

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- No deeper child DOX docs yet.

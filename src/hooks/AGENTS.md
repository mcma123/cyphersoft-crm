# Purpose

This subtree contains shared React hooks that are reused across the app.

## Ownership

- Owns generic or app-wide hooks under `src/hooks`

## Local Contracts

- Keep hooks in this subtree generic or broadly reusable.
- Do not place feature-specific hooks here if they belong inside a feature slice.
- Hooks here should avoid becoming hidden storage for business logic that should live in application or domain layers.

## Work Guidance

- `use-bulk-email-templates.ts` forwards optional `bodyDocument` with each template so choosing a template preserves formatting.

- Current shared hooks:
  - `use-mobile.tsx`
  - `use-debounced-value.ts`
  - `use-saved-views-workspace.ts` (generic saved-views workspace for `savedViews.ts`: temporary All workspace, named views that save manually (drafts, `activeIsDirty`/`dirtyViewIds`, `saveActiveView`, `saveActiveViewAsNew`, `discardActiveChanges`), close/reopen, rename, delete; parameterized by each module's `createDefault`/`normalize`)
  - `use-assignable-owners.ts` (owner/assignee dropdown options from `users.listAssignableOwners`; legacy non-user owners appear as an unchanged `legacy:<name>` option; `ownerSelectionPayload` maps a choice to `{ownerUserId}` or the kept legacy `{ownerName}`)
  - `use-stored-list-sort.ts` (`useStoredListSort`: localStorage-remembered list sort for modules without saved views, validated with `normalizeListSort` and falling back to the module default)
  - `use-email-attachments.ts` (shared Convex file-storage uploads and price-list read/replace/remove for email attachments)
  - `use-discard-guard.ts` (`useDiscardGuard(dirty, message)`: TanStack Router blocker that asks before leaving the page, or closing the tab, while a pop-up has unsaved typing; same-path search changes are not blocked)
  - `use-last-shown-record.ts` (`useLastShownRecord(openId, found)`: keeps an open pop-up's record on screen when a save or refresh drops it from the list, so the pop-up does not close itself; used by Contacts and Demos)
  - `use-bulk-email-templates.ts` (`useBulkEmailTemplates(enabled)`: template options for every email composer from `emailTemplates.listTemplateOptions`; `undefined` while loading, when disabled, or when the server says the viewer can't use templates, which hides the picker)
- Future hooks should be placed here only if they are shared across multiple features or app shells.
- `use-email-attachments.ts` normalizes upload and price-list download URLs with `normalizeConvexStorageUrl` against `useConvex().url`, preserving local HTTP support and signed upload tokens.
- If a hook only serves one feature, keep it inside that feature’s `ui` layer instead.

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- No deeper child DOX docs yet.

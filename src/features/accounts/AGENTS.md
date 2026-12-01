# Purpose

This slice owns account-related CRM behavior and UI.

## Ownership

- Owns account entities, account events, account use cases, account repositories, and accounts page UI

## Local Contracts

- Account summary calculations belong in the application layer.
- Repository mapping from seed/mock data belongs in infrastructure.
- UI files should consume the feature hook/page adapter rather than duplicating account orchestration.

## Work Guidance

- The account Owner field is a dropdown of active CRM users (`useAssignableOwners`); the client sends `ownerUserId` and the server stores the user's canonical full name (accounts keep `ownerName` only). An existing non-user owner appears as a "current, not a CRM user" option and is kept unchanged; unmatched typed owner names are rejected. Account imports map a file owner to a matching CRM user, otherwise the importer.
- Important files:
  - `domain/account.ts`
  - `domain/account.events.ts`
  - `application/create-account.ts`
  - `application/import-accounts.ts`
  - `application/list-accounts-overview.ts`
  - `infrastructure/in-memory-account-repository.ts`
  - `ui/account-form.ts`
  - `ui/use-accounts-page.ts`
  - `ui/accounts-page.tsx`
- Account spreadsheet imports accept an optional website column and delegate persistence to Convex. The backend skips duplicates by normalized organization name or website hostname and returns created/duplicate counts for generic import feedback.
- The Accounts workspace provides debounced, case-insensitive identifying-field search plus exact-value AND filters over the complete persisted dataset. Its filter panel also owns table-column visibility.
- Accounts saved views use the shared private `crm_saved_views` workspace (`useSavedViewsWorkspace({ module: "accounts" })` + `SavedViewsBar`). `application/account-views.ts` maps the workspace to a view configuration: exact filters, search, visible columns, and `options.archiveScope`; display mode and page size are fixed because the list is a single unpaginated table. The temporary All Accounts workspace starts from browser-persisted column visibility (`ui/use-visible-account-columns.ts`); named views save manually (Save / Discard for unsaved changes; Save as new view builds a new view on top of a saved one) in Convex. `accounts.getSavedViewCounts` returns the active All Accounts total and each view count with the same archive scope, sanitized filters (`sanitizeAccountFilters`), and search as `getOverview`. Switching views resets selection and merge state; the route `q` belongs to All Accounts (a `q` link activates it, and selecting a named view clears `q`).
- Accounts sort: `application/account-sort.ts` (Recently updated default, Date added, Name, Total value, Open deals, Last contact). Stored in the view as `options.sortKey`/`sortDir` via `accountViewSort`/`withAccountViewSort`; `useAccountsPage` sorts the loaded rows client-side. Archive-scope changes merge into `options` so the sort is kept. `getOverview` rows include `createdAt`.
- `accounts.getOverview` is unpaginated and returns the complete filtered set, so Select All (shared `SelectionToolbar`) spans every filtered account without a separate id query. Bulk archive/restore/delete confirmations use the shared `BulkConfirmDialog`.
- The optional route `q` value initializes and stays synchronized with Account search so global results open a filtered Accounts list.
- Accounts remains available as a migration source and exports the complete unfiltered dataset in the Organizations-compatible CSV/XLSX column contract.
- Accounts supports administrator-authorized 2-3 record merging. Contacts, Account-linked tasks/documents, and exact selected Account-name Deal references move to the surviving master before duplicates are deleted.

- Accounts can be archived and restored (`accounts.setAccountsArchived`, at most 100 per call; the client batches larger selections). Archive is independent of other fields, idempotent, and audited (`account.archived` / `account.restored`). Sales users may archive or restore only accounts whose owner name matches their name or username (`isAccountOwnedByActor` in `convex/accountFilters.lib.ts`); sales managers and administrators may archive any. A batch containing any account the actor may not archive is rejected as a whole.
- The Accounts page has an Active / Archived toggle (`ArchiveScopeToggle`) passed to `accounts.getOverview` as `archiveScope`. Archived accounts are excluded from the active list and summary, filter options, `listAccountOptions`, and exports; editing an archived account is rejected until it is restored. Merge is offered only in the active view.
- Selection mode is available to Account editors and offers Archive / Restore; administrators additionally get bulk Delete (`accounts.deleteAccounts`, at most 100 per call) with confirmation. Single and bulk deletion share one helper that audits `account.deleted`.

## Verification

- `npx tsc --noEmit`
- `node --test --experimental-strip-types tests/account-archive.test.ts`
- `node --test --experimental-strip-types tests/account-views.test.ts`

## Child DOX Index

- No deeper child DOX docs yet.

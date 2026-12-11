# Purpose

This subtree contains shared React components used across routes and features.

## Ownership

- Owns reusable presentational and app-shell components under `src/components`
- Owns the `ui` component collection and higher-level shared composition components

## Local Contracts

- Keep shared components presentation-first unless a component is explicitly an app-level shell or cross-feature workflow helper.
- Do not move feature-specific business logic into shared components.
- UI primitives under `src/components/ui` should remain generic and reusable.
- `ui/sonner.tsx` keeps toasts clickable (`pointer-events: auto`) while a modal pop-up has set `pointer-events: none` on the body, so reminder buttons like "Open task" work over any pop-up.
- Pop-ups never close by themselves: `ui/sheet.tsx` `SheetContent` and `ui/dialog.tsx` `DialogContent` ignore outside clicks and Escape by default (a caller's own `onEscapeKeyDown`/`onPointerDownOutside`/`onInteractOutside` still runs first), so every module's pop-up closes only through X or its own buttons and typing is never lost. Do not add outside/Escape dismissal back; `dismissible` is only for navigation and command menus (mobile sidebar, `CommandDialog`). Pop-ups with typed drafts ask before X discards them (Lead, Task, Quote). Nested Select/Popover/combobox layers still close on Escape or an outside click.
- Dialog, import, and shell components may orchestrate user interaction, but authoritative business rules should remain in feature/application layers.
- The app shell mounts the global toast renderer and composes the shared notification center, which combines Demos-owned reminders with Quotes-owned review notifications. Quote notification destinations must come from the Quotes application layer, and navigation must start before outcome acknowledgement so a failed mutation cannot block the target page.
- The app shell global search queries only after two characters, groups authorized Lead, Deal, Organization, Contact, Quote, Invoice, Delivery note, Task, Demo, and Product matches, and includes archived leads (subtitle "Archived", listed after active matches of the same rank through `SearchableRecord.archived`, and their linked demos/deals/tasks still appear as related) but no other archived records, and delegates record destinations to route deep links (`global-search-navigation.ts` `globalSearchDestination`: `?lead`, `?deal`, `?organization`, `?contact`, `?quote`, `?section=invoices&invoice`, `?section=deliveryNotes&deliveryNote`, `?task`, `?demo`, `?product`) rather than owning feature business rules.
- Global search matches phone numbers by digits in any common format (`082 123 4567`, `0821234567`, `+27 82…`, or part of a number; `phoneSearchKey`/`nationalPhoneDigits` in `convex/globalSearch.lib.ts`) on lead phone/mobile, contact phone/mobile/WhatsApp and organization phone. For the leads and contacts found (by name, email or number), their linked deals, demos, tasks, quotes and invoices are listed too, after the direct matches, with "Linked to <name>" in the subtitle (`related` records, `RELATED_RANK`); each group keeps its own permissions and 5-result limit.

## Work Guidance

- `email-body-editor.tsx` owns the shared SSR-safe Tiptap toolbar (Paragraph/Heading 1-3, bold/italic/underline, lists, links, alignment, undo/redo, clear formatting), atomic merge-field insertion, visible-text counting, and `EmailBodyPreview`. Callers retain plain text plus the serialized document and must pass the document through send/template interfaces; rendering/validation stays in `convex/emailDocument.lib.ts`. Legacy text is imported literally, never as HTML. The Link button cleans the pasted URL with `normalizeLinkInput` (`convex/emailDocument.lib.ts`: trims, drops a doubled scheme, adds https:// or mailto:), links the selected text, and with nothing selected inserts the URL itself as linked text.

- Important files:
  - `app-shell.tsx`
  - `app-sidebar.tsx`
  - `notification-center.tsx`
  - `global-search.tsx`
  - `auth-layout.tsx`
  - `entity-form-dialog.tsx`
  - `import-data-button.tsx`
  - `no-access.tsx`
  - `ui/*`
- If a component starts depending on one feature’s domain language or rules, consider moving it into that feature slice.
- Keep route composition concerns out of low-level UI primitives.
- `entity-form-dialog.tsx` may handle async submit flows and generic success/error feedback, but it must remain feature-agnostic.
- `entity-form-dialog.tsx` locks while a submit is in flight: Save shows a spinner ("Saving…"), Save/Cancel are disabled, closing is blocked, and a ref ignores repeat submits.
- `entity-form-dialog.tsx` may accept labeled select options for durable backend ids, but it must not embed feature-specific mapping rules.
- `entity-form-dialog.tsx` may receive initial values for generic create/edit reuse and must reset them when each dialog session opens.
- `entity-form-dialog.tsx` may mark supplied fields disabled when a feature needs to display server-locked context without allowing edits.
- One-to-one "Create an Email" dialogs use `src/features/emails/ui/record-email-dialog.tsx` (`RecordEmailDialog`), built on `bulk-email-dialog.tsx`. `BulkEmailDialog` takes optional `title`, `description`, `initialSubject`, `initialMessage`, and `sendLabel`; the composer defaults stay the bulk ones.
- `saved-views-bar.tsx` is the shared private saved-views tab bar (generalized from the Leads bar): All tab, open view tabs with counts (amber dot for unsaved changes), rename/close/delete, Save as view (All tab), Unsaved changes with Discard / Save and Save as new view (named views), New view, and reopening closed views. Features pass the workspace from `useSavedViewsWorkspace`, a noun, and their own counts.
- `selection-toolbar.tsx` (`SelectionToolbar`, `StartSelectionButton`) and `bulk-confirm-dialog.tsx` (`BulkConfirmDialog`) are the presentation-only multi-select kit; features supply actions, selectable sets, wording, and permissions.
- `sort-menu.tsx` (`SortMenu`) is the presentation-only sort picker (option radio list plus direction toggle labelled by value kind). Features supply options from `convex/listSort.lib.ts`-based application files and apply the sort themselves.
  With optional `period`/`onPeriodChange` it also renders the period group (heading from `periodLabel`, default "Date added"; labels from `convex/addedPeriod.lib.ts`) and shows the active period on the trigger; features apply the filter, choose which date it uses, and decide whether a period also changes the sort.
- `kanban-drag.ts` (`useKanbanDrag`, `kanbanColumnClassName`) is the presentation-only native HTML5 drag-and-drop for Kanban boards (no DnD library). Features supply `canDrop` from their domain and the authoritative mutation in `onMove`; the hook keeps a dropped card in its target column until the mutation settles (Convex then carries the saved value) and reverts on failure. Callers own toasts and disable dragging in selection mode, archived scopes, and for non-editors.
- `archive-scope-toggle.tsx` is the presentation-only Active / Archived switch shared by list modules; scope semantics live in `convex/recordArchive.lib.ts`.
- `record-bulk-email-dialog.tsx` is the cross-module bulk email workflow (preview via `bulkEmails.previewBulkEmail`, send via `bulkEmailActions.sendBulkEmail`, then optional follow-up tasks via `createBulkEmailFollowUpTasks`); features pass the module, selected ids, and optional extra result actions. It loads templates through `useBulkEmailTemplates` (the server decides who sees templates) and forwards the chosen `templateId` to the send. It exports `FollowUpTasksAction`, reused by Emails > Send.
- `bulk-field-update-dialog.tsx` is the presentation-only "Update field" dialog; features supply allowlisted fields/options and apply changes through their own authorized mutation. Combobox fields need a chosen or typed value: empty no longer means "clear", and clearing takes the explicit "(clear)" item (an internal sentinel mapped to ""), so a typed-but-unsaved name can never remove tags by accident. An optional `headerSlot` renders under the title (Leads uses it for its Update fields / Create follow-up task switch).
  Text fields may pass `suggestions` (rendered as a `<datalist>`) so users can reuse existing values while still typing a new one. `combobox` fields pass `choices` and optional `onCreate` and render `CreatableCombobox` (used for the Lead/Deal Tag). `textarea` fields render a multi-line `Textarea` (Enter adds a line, not the update) capped by the field's `maxLength` (used for the Lead bulk Note).
- `creatable-combobox.tsx` (`CreatableCombobox`) is the presentation-only searchable dropdown (Popover + Command) with an optional clear item and an "Add "<typed>"" action that calls the caller's `onCreate` (which persists the option and returns the stored name) and selects it. Clicking away with a typed name keeps it (a listed match is selected; otherwise the name is selected at once and `onCreate` runs in the background, safe because Convex runs one client's mutations in order); Escape cancels. `clearValue` lets a caller tell an explicit clear from "nothing chosen".
- `bulk-email-composer.tsx` (`BulkEmailComposer`) is the presentation-only bulk email composer and result summary: recipient/skipped preview, optional Template picker above Subject ("No template" option; choosing one fills subject/body; `selectedTemplateId` preselects once `templates` contains it), merge-field buttons, price-list and file attachments, optional "Save as template" button (an `onSaveAsTemplate(draft)` callback only: the caller opens its own editor, so this folder never imports feature code), and a result step with caller-supplied actions. It renders inline (`layout="inline"`, Emails > Send) or inside the dialog. State resets on remount; unsent uploads are discarded on unmount. `onSend` receives `templateId` when a template is selected. Recipient resolution, limits, and sending stay in Convex.
- `bulk-email-composer.tsx` booking links: when subject/body use `{{booking_link}}` it queries `api.bookingLinks.getMyBookingLinkReadiness` and, if Google Calendar lacks booking permission, shows an amber warning linking to /calendar and disables Send (the server would refuse the whole send). Send errors are shown with `readableErrorMessage` so production ConvexError text isn't replaced by "Server Error".
- `bulk-email-composer.tsx` large sends: `BulkEmailResult` may carry `status: "sending"` and `pendingCount`; optional `liveResult` (matched by `bulkEmailId`) replaces the returned result and shows a "Sending… X of N" progress bar; `renderSendingActions` renders while sending (Resume); `renderResultActions` only after sending finishes. The preview lists the first 100 recipient names.
- `bulk-email-dialog.tsx` (`BulkEmailDialog`) is the dialog wrapper around `BulkEmailComposer` (header, close blocked while sending, compose/result title); it re-exports the composer types and keeps its original props plus optional `templates`/`selectedTemplateId`/`onTemplateChange`/`onSaveAsTemplate`.
- `import-data-button.tsx` may orchestrate async backend import flows, but feature-specific row validation and persistence rules must stay in feature or Convex modules.
- `import-data-button.tsx` may display generic created, updated, and duplicate-skipped counts returned by a backend import; it must not decide what constitutes a duplicate.
- Spreadsheet imports may detect a header row below title content and choose the single worksheet with the strongest accepted-header match. Feature slices supply aliases and minimum-match requirements; the shared importer must not encode feature-specific column meanings.
- `record-merge-dialog.tsx` is presentation-only: feature slices supply mergeable fields, preview data, duplicate signals, and the authoritative mutation callback.
- `app-sidebar.tsx` intentionally omits the retired standalone Qualified Leads, Organization Contacts, AI Clinic, and Orders modules. Qualification remains part of the canonical Leads workflow, while organization-contact records and archived AI Clinic rows may remain available to internal data workflows.
- `app-sidebar.tsx` shows Tracker (`/tracker`) in the Sales group only to profiles with the `tracker` module (sales managers and admins read/write).
- `app-sidebar.tsx` also hides Dev Work (`/dev-work`) while it is being developed. Its route stays registered.
- `app-sidebar.tsx` exposes Lead Intelligence to every active profile through the shared view permission.
- `app-sidebar.tsx` lists Emails (`/emails`, `Mail`, module `emails`) in the Sales group after Quotes.

## Verification

- `npx tsc --noEmit`

## Child DOX Index

- `src/components/ui`
  - Scope: shared UI primitive components
  - No dedicated AGENTS.md yet because the subtree is still mostly primitive wrappers
- `search-select.tsx` (`SearchSelect`) is the presentation-only type-to-search picker for long free-value lists (Region filters in Leads, Deals, Contacts, Demos, Tasks, Emails > Send): typing narrows the options, an optional clear item (`clearLabel`/`clearValue`, e.g. "All regions" → "all"), and a loading state while options are undefined. Options may also be `{ value, label }` (an id stored, the label shown and searched, e.g. quote products); pass `modal` when it is used inside a Sheet or Dialog, and `onSelected` to move focus elsewhere (e.g. to a quantity box) after a pick instead of back to the picker.
- `multi-search-select.tsx` (`MultiSearchSelect`) is the multi-pick version of `SearchSelect` for Region filters in every module: type to narrow, tick any number (the list stays open), a Clear item, trigger summary ("Vaal, Vaal Triangle" / "3 regions" via `noun`). Picked values not in the options stay listed so they can be unticked.
- `record-link.tsx` (`RecordLink`, `recordHref`) renders a record's name in a list or board as a real link to its deep link (URLs from `globalSearchDestination`), so right-click > Open link in new tab, middle-click and Ctrl/Cmd-click open the record in a new tab. A plain left click is handled by the caller's `onOpen` (the row's own click: open the drawer, or toggle selection in selection mode); the link stops the click reaching the row and is not draggable, so Kanban drag still moves the card. Used for Leads (company/first/last/contact name and card), Deals (name and card), Contacts, Organizations, Tasks, Demos (board, list, Upcoming), and Quotes/Invoices (number).

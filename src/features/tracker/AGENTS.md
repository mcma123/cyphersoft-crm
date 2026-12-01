# Purpose

This slice owns the sales manager's Tracker: the CRM version of Julie's "Easy Task Tracker" spreadsheet, a single running list of tasks (# · Task / Project · Priority · Status · Due Date / Day · Next Step / Latest Update · Notes / History) with TOTAL / DONE / IN PROGRESS cards.

## Ownership

- Owns the tracker page UI, tracker domain language, the Excel import/export layout, and the Convex-backed task workflows (add/edit/move/delete tasks, import a sheet)

## Local Contracts

- Route adapters stay thin and delegate to this slice.
- Only active sales managers own a tracker and edit their own. Admins pick a sales manager (owner picker) and can also edit that tracker: priorities, status, text, history, reorder, add, delete and import ("Editing as admin" badge). New/imported tasks go to the tracker on screen (`ownerUserId`).
- Rows whose latest change was made by someone other than the owner show "Updated by <name>", and history lines an admin writes are labelled "03 Nov (Admin name)", so the sales manager sees what the admin changed. Access, statuses, priorities, summary and history rules live in `convex/tracker.lib.ts` and are enforced server-side in `convex/tracker.ts`; the UI only mirrors them.
- Notes / History is a log: saving a changed, non-blank Next Step adds a line labelled with the day; imported history keeps the sheet's labels ("Plan", "Wednesday"). The owning sales manager (or an admin) can also edit it by hand (pencil → dialog: reword labels/text, remove or add lines) via `tracker.updateHistory`; blank lines are dropped and new lines are stamped/labelled by `cleanHistoryEntries`.
- Due Date / Day is picked from a calendar (`DueDateCell`: shared `Calendar` in a popover, plus Ongoing / On Hold / Clear). A picked day is stored in `due` as `YYYY-MM-DD` and shown as "Sat 14 Nov 2026" (`formatTrackerDue`); Ongoing / On Hold and older free text ("Friday") stay text and show as is. Overdue days (before today, task not Completed) show in red. Rules live in `convex/tracker.lib.ts` (`isTrackerDueDate`, `trackerDueKey`, `matchesTrackerDueFilter`); no server change was needed (`due` is still a string).
- Search plus Status/Priority/Due date filters and the summary cards filter the list client-side; reordering is only offered without filters. The Due date filter (`TRACKER_DUE_FILTERS`): Any, Overdue, Due today, Due this week (Mon–Sun), Next 7 days, No due date, Ongoing / On Hold, and Pick a date… (calendar for one day). Today is the browser's local day.
- The import/export layout must stay compatible with the "Easy Task Tracker" sheet (header row with "Task / Project"; history cell "label: text | label: text").

## Work Guidance

- Important files:
  - `ui/tracker-page.tsx`
  - `ui/use-tracker-page.ts`
  - `domain/tracker.ts`
  - `application/tracker-sheet.ts`
  - `infrastructure/tracker-xlsx.ts`
  - `convex/tracker.ts`, `convex/tracker.lib.ts`

## Verification

- `npm run test:tracker`
- `npx tsc --noEmit`
- `npx convex dev --once`
- `npx convex function-spec`

## Child DOX Index

- No deeper child DOX docs yet.

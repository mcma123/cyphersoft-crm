# Purpose

This slice owns demo scheduling contracts and future demo workflow adapters and UI.

## Ownership

- Owns demo entities, demo status/outcome rules, follow-up workflow contracts, and future demo orchestration

## Local Contracts

- Demos must link to durable organizations and optionally durable contacts.
- Demos booked from detail drawers retain exactly one source association (`sourceLeadId` or `sourceDealId`) so their originating record can show schedule history without cross-copying activity.
- Demo scheduling UI must keep organization and contact selection aligned before submitting mutations.
- Demo detail affordances should read contact information from the shared contacts backend instead of duplicating contact state locally.
- Demo outcome and follow-up semantics should remain canonical in the domain layer.
- Scheduled and rescheduled demos use workspace-time-zone instants and a 30-minute reminder instant (older demos may still store a 24-hour `reminderAt`; the UI ignores it and uses `scheduledAt`). Reminder acknowledgement is durable and scoped to the assigned salesperson.
- Auto-created follow-up work should be driven by the demo workflow, not route-local text conventions.
- Demo bulk deletion must keep board and list selection behavior aligned and call the Convex demo deletion mutation rather than deleting client-side state.

## Work Guidance

- Deep link: `/demos?demo=<id>` opens that demo once the list loads; if the current view or filters hide it, the page switches to All demos and clears filters once. Closing the panel clears the param.

- The Schedule demo Salesperson and the Demos-page contact Owner are dropdowns of CRM users (`users.listAssignableOwners`); salesperson defaults to the current user. `scheduleDemo`/`updateDemo` accept `salespersonUserId` and resolve through `resolveOwnerSelection`, rejecting typed names that are not CRM users; legacy contact owners show as "(current, not a CRM user)" and are kept unchanged unless a user is chosen.
- Demo selection is available to Demo editors and deleters. Editors get "Bulk update" (shared multi-field `BulkFieldUpdateDialog`: Salesperson as a CRM user, Status, Type, Next action ≤200 chars, Follow-up date YYYY-MM-DD; empty next action/follow-up date clears it) through `demos.bulkUpdateDemoFields({ demoIds, updates })` (≤100 ids and ≤10 unique fields per call, batched, one transaction per batch, `demo.updated` audited per changed field; a new salesperson resets reminder acknowledgement; Cancelled cancels the linked online meeting). Type changes have no calendar side effects, same as `updateDemo`: an existing meeting stays linked and visible, and a demo changed to Online can book one from the details sheet and "Email selected" through the shared `RecordBulkEmailDialog` (module `demos`: recipient is the demo contact, else its source Lead, else the Organization; follow-up tasks can be created after sending). Bulk status is limited to Cancelled and No-show (`convex/demoBulkUpdate.lib.ts`); completing (needs an outcome and may create a follow-up task) and scheduling/rescheduling (needs a future time) stay per-demo. Delete stays limited to deleters.
- Schedule demo (`ui/schedule-demo-dialog.tsx`) replaces the generic form: a searchable Organization picker (active organizations, inline "Create organization" for organization editors via `organizations.createOrganization`), then a required Lead-or-Deal picker backed by `demos.searchDemoOpportunities` (search by lead, account/organization, or deal; picking a result without an organization fills the organization; inline "Create lead in {organization}" for lead editors via `leads.createLeadFromOrganization`). The contact is no longer chosen; a Deal's source contact is used when it belongs to the organization.
- Lead or deal records whose organization isn't in Organizations yet (no organization link and no organization with the same name, e.g. a converted "Eagle house" deal) are still offered in an unscoped search, labelled "No organization yet" (`organizationId: null`, `accountName`). Picking one keeps it and opens Create organization prefilled with the account name (organization editors), or asks for the organization to be chosen; on save `resolveDemoSource` links the record to the chosen organization (`canLinkUnmatchedRecord` in `convex/demoBooking.lib.ts`). Records already linked, or named after another existing organization, must still belong to the chosen organization. Converted leads stay hidden; their deal is offered.
- **Product** in Schedule demo / Log completed demo is a type-to-search `SearchSelect` of the Active products on the Products page (`demos.listDemoProductOptions`, which needs only Demos access and reuses `loadCatalogueProductNames`). The demo still stores the product name in `productLabel`.
- Online demos book a Google Meet / Zoom meeting on the salesperson's own connected account in the same save (`ui/demo-online-meeting.tsx`, shared `useMeetingScheduler` → `calendarIntegrations.createProviderMeeting` with `demoId`). Save is blocked until a connected provider and at least one client email are chosen. If the meeting fails the demo is kept and the details sheet offers "Create online meeting". The details sheet shows the provider and join link (Calendar visibility rules, plus the demo salesperson). Cancel/delete cancels the meeting at the provider; reschedule cancels it and the page books a new one for the new time with the same provider, duration, and recipients.
- Change date (Demos page, details sheet, and Calendar) goes through `ui/use-reschedule-demo.ts` (`useRescheduleDemo`): `demos.rescheduleDemo`, then the online meeting is re-booked with the previous provider, duration and recipients. The server keeps everyone added to the demo and emails the lead and everyone on it the new time (see `convex/AGENTS.md`, Demo rescheduled notices). `demos.getDemo` returns one demo as `listDemos` maps it.
- Board drag-and-drop (`useKanbanDrag`) and the details-view quick status use `demos.updateDemoStatus`, which accepts only Cancelled/No-show (`convex/demoDetails.lib.ts`, mirrored by `DEMO_DIRECT_STATUSES`/`canMoveDemoDirectly` in the domain). Completed (outcome, optional follow-up task via `completeDemo`) and Rescheduled ("Change date", future date/time via `rescheduleDemo`) are set from the details sheet or the Upcoming tab; Completed can also be set in bulk; Scheduled is set only on creation.
- Demo workflow (`ui/demo-workflow.tsx`): the default **Upcoming** display mode lists Scheduled/Rescheduled demos by date with **Change date** (re-books the online meeting) and **Demo completed**. Completion takes an outcome and the date the demo took place (backdating allowed, never the future; stored as `completedDate`), and selection mode adds **Mark completed** (`completeDemos`, batches of 100, ineligible demos skipped). **Log completed demo** opens `ScheduleDemoDialog` in `mode="completed"` for impromptu demos (`recordCompletedDemo` through the shared `ui/use-record-completed-demo.ts` hook, also used by Calendar's Record past meeting / demo; past/today date, optional `initialDate`, optional time defaulting to 09:00, outcome, no meeting). Every completion counts one Demos completed for the salesperson on `completedDate` and moves the linked deal to 20%; only Scheduled, Rescheduled, or No-show demos can be completed, so nothing is counted twice. Scheduling counts one Demos booked. Drag is off in selection mode and for non-editors.
- Demo notes are the single `notes` field, edited in the details sheet (`ui/demo-detail-editor.tsx`) and saved through `demos.updateDemoNotes` (trimmed, ≤5000 chars, audited). `completeDemo` keeps existing notes when none are passed. The sheet reads the demo from the same reactive `listDemos` result as the board, so both stay in sync.
- New Deal-drawer bookings carry optional confirmation-email metadata. Legacy demos remain unchanged and receive no retroactive email. Failed delivery preserves booking/reminder state; confirmation retries never create another demo or activity count. CRM Calendar continues projecting demos directly, without duplicate standalone events; an Online demo with an active linked provider meeting is shown once, as that meeting.

- Important files:
  - `domain/demo.ts`
  - `ports/demo-repository.ts`
  - `infrastructure/convex-demo-repository.ts`
  - `ui/use-demos-page.ts`
  - `ui/demos-page.tsx`
  - `ui/demo-detail-editor.tsx`
  - `ui/schedule-demo-dialog.tsx`
  - `ui/demo-online-meeting.tsx`
  - `ui/demo-reminder-center.tsx`
- `application`, `ports`, `infrastructure`, and `ui` directories are the intended execution boundary.
- Keep demo page state and backend wiring inside this slice rather than route files.
- Demo page bootstrapping may trigger the shared organization-management seed flow, but demo scheduling and follow-up rules still belong in this slice.
- `use-demo-reminder-notifications.ts` owns durable reminder acknowledgement and the bell's Upcoming demos list (Due only within 30 minutes of `scheduledAt`). It shows no pop-ups: demo pop-ups come from `features/calendar/ui/use-meeting-reminders.ts` (30 and 15 minutes before), which includes demos; the shared app notification center renders those reminders alongside other feature notifications.
- Demos sort: `application/demo-sort.ts` (Scheduled date asc default using scheduledDate + scheduledTime, Recently updated, Date added, Organization, Follow-up date). Stored in the saved view as `options.sortKey`/`sortDir` via `demoViewSort`/`withDemoViewSort`; `useDemosPage` sorts the loaded demos client-side so the List and each board column follow it. `listDemos` rows include `createdAt`.

## Verification

- `npx tsc --noEmit`
- `node --test --experimental-strip-types tests/demo-views.test.ts`
- `node --test --experimental-strip-types tests/demo-bulk-fields.test.ts`
- `node --test --experimental-strip-types tests/demo-details.test.ts`
- `npm run test:demo-booking`

## Child DOX Index

- No deeper child DOX docs yet.
- Region filter: a type-to-search Region picker (`SearchSelect`, `demo-views.ts` `region`) on the demo's organization region; `listDemos` returns `filters.regions`.
- **People when booking**: Schedule demo (scheduled mode, users with Calendar edit) has a **People** picker (shared `AttendeePicker` from the calendar slice: team members, contacts/leads, typed emails) instead of the free-text Attendees box. In-person/phone demos: after `scheduleDemo`, the dialog calls `calendarIntegrations.updateMeetingAttendees({ meetingId: "demo:<id>" })`, the same save as Add people (stored on the demo, CRM email to everyone, team members get it on their calendar and reminders). Online demos: the people are added to the meeting draft (`userIds`, `emails`) so they're invited with the Google Meet / Zoom booking; if the meeting fails they're added to the demo instead. A failed add keeps the demo and says to use Add people. Log completed demo keeps the free-text names (no one is emailed about a past demo).
- The details sheet shows a **People** row with an **Add people** button (editors), and each Upcoming tab row has **Add people**; both open the same `ManageAttendeesDialog`.
- The details sheet header has **Options > Add people** (shared `ManageAttendeesDialog` from the calendar slice with `demo:<id>`): people go onto the demo's active online meeting (Google invite / Zoom link + CRM email), or, without one, onto `crm_demos.attendeeUserIds` and the Attendees names (CRM email, reminders). Rescheduling an Online demo re-books its meeting with the same team members (`DemoMeetingSummary.attendeeUserIds`).
- Lead details (`ui/demo-lead-details.tsx`, bottom of the details sheet, via `demos.getDemoLeadDetails`): the demo's source lead, else its source deal's lead, else the deal's contact (`demoLeadContact` in `convex/demoDetails.lib.ts`). Shows name, organization, title, owner, status, mobile, phone, email with Call (`tel:`), WhatsApp (`wa.me`) and Email buttons and Open lead. Archived leads are shown with an Archived badge. With an active lead and Leads edit, WhatsApp records `leads.recordLeadWhatsAppContact` and Email opens `LeadEmailDialog` (logged on the lead); otherwise WhatsApp just opens and Email is a `mailto:`.
- Record names/numbers in this module's lists and boards are shared `RecordLink`s (`src/components/record-link.tsx`): left click works as before, right-click > Open link in new tab opens the record's deep link.
- Change date (Upcoming tab, details sheet Rescheduled, Calendar) warns about double bookings with `ui/schedule-conflicts.tsx` (`useScheduleConflicts`, `ScheduleConflictNotice`): the salesperson's demos/meetings already at the new time are listed and Save becomes **Move anyway**. Online demos get their meeting on the server (`demoMeetingActions.ensureDemoMeeting`), including those booked from Lead/Deal/Contact/Organization activity; `useRescheduleDemo` only calls `rescheduleDemo`. "Create online meeting" prefills the client email and the people on the demo (`demos.getDemoMeetingDefaults`).

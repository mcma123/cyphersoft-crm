# Cyphersoft CRM AI Assistant: build checklist

Built on the Convex agent toolkit (`@convex-dev/agent`) with OpenRouter models. Each box is ticked when the step is done and checked.

Scope:
- The assistant does CRM work: create leads, open tasks, book Google Meet meetings for a lead.
- It takes voice input, transcribed by Whisper through OpenRouter.
- It answers "how do I…" questions.
- It shows charts in the chat.
- Its permissions follow the user's role.

Interface:
- An "Ask AI" button in the header opens a drawer, which can be maximized to its own page.
- A floating button opens a quick pop-up chat.

Ground rules:
- Every change to data needs a confirmation card first.
- Tools always run as the signed-in user, and the backend re-checks permissions.
- No commits, and no pushes to the Convex deployment, without the owner's OK.

---

## Phase 0: Setup and checklist ✅
- [x] Create this checklist (`docs/ai-assistant/PLAN.md`)
- [x] Install `@convex-dev/agent` (≥0.7.11), `ai` (v7) and `@openrouter/ai-sdk-provider` (v3), pinned, with npm
- [x] Resolve zod and peer-dependency versions
- [x] Register the agent component in `convex/convex.config.ts`
- [x] Create the `src/features/assistant` slice (with `AGENTS.md`) and `convex/ai/`

## Phase 1: Backend foundation ✅
- [x] AI settings data: chat model, transcription model, allow user override
- [x] Per-user model choice (when allowed)
- [x] List OpenRouter models (tool-capable only), cached
- [x] Pick the model for each request: user's choice, else company default, else built-in default
- [x] Admin Settings: searchable model picker
- [x] "My AI settings" model picker (built; also on Settings > AI assistant; placed inside the chat window in Phase 4)
- [x] `convex/ai/agent.ts`: agent factory with instructions (role, timezone, date)
- [x] Conversations: create, list mine, rename, delete, list messages (with streaming), all checking ownership
- [x] `sendMessage` mutation, which schedules the internal `generateReply` action with the user ID
- [x] Per-user rate limit and audit entries
- Note: settings, model list, conversations and replies are type-checked and unit-tested; trying them live needs the first push to Convex (owner approval).

## Phase 2: Guardrails (permissions) ✅
- [x] `convex/ai/toolPolicy.lib.ts`: role → allowed tools, built from the existing access rules
- [x] Export a general `requireLeadEditorByUserId`
- [x] Add `requireTaskCreatorByUserId`
- [x] Share the `createLead` body as a helper that takes the acting user (public function unchanged)
- [x] Share the `createTask` body the same way (public function unchanged)
- [x] The agent gets only the tools the role allows, and each tool checks permission again
- [x] Tests: `tests/ai-tool-policy.test.ts`
- Notes: the organization-management permission table moved to `convex/organizationManagementPolicy.lib.ts` (same rules, now testable). Tool filtering (`tools.ts`) and the in-tool re-check (`toolAccess.ts` `requireAssistantTool`) are in place; the tools themselves arrive in Phase 3. All 124 test scripts pass except the two that were already failing before this work (forecast-dashboard, deal-demo-confirmation).

## Phase 3: CRM action tools, with confirmation ✅
- [x] `search_leads` and `get_lead` (read-only)
- [x] `create_lead` (needs approval)
- [x] `create_task` (needs approval)
- [x] `schedule_meeting`: Google Meet for a lead, plus a note on the lead (needs approval)
- [x] Clear errors, e.g. "Connect Google Calendar first"
- [x] Approve/Cancel handler (`threads.respondToApproval`): owner only; the saved tool input can't be changed
- [x] "This lead" means the lead open on screen (passed with each message)
- [x] Every AI change is recorded in the audit log as `assistant.action`; `addLeadNote` shares its helper with the assistant
- Note: tools are type-checked and their pure helpers unit-tested (4 tests). Trying them live needs the first push to Convex, the API key, and (for meetings) a connected Google Calendar.

## Phase 4: Chat interface ✅
- [x] `AssistantProvider` in `__root.tsx`, plus the Ctrl/Cmd+J shortcut
- [x] "Ask AI" button in the header
- [x] Right drawer: conversation picker, new chat, maximize, close, welcome screen with suggested prompts
- [x] Maximized full page at `/assistant`
- [x] Floating button and quick pop-up chat
- [x] Streaming message list, input box, tool cards (approve/cancel, results, errors)
- [x] "My AI model" panel inside the drawer (gear icon) and on the full page
- [x] Safe reply formatting (bold, lists, CRM-only links; no raw HTML) with 5 tests
- [x] Backend deployed to `different-jay-863` (owner approved): new tables/index, agent and rate-limiter components installed
- [x] Screenshots checked: header button, drawer, quick chat, full page, Settings > AI assistant
- Note: sending a real message needs `OPENROUTER_API_KEY` on the deployment (Settings shows a warning until then).

## Phase 5: Voice ✅
- [x] Mic recording (up to 2 minutes, with a timer)
- [x] Audio goes straight to a backend function and on to OpenRouter Whisper; it is never stored (improves on the original "upload, then delete")
- [x] Transcribed text goes into the input box for review (added after any typed text); clear message if the microphone is blocked
- Note: per-user voice quota (20/hour); 2-minute and 5 MB caps. Live test needs the API key.

## Phase 6: Guidance ("how do I…") ✅
- [x] Help article library, filtered by role
- [x] `get_help_article` tool
- [x] `show_me` tool: open the page and highlight the target element (`data-assistant-target`)
- [x] 15 help articles with exact on-screen labels (checked against the code), filtered by role; 11 highlight targets marked in the UI; a test fails if a target loses its marker
- Note: the header "Create" and "?" buttons currently do nothing (they were like this before); the help button could open the assistant later.

## Phase 7: Charts in the chat ✅
- [x] `show_chart` tool (read-only, permission-checked)
- [x] `AssistantChart` component (uses `chart.tsx`)
- [x] Charts: open pipeline by stage (with Rand value), leads by source, leads by status, tasks by status, tasks due in the next 7 days. Same visibility as the dashboard (admins/sales managers: all records; others: their own)
- [x] Single-colour bars (brand teal #009180, checked with the dataviz palette validator), hover tooltips, table view
- [x] Phases 5–7 deployed to `different-jay-863`

## Phase 8: Hardening and handover
- [x] Streaming and approval run on the live deployment (2026-12-03, admin account): chart, create lead (approve), linked task (approve), Google Meet (approve → clear "connect Google Calendar" card), Cancel, help with "Take me there" highlight, voice (fake microphone → Whisper → text → chart). No duplicate messages or lost tool calls
- [x] Fixed during the live test: after a reply, the sent message reappeared as a faded "sending" bubble with a stuck "Thinking…"
- [x] Improved during the live test: help answers now show "Take me there" directly (the model asked first before)
- [x] TypeScript checks (root and `convex`) clean; ESLint: 0 errors (only fast-refresh warnings and one older warning in demos-page)
- [x] Docs: `convex/AGENTS.md`, `src/features/AGENTS.md`, `convex/ai/AGENTS.md`, `src/features/assistant/AGENTS.md`, `docs/ai-assistant/README.md`
- [x] Live test as admin
- [ ] Live test as salesperson and sales manager: needs test accounts with those roles (role rules are covered by `tests/ai-tool-policy.test.ts`)
- Test data left on the deployment: lead "Testco Demo (Pty) Ltd" (Thandi Nkosi, thandi.test@example.com) and task "Call Thandi Nkosi about pricing"
- [x] Full suite: 128 test scripts, all passing except 2 that were already failing before this work (forecast-dashboard, deal-demo-confirmation); 33 new AI tests

## Follow-up: editing (2026-12-03)
- [x] New tools: `search_tasks`, `update_task` (title, details, type, priority, status, due date/time, owner) and `update_lead` (name, company, email, phone, mobile, job title, source, status, industry, region, address, tag, Lead Owner). Edits need approval
- [x] Edits change only the requested fields: the assistant starts from the saved record (`convex/ai/edits.lib.ts`) and saves through the same helpers as the pop-ups (`updateTaskAsActor`, `updateTaskScheduleAsActor`, `updateLeadAsActor`)
- [x] Permissions: `update_task` needs tasks edit; `update_lead` needs the same rights as editing a lead on screen; product/stock managers get neither
- [x] Instructions: edit the existing record instead of creating a duplicate or sending the user to do it
- [x] Fixed: a link wrapped in `backticks` in a reply showed a stray backtick; it now becomes a link
- [x] Live-tested: "Learn Nitric Science" moved to 4 Dec at 15:00; Testco Demo mobile changed. Database checked: other fields untouched

## Follow-up: read access across modules (2026-12-03)
- [x] One agent, no mode switch (owner decision); visibility matches each CRM screen (owner decision)
- [x] `get_calendar`: meetings, demos, blocked time and task reminders for a date range (me / all / a person). Uses the Calendar page's own projections and redaction, with indexed date-range reads
- [x] `search_crm`: the app-shell search (`globalSearch.ts` now shares `searchCrm(ctx, viewer, query)`)
- [x] `list_records`: deals, quotes, invoices, organizations, contacts, demos, products, stock, emails, WhatsApp, using each module's visibility rule (quotes/invoices, emails and WhatsApp: own unless manager or admin)
- [x] `get_record`: details of one deal, quote, invoice, organization, contact, demo, product, task or lead
- [x] `get_overview`: Home dashboard numbers (`dashboard.ts` now shares `buildOverview`). `get_activity`: activity totals (own; admins can ask about others)
- [x] `search_tasks` now follows the Tasks page tabs (mine / team / all) instead of an owner-only rule
- [x] Fixed extensionless imports of `quoteReview.lib` in `quoteAccess.lib.ts` and `forecastPipeline.lib.ts`; the forecast-dashboard test now loads (12 of 13 pass; the remaining assertion is an older forecast issue)
- [x] Tests: policy updated for every role; `tests/ai-calendar-read.test.ts` (5)
- [x] Deployed and live-tested as admin: my and everyone's calendar, search, deals, low stock, emails sent, overview. No "I can't view" refusals; calendar and overview match the screens
- Not included: forecast campaign totals (the Forecast screen's totals are not shared yet)

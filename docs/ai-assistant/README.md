# Cyphersoft CRM AI Assistant

An assistant inside the CRM that can do work for users (create and edit leads, create and edit tasks, book Google Meet meetings), look up anything in the modules the user can open (calendar, search, deals, quotes, invoices, organizations, contacts, demos, products and stock, emails, WhatsApp, dashboard, activity), answer "how do I…" questions, show charts, and take voice input. Every action stays within the user's own permissions, and every change needs the user's approval first.

Build checklist: [PLAN.md](PLAN.md).

## Where users find it

- **Ask AI** in the header (or **Ctrl/Cmd + J**) opens a drawer on the right. The drawer has a conversation picker, a "new chat" button, model settings (gear), **maximize** (opens `/assistant`) and close.
- The **round button** at the bottom right opens a small quick-chat pop-up.
- **/assistant** is the full page, with conversations listed on the left.
- **Settings → AI assistant:** admins choose the company model, the speech-to-text model, and whether users may pick their own model. Each user sees "My AI model".

## Setup

1. Set the OpenRouter key on the Convex deployment. Run this in your own terminal, so the key never goes into chat, code or git:

   ```sh
   npx convex env set OPENROUTER_API_KEY <your-openrouter-key>
   ```

   With `CONVEX_DEPLOY_KEY` in `.env.local`, the command targets that deployment.
2. Deploy backend changes with `npx convex deploy`. This also regenerates `convex/_generated`.
3. Optionally, pick models in **Settings → AI assistant**.
   - Defaults: chat `anthropic/claude-sonnet-5.5`, speech-to-text `openai/whisper-large-v3-turbo`.
   - The model list comes from OpenRouter and shows only models that can use tools.
4. **Google Meet booking** needs each user to connect Google Meet: **Calendar → Integrations → Connect**.

## How it works

| Piece | File |
|---|---|
| Agent component registration | `convex/convex.config.ts` (`agent`, `rateLimiter`) |
| Agent and instructions | `convex/ai/agent.ts`, `convex/ai/instructions.lib.ts` |
| Conversations, sending, approvals | `convex/ai/threads.ts` |
| Background reply | `convex/ai/chat.ts` (`generateReply`) |
| Tools | `convex/ai/toolDefs.ts` (core CRM), `convex/ai/moduleToolDefs.ts` (Lead Hunter, Conversations, Social Media, Automations, Team Messages), registry in `convex/ai/tools.ts` |
| Role → tools | `convex/ai/toolPolicy.lib.ts` |
| Tool server functions | `convex/ai/crmTools.ts`, `convex/ai/crmEdits.ts` (search/edit tasks, edit leads), `convex/ai/readTools.ts` (read-only lookups across modules, same visibility as the screens), `convex/ai/meetingActions.ts` (Node), `convex/ai/charts.ts`, `convex/ai/help.ts`, and per module `convex/ai/leadHunterTools.ts`, `conversationTools.ts`, `socialTools.ts`, `automationTools.ts`, `chatTools.ts` (with `moduleAccess.ts` for tools whose work runs in actions) |
| Help articles and highlight targets | `convex/ai/helpArticles.lib.ts` |
| Settings and model list | `convex/ai/settings.ts`, `convex/ai/models.ts` |
| Voice | `convex/ai/voice.ts` |
| Interface | `src/features/assistant/ui/*`, `src/routes/assistant.tsx` |

**What happens when a user sends a message:**
1. `threads.sendMessage` gets the user from their session, checks the per-user quota and saves the prompt.
2. It schedules `chat.generateReply` with only that user ID.
3. The reply loads the user's current role and model, builds the agent with **only the tools that role allows**, and streams the answer into the thread.

**How permission guardrails work:**
1. **Tools filtered by role** (`toolPolicy.lib.ts`), built from the CRM's own rules: `canViewLeads`, `canAssignLeads`, and the organization-management table in `organizationManagementPolicy.lib.ts`.
2. **Re-check inside every tool:** `requireAssistantTool`, then the module's own user-ID check, e.g. `requireLeadEditorByUserId`, `requireTaskCreatorByUserId`, calendar edit.
3. **Shared write logic:** writes reuse the same helpers as the forms (`createLeadAsActor`, `createTaskAsActor`, `addLeadNoteAsActor`, `createProviderMeetingForUser`). Validation, owner rules, duplicate guards and audit are identical.
4. **Audit trail:** every change the assistant makes is also recorded in the audit log as `assistant.action`.
5. **Instructions are not the guard:** the prompt tells the model to respect roles, but layers 1–2 are what enforce it.

**How confirmation works:**
- Tools that change data use `needsApproval`: `create_lead`, `update_lead`, `create_task`, `update_task`, `schedule_meeting`, `lead_hunter_search`, `lead_hunter_import`, `update_conversation`, `save_social_post`, `publish_social_post`, `save_automation`, `change_automation_status`, `send_chat_message`. Edits change only the fields the user asked for.
- The chat shows a card with **Approve** / **Cancel**, which calls `threads.respondToApproval`. Only the conversation owner can answer.
- The tool's input is stored with the request, so it can't be altered at approval time.
- Meetings use a request key derived from the tool call, so a retry never books twice.

**Cost controls** (`convex/ai/rateLimits.ts`):
- At most 8 model steps per reply (`MAX_STEPS_PER_REPLY`).
- Per-user quotas: messages 30/hour (burst 10), voice 20/hour (burst 5), model-list refresh 6 per 10 minutes.
- Prompts are capped at 4,000 characters; voice clips at 2 minutes and 5 MB.

## Module tools

| Module | Tools | Who gets them |
|---|---|---|
| Lead Hunter | `lead_hunter_searches`, `lead_hunter_count` (free), `lead_hunter_search` (paid, card shows the cost cap), `lead_hunter_import` | Every known role (`leadHunterAccess.ts`) |
| Conversations | `search_conversations`, `get_conversation`, `update_conversation` (link, unlink, summarise again) | Every known role except product/stock managers; everyone sees their own, managers everyone's |
| Social Media | `list_social`, `get_social_post` (with performance), `save_social_post` (draft only), `publish_social_post` (publish, schedule, cancel, retry) | Admins and sales managers (`canUseSocial`) |
| Automations | `list_automations` (with connected accounts), `get_automation` (with activity), `save_automation` (always saved switched off), `change_automation_status` | Everyone; switching on and sending back are for admins and sales managers |
| Team Messages | `list_chat_channels` (unread and mention counts), `read_chat` (channel, DM or thread, optionally unread only), `send_chat_message` (channel, DM or thread reply; needs approval) | Everyone; only channels the user can see |

- The modules' own code does the work: `importProspectsAsActor`, `importPlacesAsActor`, `startB2bSearchForUser`, `startMapsSearchForUser`, `linkConversationAsActor`, `reprocessConversationAsActor`, `savePostAsActor`, `publishPostForUser`, `saveAutomationForUser`, `setAutomationLiveForUser`, `submitForApprovalAsActor`, `sendBackToDraftAsActor`. The public functions the screens call wrap the same code.
- The assistant caps paid searches lower than the pages do: 1,000 B2B results, and 200 places per term with up to 5 terms on Google Maps.
- Connecting social accounts, Fathom API keys and editing the sales playbook stay on screen. The assistant explains them with help articles and never asks for a key in the chat.
- Every change made through these tools writes an `assistant.action` audit event (aggregate types `lead_hunter`, `conversation`, `social`, `automation`, `chat`).

## Adding a tool

1. **Server function:** write an internal query or mutation in `convex/ai/` that takes `userId`. Call `requireAssistantTool(ctx, userId, "<tool>")` and the module's own permission check, then reuse the module's existing helper.
2. **Name and permission:** add the name to `ASSISTANT_TOOL_NAMES` and a rule to `TOOL_RULES` in `toolPolicy.lib.ts`. Data-changing tools also go in `WRITE_TOOLS`. Update `tests/ai-tool-policy.test.ts`.
3. **Tool definition:** define it in `toolDefs.ts` with `createTool`, typed `: Tool`. Use `needsApproval: true` if it changes data, and wrap the call in `attempt(...)`.
4. **Register it** in `TOOL_REGISTRY` (`tools.ts`).
5. **Display:** add a label and a result card in `src/features/assistant/ui/tool-cards.tsx` (module tools: `module-tool-cards.tsx`).

## Tests

```sh
npm run test:ai-settings test:ai-tool-policy test:ai-tool-results test:ai-format-reply test:ai-charts test:ai-help
```

Run them one at a time, as with the other test scripts: `npm run test:ai-help` and so on.

## Not built yet / ideas

- The header **Create** and **?** buttons have no action today. The **?** button could open the assistant's help.
- Admin-only tools (user management, settings) are not exposed to the assistant. Add them through the steps above when needed.
- Screenshots in help articles: optional. Text plus "Show me" highlighting is used instead.

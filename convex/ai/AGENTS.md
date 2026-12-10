# Purpose

Backend for the Cyphersoft CRM AI assistant, built on the Convex agent component (`@convex-dev/agent`, registered in `convex/convex.config.ts`) with models served by OpenRouter.

## Local Contracts

- **Identity:** public functions resolve the user with `getAuthUserId`. Background work (reply generation, tools) receives only that server-derived user ID and re-checks permissions, because action-to-mutation calls do not carry the signed-in user (see `convex/AGENTS.md`).
- **Guardrails:** the tools an agent receives are filtered by the user's `profileKey` (`toolPolicy.lib.ts`). Every tool's internal function checks permission again with the same rules the CRM screens use. Prompt instructions are never the only guard.
- **Confirmation:** tools that change data use `needsApproval`. The user approves or cancels in the chat before anything is written.
- **Threads:** every thread belongs to one user. Every query and mutation over a thread checks that ownership.
- **Secrets:** `OPENROUTER_API_KEY` is a Convex environment variable. Never put it in source, in the client, or in logs.
- Keep `.lib.ts` files import-free so the Node tests in `tests/` can load them.

## Work Guidance

- **Tools:** each tool is defined in `toolDefs.ts` (typed `: Tool` to break the generated-API type cycle), registered in `tools.ts`, gated by `toolPolicy.lib.ts`, and backed by an internal function that calls `requireAssistantTool` plus the module's own by-user-id check. Writes reuse `createLeadAsActor`, `createTaskAsActor`, `addLeadNoteAsActor` and `createProviderMeetingForUser`, and add an `assistant.action` audit entry.
- **Module tools** (Lead Hunter, Conversations, Social Media, Automations, Team Messages) are defined in `moduleToolDefs.ts`, with server functions in `leadHunterTools.ts`, `conversationTools.ts`, `socialTools.ts`, `automationTools.ts` and `chatTools.ts`. When the work runs in an action (Apify, Zernio), the tool calls `moduleAccess.checkTool` first and `moduleAccess.recordAction` afterwards, and the module's `…ForUser` internal action re-checks the user. Never add a tool that takes an API key or secret.
- **Meetings:** `meetingActions.ts` is a `"use node"` file because `calendarIntegrations.ts` is; tools reach it through `ctx.runAction`.
- **Charts:** charts use the dashboard's visibility (`dashboard.ts` `scopeRecords`).
- **Help:** articles live in `helpArticles.lib.ts`, with labels checked against the UI.
- **Voice:** audio goes from the browser to `voice.transcribe` and on to OpenRouter `/audio/transcriptions`; it is never stored.
- **Setup and how-to:** see `docs/ai-assistant/README.md`.

## Verification

- `npx tsc --noEmit -p convex`
- `npm run test:ai-settings`, `test:ai-tool-policy`, `test:ai-tool-results`, `test:ai-charts`, `test:ai-help`, `test:ai-format-reply`

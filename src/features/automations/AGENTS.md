# Automations (Zernio)

Users build automations in the CRM; Zernio runs them.

## Templates (`convex/automations.lib.ts`)
- **`comment_reply`** becomes a Zernio comment automation (`/v1/comment-automations`).
  - Instagram and Facebook can send a private message (with an optional button) plus a public reply.
  - TikTok, Threads, LinkedIn and YouTube can only reply publicly.
  - It covers all of an account's posts, or one CMS post (via `postId`, the Zernio post id). It answers each person once.
- **`dm_auto_reply`** becomes a Zernio workflow: trigger (`inbound_message`), then `send_message`, then `end` (or `handoff`).
- **`lead_capture`** becomes a Zernio workflow:
  - For each question: ask it, then `wait_for_reply` (saved as `answerN`, ends after 24 hours with no reply).
  - Then a `webhook` posts to `/zernio-automation-webhook?a=<routeToken>` with the header `X-CRM-Token: <captureSecret>`.
  - Then a thank-you message, then `end`.
  - The CRM uses `parseCaptureBody`, which reads the body even when a quote mark in a reply breaks the JSON. `automations.recordCapturedLead` then creates a lead owned by the automation's owner. The same chat contact later adds a note to that lead instead of creating a new one (`crm_automation_leads`).
- **`custom_workflow`** (the advanced steps editor, `ui/steps-editor.tsx`) becomes a Zernio workflow built by `buildCustomWorkflowGraph`.
  - `config.steps` is a flat list. Each step continues to the next one unless `next` names another step id or `END_TARGET` (`"__end"`).
  - A second output goes in `altNext`: a question's "no reply" (`timeout`), a condition's "otherwise" (`default`) and a split's B side (`b`).
  - Condition rules each carry their own `next`, and the rule id is the Zernio `sourceHandle`.
  - Step types map to Zernio nodes:
    - `message` → `send_message`, with quick replies or url buttons (Instagram/Facebook only).
    - `ask` → `send_message` + `wait_for_reply` (`saveAs`).
    - `condition`, `delay`, `add_tag`/`remove_tag` and `set_field` → the node of the same name.
    - `split` → `a_b_split`.
    - `save_lead` → the same CRM capture `webhook` as lead capture, with the `ask` answers as body keys (`captureFields`). It can map answers to the lead's name, email and company (`leadMapping`).
    - `handoff` and `end` map directly.
  - `validateSteps` names each problem by step.
  - Steps may jump forward. They may only jump back to an `ask` step: it waits for a reply, so it can't loop without input.
  - At most 30 steps and 5 rules per condition.
  - "Customise in the steps editor" converts a DM auto-reply or lead-capture form into steps (`templateToSteps`). Its Zernio workflow is patched in place because the kind (`workflow`) stays the same.
  - Unverified against the live API: whether a condition's `variable` takes a bare name (used here) or `{{…}}`. For tag rules the variable is `contact.tags`.
- **Why v1:** workflows and comment automations use the Zernio **v1** API (`zernioV1` in `convex/zernioV2.ts`) because their node and config formats are documented there. Accounts are listed through v2. Zernio supports v1 until March 2027.

## Lifecycle and access
- **Module key:** `automations`, available to every role.
- **Creating:** an automation is created in Zernio switched **off**, with status `draft`. The owner then sends it for approval (`pending_approval`).
- **Approving:** an admin or sales manager either switches it on (`active`, which calls `/activate` or sets `isActive`) or sends it back with a note.
- **Editing:**
  - Zernio only accepts changes to a paused automation, so a live one is paused first.
  - An approver's edit stays live. Anyone else's edit goes back to draft.
  - Changing between a comment automation and a workflow, or changing the account, deletes the Zernio object and creates a new one.
- **Pause and delete:** owners can pause their own. Approvers can pause or delete anything. Owners can't delete a live automation.
- **Visibility:** approvers see everyone's automations; other users see only their own.
- **Secrets:** `captureSecret` and `routeToken` are never sent to the browser (`publicAutomation` removes them).
- **Activity:** shows workflow executions or comment automation logs (`listRuns`).
- **Tests:** `npm run test:automations`.

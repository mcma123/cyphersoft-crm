# Purpose

This slice owns the WhatsApp module (`/whatsapp`): bulk WhatsApp follow-ups to Leads, Deals, Contacts and Organizations sent through Zernio, like Emails > Send but with Meta-approved WhatsApp templates.

## Ownership

- Owns the WhatsApp page shell, Send, Responses, Templates, Reports and Settings sections under `src/features/whatsapp`.
- Server rules live in `convex/whatsapp.lib.ts` (pure, browser-safe), `convex/whatsappSends.ts` (recipients, preview, send engine), `convex/whatsapp.ts` (settings, opt-outs, log, webhook handling), `convex/whatsappInbox.ts` + `convex/whatsappThreads.lib.ts` (Responses chats), `convex/whatsappActions.ts` and `convex/zernio.ts` (Zernio calls, `"use node"`). See `convex/AGENTS.md` > WhatsApp.

## Local Contracts

- `src/routes/whatsapp.tsx` stays a thin binding (`validateSearch: parseWhatsAppSearch`, `component: WhatsAppPage`).
- Access: module key `whatsapp` (same profiles as `emails`). Send and Templates need `can("whatsapp", "edit")`; view-only profiles get Reports (own sends) and Settings. Server checks stay authoritative (`canEmailFromModule` per source module; settings and opt-outs need Admin or Sales Manager).
- Bulk messages are always approved templates. Free text is only sent from a Responses chat while its 24-hour reply window is open (the server checks it again). Template placeholders (`{{1}}` or named `{{first_name}}`, header, URL buttons) are mapped to CRM fields with `WHATSAPP_FIELDS`; slot order, rendering and previews come from `convex/whatsapp.lib.ts` (`templateParamSlots`, `renderTemplateParams`, `previewTemplateText`, `slotPlaceholder`, `suggestedField`; `defaultMapping` pre-maps named placeholders that match a field). Never redefine them in the UI.
- The Zernio API key never reaches the browser; templates and accounts are loaded through actions.

## Work Guidance

- `application/whatsapp-navigation.ts`: `section=send|responses|templates|reports|settings`; editors default to Send, view-only to Settings (view-only profiles also get Responses).
- `ui/whatsapp-page.tsx`: header, `status-banner.tsx` (not configured / no number / test mode), URL-driven tabs; Send stays mounted.
- `ui/use-whatsapp-send.ts` + `ui/send-panel.tsx`: the Emails > Send recipient picker (module, search, Sort/When, Leads/Deals `RecipientFilters` from the emails slice (Leads include "WhatsApp follow-up": emailed 10% leads with no demo, booking, reply or WhatsApp in 7 days, `convex/leadWhatsAppFollowUp.lib.ts`), Only mine, Select visible / all matching) over `whatsappSends.searchRecipients` / `listRecipientIds`; rows without a WhatsApp number or opted out are not selectable; cap `MAX_WHATSAPP_RECIPIENTS` (250, Meta's daily tier for new numbers). Step 2 picks an approved template, maps each slot (default: first name, your name, then custom text; URL buttons the booking link), shows a WhatsApp bubble preview for the first recipient and the `previewWhatsAppSend` counts, then calls `whatsappActions.sendWhatsAppBulk` with one request key per compose session (retries never re-send). Progress comes from `getWhatsAppSendProgress`; a stalled send offers Resume; afterwards "Create follow-up tasks" (`createWhatsAppFollowUpTasks`, task type WhatsApp).
- `ui/use-whatsapp-inbox.ts` + `ui/responses-panel.tsx`: WhatsApp > Responses, the inbox of the shared number. On the left is the chat list (`whatsappInbox.listThreads`: Mine/Unread for everyone, plus Unassigned/Everyone and a salesperson picker for managers; at most 50 summaries). On the right is the open chat (`getThread`, newest 100 messages; ticks; media shown as a link). Opening a chat calls `markThreadRead`. While the 24-hour window is open the composer sends free text (`sendChatReply`, Enter sends); once it closes, the composer offers an approved template (`sendChatTemplate`, custom slots typed inline). Managers can reassign a chat (`reassignThread`). Badges on the tab and in the sidebar come from `whatsappInbox.unreadTotal`. Everything is reactive Convex: there is no polling and no Zernio history calls. Chats clear after 7 days.
- `ui/templates-panel.tsx`: templates from Zernio (`zernio.listTemplates`) with status and a bubble preview; created and approved in Zernio, not here.
- `ui/reports-panel.tsx`: `whatsapp.listMessages` (period, status, search; counts for sent/delivered/read/replied/not sent), detail sheet with the rendered message, reply and timeline, CSV export.
- `ui/settings-panel.tsx`: connection checklist, choose number (`zernio.listAccounts` / `selectAccount`), Connect a new number (`zernio.getConnectUrl`, Meta sign-up), Turn on delivery updates (`zernio.registerWebhook`), opt-out list.

## Verification

- `npm run test:whatsapp`
- `npx tsc --noEmit`, `npx tsc --noEmit -p convex`
- `npm run build` (regenerates `src/routeTree.gen.ts` for `/whatsapp`)

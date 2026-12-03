# Purpose

This slice owns the AI assistant interface: the header "Ask AI" button, the right-hand chat drawer, the maximized `/assistant` page, the floating quick-chat pop-up, voice input, and the cards that render agent tool results (confirmations, created records, charts, guidance).

## Ownership

- Owns assistant UI state (`AssistantProvider`), chat components, tool-result cards, and the Convex adapter over `convex/ai/*`.
- Does not own agent logic, tools, permissions or model choice; those live in `convex/ai/` (see `convex/ai/AGENTS.md`).

## Local Contracts

- Chat and drawer state lives in `AssistantProvider`, mounted once in `src/routes/__root.tsx`, because every page renders its own `AppShell` (the shell remounts on navigation).
- The UI never decides what a user may do: it only hides or shows what the server returns. Every tool is permission-checked in Convex as the signed-in user.
- Tools that change data render a confirmation card; nothing changes until the user approves.
- Use `useSession()` (`src/lib/use-session.ts`) for the current user and role, not `src/lib/auth-store.ts`.

## Important files

- `ui/assistant-provider.tsx`: state above the router; Ctrl/Cmd+J; AppShell registers itself
- `ui/assistant-surfaces.tsx`: right drawer and floating quick chat (rendered in `__root.tsx`)
- `ui/assistant-page.tsx` and `src/routes/assistant.tsx`: maximized full page
- `ui/assistant-chat.tsx`: streamed messages (`useUIMessages`), input, welcome screen, open-lead context
- `ui/tool-cards.tsx`: confirmation cards (Approve/Cancel), result, error, chart and show-me cards
- `ui/assistant-chart.tsx`: single-series bar charts (brand teal #009180, validated with the dataviz palette validator)
- `ui/voice-input-button.tsx`: microphone, sent to `ai.voice.transcribe`
- `ui/highlight-target.ts`: "Show me" highlight for elements marked `data-assistant-target`
- `ui/model-picker.tsx`, `ui/ai-settings-panels.tsx`: OpenRouter model choice (Settings > AI assistant)
- `domain/format-reply.ts`: safe reply formatting (no raw HTML; CRM paths and https links only)

## Highlight targets

- Elements the assistant can point at carry `data-assistant-target="<id>"`. The ids are listed in `convex/ai/helpArticles.lib.ts` `HELP_TARGETS`.
- `tests/ai-help.test.ts` fails if a target loses its marker, so keep the attribute when restyling those buttons.

## Verification

- `npx tsc --noEmit`
- `npm run test:ai-format-reply` and `npm run test:ai-help`

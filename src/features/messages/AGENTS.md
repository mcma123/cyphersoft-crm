# Team Messages (Slack-style chat inside the CRM)

Channels, direct messages (up to 8 people), threads, reactions, files, @mentions and CRM record cards. Route `/messages?channel=<id>&thread=<messageId>`.

## Access
- Module key `messages`: every profile.
- Server check: `requireChatUser` in `convex/chat.ts` (active user).
- Visibility rules, from `convex/chat.lib.ts`:
  - **Public channels:** anyone can read and join.
  - **Private channels and DMs:** members only. Admins can archive any channel but can't read private ones.
  - **Shared record cards:** resolved at read time with the viewer's own access (`canViewChatRecord`); a record you can't see shows as restricted.

## Backend
- **`convex/chat.lib.ts`** (pure, `npm run test:chat`): names, DM keys, mention parsing, file rules, permission helpers, message grouping.
- **`convex/chat.ts`:**
  - `bootstrap` makes sure `#general` exists and joins the user.
  - Sending runs through `sendMessageAsActor`, which the AI tools reuse. It is rate limited to 30 messages a minute.
  - Unread and mention counts are computed from `chat_members.lastReadAt`.
  - Presence uses `user_presence`: a heartbeat every 60s; "online" means seen within 2 minutes.
  - Mentions and DMs schedule `mentionEmailIfUnread` 10 minutes later. It emails through `scheduleNotification` (kind `chat_mention`, preference `chatMentions`) only if the message is still unread.
- **Tables:** `chat_channels`, `chat_members`, `chat_messages`, `chat_reactions`, `user_presence`.
- **Audit:** channel create, archive, members added, and an admin removing someone else's message (`chat.*`).

## UI (`ui/`)
- **Page:** `messages-page.tsx`, with `channel-rail.tsx`, `message-feed.tsx`, `message-item.tsx`, `composer.tsx`, `thread-panel.tsx`, `channel-dialogs.tsx`.
- **App-wide pieces:** `chat-presence.tsx` is mounted in `AppShell`. It holds the heartbeat, the top-bar button with counts, and the mention pop-up.
- **Formatting:** message text goes through `format-reply.ts` `parseInline` (bold, code, safe links) plus `splitMentions`. React elements only, never HTML.
- **AI assistant:** `list_chat_channels`, `read_chat`, `send_chat_message` (needs approval) in `convex/ai/chatTools.ts`.

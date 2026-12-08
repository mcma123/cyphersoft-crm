# Conversations module

Recorded meetings and calls, each with its transcript, an AI summary, action items and a score against the sales playbook. A finished conversation is written to the linked lead's or contact's activity history once, using `logMeetingOnRecord`.

## Flow
1. **Fathom** (`convex/fathomActions.ts`). A user pastes their Fathom API key in Settings > Conversations. We create a webhook in their Fathom account pointing to `POST /fathom-webhook?c=<routeToken>`. Each user gets their own route token, because Fathom payloads don't say whose account they came from.
   - The API key is stored AES-GCM encrypted with `CALENDAR_OAUTH_ENCRYPTION_KEY`. It is only used to remove the webhook on disconnect.
2. **Webhook** (`convex/http.ts`):
   - Verify the Standard Webhooks signature (`verifyStandardWebhook` in `convex/conversations.lib.ts`).
   - Parse the body with `parseFathomMeeting`.
   - Pass it to `conversations.ingestFathomMeeting`.
3. **Ingest** (`ingestFathomMeeting`):
   - Dedupe by `(source, externalId)`.
   - Match a lead by guest email (`crm_leads.by_email`), falling back to a contact (`crm_contacts.by_email`, or the lead converted from that contact).
   - Store the transcript in `crm_conversation_transcripts`. It is kept separate so lists stay light.
   - Enqueue processing.
4. **Processing** (`convex/conversationActions.ts`):
   - Runs through `conversationPool`, a `@convex-dev/workpool` with at most 5 at once and 3 attempts.
   - Makes one `generateText` call with structured output on the company chat model (AI settings, through OpenRouter).
   - Weighted scoring is in `scorePlaybook`. When a run fails for good, `onProcessComplete` marks the conversation failed.

## Rules
- **Visibility:** admins and sales managers see every conversation; everyone else sees only their own (`canSeeAllConversations`).
- **Playbook:** one active row in `crm_sales_playbooks`. Only admins and sales managers can edit it, and each save bumps `version`. Scorecards record the playbook version they were scored against.
- **Secrets:** `fathom_connections.webhookSecret` and `encryptedApiKey` are never returned to the browser.
- **Tests:** `npm run test:conversations` (pure helpers).

## Google Meet transcripts (meetTranscripts.ts, meetTranscriptActions.ts)
- **Schedule:** a cron (every 10 min) adds a `meet_transcript_checks` row for each ended CRM-booked Google Meet. It only covers meetings where `meetAccess === "open"`, meaning the CRM created the Meet space itself; the `meetings.space.created` scope can only read those. Each row is then looked up again with backoff (10 min, doubling up to 2 h) for up to 3 days.
- **Look-up:**
  - Find the conference records with `filter=space.meeting_code = "..."`.
  - Wait until every transcript is `FILE_GENERATED`. A transcript still `ENDED` after 2 h is read anyway.
  - Read the participants and transcript entries, then call `importMeetTranscript`.
- **Result:** one Conversation per calendar event (`externalId = calendar-event:<id>`). It is linked to the event's related lead or contact, the lead behind a related deal, or the demo's lead or contact. Failing those, it is matched by guest email.
- **Automatic transcription:** only when `GOOGLE_MEET_AUTO_TRANSCRIPTS=true`. The OAuth request then adds `meetings.space.settings`, and new spaces are created with `artifactConfig.transcriptionConfig.autoTranscriptionGeneration = "ON"`. If Google refuses that setting, the space is created without it.
- **Tests:** `npm run test:meet-transcripts`.

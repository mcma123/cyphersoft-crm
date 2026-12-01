# Calendar provider integrations

The Calendar module supports per-user Google Meet and Zoom connections for standalone meetings. Provider credentials and API calls remain inside Convex; the browser only receives connection metadata, OAuth authorization URLs, and attendee join links.

## Production configuration

Set these variables on the Convex deployment:

- `CALENDAR_APP_URL`: public HTTPS origin of the CRM frontend.
- `CALENDAR_OAUTH_CALLBACK_ORIGIN`: public HTTPS origin of the Convex HTTP actions. Set this explicitly on self-hosted deployments whose system `CONVEX_SITE_URL` resolves to an internal HTTP origin.
- `CALENDAR_OAUTH_ENCRYPTION_KEY`: base64 encoding of 32 cryptographically random bytes.
- `GOOGLE_CALENDAR_CLIENT_ID` and `GOOGLE_CALENDAR_CLIENT_SECRET`.
- `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`, and `ZOOM_WEBHOOK_SECRET_TOKEN`.
- Existing `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `RESEND_TEST_MODE` settings control Zoom invitation delivery.

Do not expose these as `VITE_*` variables. OAuth tokens are encrypted with AES-256-GCM before they enter `calendar_provider_connections`.

## Provider applications

Configure a Google OAuth web application with an Internal consent screen for the company Workspace. Enable Google Calendar API access and register this exact redirect URL:

```text
<CALENDAR_OAUTH_CALLBACK_ORIGIN>/calendar-oauth/google/callback
```

Configure a user-managed Zoom General App, have the company Zoom administrator pre-approve it, and enable the granular `user:read:user`, `meeting:write:meeting`, and `meeting:delete:meeting` scopes as required Production scopes. The CRM uses Zoom's basic authorization query, which grants the required scopes configured in the app build flow. Register:

```text
<CALENDAR_OAUTH_CALLBACK_ORIGIN>/calendar-oauth/zoom/callback
```

Configure Zoom event/deauthorization delivery at:

```text
<CALENDAR_OAUTH_CALLBACK_ORIGIN>/calendar-oauth/zoom/deauthorize
```

The Zoom webhook secret token must match `ZOOM_WEBHOOK_SECRET_TOKEN`.

## Runtime behavior

- Google creates an event on the connected user's primary calendar, requests a Meet conference, and asks Google to notify attendees.
- Meeting creation defaults to Google Meet when it is connected. Organizers can disable email invitations before creation or resend them later from meeting details.
- Attendees may be active CRM users, CRM contacts or leads, or manually entered email addresses. Internal users without email receive in-app access only.
- Zoom creates the meeting under the connected user. Cyphersoft CRM sends and tracks attendee invitations through Resend.
- Join links are returned only to the organizer, selected internal attendees, legacy attendees matched by account email, and administrators. Other calendar viewers can see the event without receiving its join link.
- Provider meetings are owned by their creator. The creator or an administrator can cancel them; the provider is cancelled before the CRM record is soft-cancelled.
- Only attendee join links are stored and displayed. Zoom host `start_url` values are never persisted.
- Revoked or expired provider authorization changes the connection to `reauthorization_required` and blocks provider actions until reconnection.

## Rollout and verification

1. Configure provider applications and production Convex variables.
2. Keep `RESEND_TEST_MODE=true` and connect dedicated Google and Zoom test users.
3. Create, join, and cancel one meeting per provider. Confirm Google invitations and Resend test-recipient delivery.
4. Confirm denied OAuth, reconnection, partial invitation retry, and provider-side deletion behavior.
5. Set `RESEND_TEST_MODE=false` only after the invitation template and production sender are approved.
6. Deploy the frontend after Convex schema and functions are ready.

Run `npm run test:calendar-integrations`, `npx tsc --noEmit`, `npm run build`, `npx convex function-spec`, and `npx convex data` for release verification.

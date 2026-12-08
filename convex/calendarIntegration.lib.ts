import { ConvexError } from "convex/values";

export const conferenceProviders = ["google_meet", "zoom"] as const;
export const meetingDurationOptions = [15, 30, 45, 60, 90] as const;

export type ConferenceProvider = (typeof conferenceProviders)[number];

export function calendarOAuthRedirectUri(provider: ConferenceProvider, publicOrigin: string) {
  const origin = new URL(publicOrigin.trim());
  if (origin.protocol !== "https:" && origin.hostname !== "localhost") {
    throw new ConvexError("The calendar OAuth callback origin must use HTTPS.");
  }
  return new URL(
    provider === "google_meet"
      ? "/calendar-oauth/google/callback"
      : "/calendar-oauth/zoom/callback",
    origin,
  ).toString();
}

export type MeetingInput = {
  title: string;
  date: string;
  time: string;
  durationMinutes: number;
  conferenceProvider?: ConferenceProvider;
  attendeeEmails: string[];
  attendeeUserIds?: string[];
  sendInvitations?: boolean;
  attendeeLabel?: string;
  locationMode?: string;
  notes?: string;
  requestKey: string;
};

export function normalizeMeetingTitle(value: string) {
  const title = value.replace(/[\r\n]+/g, " ").trim();
  if (!title) throw new ConvexError("Meeting title is required.");
  if (title.length > 200) throw new ConvexError("Meeting title must be 200 characters or fewer.");
  return title;
}

export function normalizeMeetingNotes(value?: string) {
  const notes = value?.trim() ?? "";
  if (notes.length > 5_000)
    throw new ConvexError("Meeting notes must be 5,000 characters or fewer.");
  return notes;
}

export function normalizeOptionalAttendeeEmail(value?: string | null) {
  const email = value?.trim().toLowerCase() ?? "";
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return null;
  }
  return email;
}

export function normalizeAttendeeEmails(values: readonly string[]) {
  if (values.length > 50) throw new ConvexError("A meeting can have at most 50 attendees.");
  const emails = Array.from(
    new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean)),
  );
  for (const email of emails) {
    if (!normalizeOptionalAttendeeEmail(email)) {
      throw new ConvexError(`Invalid attendee email: ${email}`);
    }
  }
  return emails;
}

export function excludeProviderAccountEmail(
  values: readonly string[],
  providerAccountEmail?: string | null,
) {
  const emails = normalizeAttendeeEmails(values);
  const providerEmail = normalizeOptionalAttendeeEmail(providerAccountEmail);
  return providerEmail ? emails.filter((email) => email !== providerEmail) : emails;
}

export function normalizeMeetingDuration(value: number) {
  if (!meetingDurationOptions.includes(value as (typeof meetingDurationOptions)[number])) {
    throw new ConvexError("Meeting duration must be 15, 30, 45, 60, or 90 minutes.");
  }
  return value;
}

export function normalizeRequestKey(value: string) {
  const key = value.trim();
  if (!/^[a-zA-Z0-9_-]{8,120}$/.test(key)) {
    throw new ConvexError("Meeting request key is invalid.");
  }
  return key;
}

export function normalizeMeetingInput(input: MeetingInput) {
  const attendeeUserIds = Array.from(
    new Set((input.attendeeUserIds ?? []).map((value) => value.trim()).filter(Boolean)),
  );
  if (attendeeUserIds.length > 50) {
    throw new ConvexError("A meeting can have at most 50 internal attendees.");
  }
  return {
    ...input,
    title: normalizeMeetingTitle(input.title),
    durationMinutes: normalizeMeetingDuration(input.durationMinutes),
    attendeeEmails: normalizeAttendeeEmails(input.attendeeEmails),
    attendeeUserIds,
    sendInvitations: input.sendInvitations ?? true,
    attendeeLabel: input.attendeeLabel?.trim() ?? "",
    notes: normalizeMeetingNotes(input.notes),
    requestKey: normalizeRequestKey(input.requestKey),
  };
}

export function googleInvitationMode(sendInvitations: boolean, attendeeCount: number) {
  return sendInvitations && attendeeCount > 0 ? "all" : "none";
}

export function canAccessMeetingLink(input: {
  hasConferenceProvider: boolean;
  viewerUserId: string;
  viewerEmail?: string;
  viewerIsAdministrator: boolean;
  createdByUserId: string;
  attendeeUserIds?: readonly string[];
  attendeeEmails?: readonly string[];
}) {
  if (!input.hasConferenceProvider) return false;
  if (input.viewerIsAdministrator || input.createdByUserId === input.viewerUserId) return true;
  if (input.attendeeUserIds?.includes(input.viewerUserId)) return true;
  const email = input.viewerEmail?.trim().toLowerCase();
  return Boolean(
    email &&
    input.attendeeEmails?.some((attendeeEmail) => attendeeEmail.trim().toLowerCase() === email),
  );
}

export function endAtForDuration(startAt: string, durationMinutes: number) {
  return new Date(new Date(startAt).getTime() + durationMinutes * 60_000).toISOString();
}

export function googleCalendarEventPayload(input: {
  title: string;
  notes: string;
  startAt: string;
  endAt: string;
  timeZone: string;
  attendeeEmails: string[];
  requestKey: string;
  // Booking-link meetings let the booker add colleagues to the event.
  guestsCanInviteOthers?: boolean;
  // An Open Meet space the CRM created through the Meet REST API (createOpenMeetSpace). When given,
  // the event uses it instead of asking Calendar for a new Meet link, which would be "Ask to join"
  // and can never be opened later: the Meet API refuses to edit Calendar-created spaces.
  meetSpace?: { meetingCode: string; meetingUri: string } | null;
}) {
  return {
    ...(input.guestsCanInviteOthers ? { guestsCanInviteOthers: true, guestsCanSeeOtherGuests: true } : {}),
    summary: input.title,
    description: input.notes,
    start: { dateTime: input.startAt, timeZone: input.timeZone },
    end: { dateTime: input.endAt, timeZone: input.timeZone },
    attendees: input.attendeeEmails.map((email) => ({ email })),
    conferenceData: input.meetSpace
      ? {
          conferenceId: input.meetSpace.meetingCode,
          conferenceSolution: { key: { type: "hangoutsMeet" } },
          entryPoints: [
            {
              entryPointType: "video",
              uri: input.meetSpace.meetingUri,
              label: input.meetSpace.meetingUri.replace(/^https?:\/\//, ""),
            },
          ],
        }
      : {
          createRequest: {
            requestId: input.requestKey,
            conferenceSolutionKey: { type: "hangoutsMeet" },
          },
        },
    reminders: { useDefault: true },
  };
}

export function zoomMeetingPayload(input: {
  title: string;
  notes: string;
  startAt: string;
  durationMinutes: number;
}) {
  return {
    topic: input.title,
    type: 2,
    start_time: input.startAt,
    duration: input.durationMinutes,
    agenda: input.notes,
    settings: { join_before_host: false, waiting_room: true },
  };
}

export function invitationStatusFor(sent: number, failed: number) {
  if (failed === 0) return sent > 0 ? ("sent" as const) : ("not_applicable" as const);
  return sent > 0 ? ("partial" as const) : ("failed" as const);
}

/** Google Calendar location text for a meeting without a video link. */
export function googleMirrorLocation(locationMode: string | null | undefined) {
  if (locationMode === "Onsite") return "In person";
  if (locationMode === "Phone") return "Phone call";
  return "";
}

/**
 * A Google Calendar event for a CRM meeting without a video link (no conferenceData, so Google
 * adds no Meet link). Placed on the organizer's calendar by calendarIntegrations.mirrorMeetingToGoogle.
 */
export function googleMirrorEventPayload(input: {
  title: string;
  notes: string;
  startAt: string;
  endAt: string;
  timeZone: string;
  attendeeEmails: string[];
  locationMode?: string | null;
}) {
  const location = googleMirrorLocation(input.locationMode);
  return {
    summary: input.title,
    description: input.notes,
    ...(location ? { location } : {}),
    start: { dateTime: input.startAt, timeZone: input.timeZone },
    end: { dateTime: input.endAt, timeZone: input.timeZone },
    attendees: input.attendeeEmails.map((email) => ({ email })),
    reminders: { useDefault: true },
  };
}

/**
 * The Google Calendar event behind a CRM meeting: the Meet event (providerEventId) or the copy of a
 * meeting without a video link (googleEventId). Null when the meeting is not on Google Calendar.
 */
export function googleEventRef(event: {
  conferenceProvider?: string | null;
  providerEventId?: string | null;
  providerCalendarId?: string | null;
  googleEventId?: string | null;
}) {
  if (event.conferenceProvider === "google_meet" && event.providerEventId) {
    return { eventId: event.providerEventId, calendarId: event.providerCalendarId || "primary", mirror: false };
  }
  if (!event.conferenceProvider && event.googleEventId) {
    return { eventId: event.googleEventId, calendarId: "primary", mirror: true };
  }
  return null;
}

export function meetingEmailContent(input: {
  provider: ConferenceProvider;
  title: string;
  ownerName: string;
  startAt: string;
  joinUrl: string;
  timeZone: string;
  notes?: string;
  cancelled?: boolean;
  fallback?: boolean;
  // The meeting moved (calendarIntegrations.rescheduleMeeting): the email gives the new time.
  rescheduled?: boolean;
}) {
  const providerName = input.provider === "google_meet" ? "Google Meet" : "Zoom";
  const date = new Date(input.startAt).toLocaleString("en-ZA", {
    timeZone: input.timeZone,
    dateStyle: "full",
    timeStyle: "short",
  });
  const subject = input.cancelled
    ? `Cancelled: ${input.title}`
    : input.rescheduled
      ? `Updated time: ${input.title}`
      : input.fallback
      ? `${providerName} link: ${input.title}`
      : `Meeting invitation: ${input.title}`;
  const introduction = input.rescheduled
    ? `<p>This meeting has moved to a new time.</p>`
    : input.fallback
      ? `<p>Here is the meeting link in case the calendar invitation did not arrive.</p>`
      : "";
  const notes = input.notes?.trim();
  const action = input.cancelled
    ? "<p>This meeting has been cancelled.</p>"
    : `<p><a href="${escapeCalendarHtml(input.joinUrl)}">Join ${providerName}</a></p>`;
  const text = input.cancelled
    ? `${input.title}\n${date}\nThis meeting has been cancelled.`
    : `${input.title}${input.rescheduled ? " (new time)" : ""}\n${date}\nOrganized by ${input.ownerName}${notes ? `\n\n${notes}` : ""}\n\nJoin ${providerName}: ${input.joinUrl}`;
  return {
    subject,
    text,
    html: `<!doctype html><html><body><h2>${escapeCalendarHtml(input.title)}</h2>${introduction}<p>${escapeCalendarHtml(date)}</p><p>Organized by ${escapeCalendarHtml(input.ownerName)}</p>${notes ? `<p>${escapeCalendarHtml(notes)}</p>` : ""}${action}</body></html>`,
  };
}

// calendar.freebusy lets public booking links (bookingLinks.ts) skip busy times; connections made
// before it was added must reconnect once to become booking-ready.
export const GOOGLE_FREEBUSY_SCOPE = "https://www.googleapis.com/auth/calendar.freebusy";
// meetings.space.created lets the CRM create each Meet link itself with access "Open", so guests join
// without being let in by the organizer (createOpenMeetSpace in calendarIntegrations.ts). Opening a
// link afterwards is impossible: the Meet API refuses (HTTP 403) to edit spaces Google Calendar made.
export const GOOGLE_MEET_CREATE_SCOPE = "https://www.googleapis.com/auth/meetings.space.created";
export const GOOGLE_CALENDAR_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events.owned",
  GOOGLE_FREEBUSY_SCOPE,
  GOOGLE_MEET_CREATE_SCOPE,
] as const;

// meetings.space.settings (non-sensitive) lets the CRM switch on automatic transcription when it creates
// a Meet space, so CRM-booked meetings are transcribed without anyone pressing "Transcribe". It is only
// requested when GOOGLE_MEET_AUTO_TRANSCRIPTS is "true" (add the scope to the Google Cloud consent
// screen first); without it, meetings are still transcribed if someone turns transcripts on in Meet.
export const GOOGLE_MEET_SETTINGS_SCOPE = "https://www.googleapis.com/auth/meetings.space.settings";

/** Whether new Meet spaces from this connection can be created with automatic transcription on. */
export function canAutoTranscribeMeet(
  connection: { provider: string; status: string; scopes: readonly string[] } | null | undefined,
) {
  return Boolean(canOpenMeetAccess(connection) && connection?.scopes.includes(GOOGLE_MEET_SETTINGS_SCOPE));
}

/** Whether this Google connection may create Open Meet links (permission granted on a reconnect). */
export function canOpenMeetAccess(
  connection: { provider: string; status: string; scopes: readonly string[] } | null | undefined,
) {
  return Boolean(
    connection &&
      connection.provider === "google_meet" &&
      connection.status === "connected" &&
      connection.scopes.includes(GOOGLE_MEET_CREATE_SCOPE),
  );
}

export function isBookingReadyConnection(
  connection: { provider: string; status: string; scopes: readonly string[] } | null | undefined,
) {
  return Boolean(
    connection &&
      connection.provider === "google_meet" &&
      connection.status === "connected" &&
      connection.scopes.includes(GOOGLE_FREEBUSY_SCOPE),
  );
}

export function googleAuthorizationUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  /** Also ask for meetings.space.settings (automatic Meet transcripts). */
  meetAutoTranscripts?: boolean;
}) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set(
    "scope",
    [...GOOGLE_CALENDAR_SCOPES, ...(input.meetAutoTranscripts ? [GOOGLE_MEET_SETTINGS_SCOPE] : [])].join(" "),
  );
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", input.state);
  return url.toString();
}

export function zoomAuthorizationUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
}) {
  const url = new URL("https://zoom.us/oauth/authorize");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", input.state);
  return url.toString();
}

export function safeProviderError(status: number, body: unknown, provider: string) {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  // Google APIs nest the reason: { error: { code, message, status } }.
  const nested =
    record.error && typeof record.error === "object" ? (record.error as Record<string, unknown>) : {};
  const message =
    typeof record.message === "string"
      ? record.message
      : typeof nested.message === "string" && nested.message
        ? `${provider} returned HTTP ${status}: ${nested.message}`
        : `${provider} returned HTTP ${status}.`;
  return message.replace(/[\r\n]+/g, " ").slice(0, 500);
}

export function escapeCalendarHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Meeting-link emails (Zoom invitations, resends, cancellations) are sent from the meeting
// creator's own address on the verified sending domain: their Emails > Settings sender first,
// then their Zoom/Google account or CRM login email when it is on that domain.
export function meetingSenderEmail(
  candidates: {
    settingsEmail?: string | null;
    providerEmail?: string | null;
    loginEmail?: string | null;
  },
  sendingDomain: string,
) {
  const domain = sendingDomain.trim().toLowerCase();
  for (const value of [candidates.settingsEmail, candidates.providerEmail, candidates.loginEmail]) {
    const email = value?.trim().toLowerCase() ?? "";
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.endsWith(`@${domain}`)) return email;
  }
  return null;
}

/**
 * Calendar display time. Provider meetings and demos store UTC instants ("…Z" or "±HH:MM"); manual
 * events store local wall time ("YYYY-MM-DDTHH:mm"). The Calendar UI reads the wall time from the
 * string, so instants are converted to the workspace time zone; zone-less values pass through.
 */
export function toWorkspaceWallTime(value: string, timeZone: string) {
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(value)) return value;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(time));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

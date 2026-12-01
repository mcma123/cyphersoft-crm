import assert from "node:assert/strict";
import test from "node:test";
import {
  toWorkspaceWallTime,
  canAccessMeetingLink,
  calendarOAuthRedirectUri,
  endAtForDuration,
  excludeProviderAccountEmail,
  googleAuthorizationUrl,
  googleCalendarEventPayload,
  googleEventRef,
  googleInvitationMode,
  googleMirrorEventPayload,
  invitationStatusFor,
  meetingEmailContent,
  meetingSenderEmail,
  normalizeAttendeeEmails,
  normalizeMeetingDuration,
  normalizeMeetingInput,
  normalizeOptionalAttendeeEmail,
  zoomAuthorizationUrl,
  zoomMeetingPayload,
} from "../convex/calendarIntegration.lib.ts";

test("builds OAuth callbacks from the externally reachable HTTPS origin", () => {
  assert.equal(
    calendarOAuthRedirectUri("google_meet", "https://backend.example.com"),
    "https://backend.example.com/calendar-oauth/google/callback",
  );
  assert.equal(
    calendarOAuthRedirectUri("zoom", "https://backend.example.com/"),
    "https://backend.example.com/calendar-oauth/zoom/callback",
  );
  assert.throws(
    () => calendarOAuthRedirectUri("google_meet", "http://backend.example.com"),
    /must use HTTPS/,
  );
});

test("normalizes and deduplicates attendee emails", () => {
  assert.deepEqual(
    normalizeAttendeeEmails([" Person@Example.com ", "person@example.com", "two@example.com"]),
    ["person@example.com", "two@example.com"],
  );
  assert.throws(() => normalizeAttendeeEmails(["invalid"]), /Invalid attendee email/);
});

test("treats malformed internal attendee emails as in-app-only recipients", () => {
  assert.equal(normalizeOptionalAttendeeEmail(" Barry@Example.com "), "barry@example.com");
  assert.equal(normalizeOptionalAttendeeEmail("barry"), null);
  assert.equal(normalizeOptionalAttendeeEmail(""), null);
  assert.equal(normalizeOptionalAttendeeEmail(undefined), null);
});

test("excludes the connected provider account from invitation recipients", () => {
  assert.deepEqual(
    excludeProviderAccountEmail(
      ["organizer@example.com", "Guest@Example.com", "guest@example.com"],
      "ORGANIZER@example.com",
    ),
    ["guest@example.com"],
  );
});

test("accepts only supported meeting durations", () => {
  assert.equal(normalizeMeetingDuration(30), 30);
  assert.throws(() => normalizeMeetingDuration(25), /15, 30, 45, 60, or 90/);
});

test("normalizes meeting input and validates request keys", () => {
  const result = normalizeMeetingInput({
    title: "  Weekly\nReview  ",
    date: "2026-10-01",
    time: "10:00",
    durationMinutes: 45,
    attendeeEmails: ["ATTENDEE@example.com"],
    requestKey: "request_12345",
  });
  assert.equal(result.title, "Weekly Review");
  assert.deepEqual(result.attendeeEmails, ["attendee@example.com"]);
  assert.deepEqual(result.attendeeUserIds, []);
  assert.equal(result.sendInvitations, true);
  assert.throws(
    () => normalizeMeetingInput({ ...result, requestKey: "bad" }),
    /request key is invalid/,
  );
});

test("only asks Google to notify attendees when invitations are enabled", () => {
  assert.equal(googleInvitationMode(true, 2), "all");
  assert.equal(googleInvitationMode(false, 2), "none");
  assert.equal(googleInvitationMode(true, 0), "none");
});

test("limits meeting links to organizers, invitees, and administrators", () => {
  const meeting = {
    hasConferenceProvider: true,
    createdByUserId: "organizer",
    attendeeUserIds: ["invitee"],
    attendeeEmails: ["legacy@example.com"],
  };
  assert.equal(
    canAccessMeetingLink({
      ...meeting,
      viewerUserId: "organizer",
      viewerIsAdministrator: false,
    }),
    true,
  );
  assert.equal(
    canAccessMeetingLink({
      ...meeting,
      viewerUserId: "invitee",
      viewerIsAdministrator: false,
    }),
    true,
  );
  assert.equal(
    canAccessMeetingLink({
      ...meeting,
      viewerUserId: "legacy",
      viewerEmail: "LEGACY@example.com",
      viewerIsAdministrator: false,
    }),
    true,
  );
  assert.equal(
    canAccessMeetingLink({
      ...meeting,
      viewerUserId: "other",
      viewerIsAdministrator: false,
    }),
    false,
  );
  assert.equal(
    canAccessMeetingLink({
      ...meeting,
      viewerUserId: "admin",
      viewerIsAdministrator: true,
    }),
    true,
  );
});

test("calculates the provider end time from duration", () => {
  assert.equal(endAtForDuration("2026-10-01T08:00:00.000Z", 45), "2026-10-01T08:45:00.000Z");
});

test("builds Google OAuth for offline owned-event access", () => {
  const url = new URL(
    googleAuthorizationUrl({
      clientId: "google-client",
      redirectUri: "https://backend.example.com/calendar-oauth/google/callback",
      state: "state-value",
    }),
  );
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("prompt"), "consent");
  assert.match(url.searchParams.get("scope") ?? "", /calendar\.events\.owned/);
  assert.equal(url.searchParams.get("state"), "state-value");
});

test("builds Zoom OAuth with the exact callback and state", () => {
  const url = new URL(
    zoomAuthorizationUrl({
      clientId: "zoom-client",
      redirectUri: "https://backend.example.com/calendar-oauth/zoom/callback",
      state: "zoom-state",
    }),
  );
  assert.equal(url.origin, "https://zoom.us");
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "https://backend.example.com/calendar-oauth/zoom/callback",
  );
  assert.equal(url.searchParams.has("scope"), false);
  assert.equal(url.searchParams.has("include_granted_scopes"), false);
  assert.equal(url.searchParams.get("state"), "zoom-state");
});

test("builds Google Meet and Zoom provider payloads", () => {
  const google = googleCalendarEventPayload({
    title: "School review",
    notes: "Agenda",
    startAt: "2026-10-01T08:00:00.000Z",
    endAt: "2026-10-01T08:30:00.000Z",
    timeZone: "Africa/Johannesburg",
    attendeeEmails: ["guest@example.com"],
    requestKey: "request-12345",
  });
  assert.equal(google.conferenceData.createRequest.conferenceSolutionKey.type, "hangoutsMeet");
  assert.deepEqual(google.attendees, [{ email: "guest@example.com" }]);

  const zoom = zoomMeetingPayload({
    title: "School review",
    notes: "Agenda",
    startAt: "2026-10-01T08:00:00.000Z",
    durationMinutes: 30,
  });
  assert.equal(zoom.type, 2);
  assert.equal(zoom.settings.waiting_room, true);
  assert.equal(zoom.duration, 30);
});

test("summarizes invitation delivery outcomes", () => {
  assert.equal(invitationStatusFor(0, 0), "not_applicable");
  assert.equal(invitationStatusFor(2, 0), "sent");
  assert.equal(invitationStatusFor(1, 1), "partial");
  assert.equal(invitationStatusFor(0, 2), "failed");
});

test("builds provider-specific fallback meeting emails", () => {
  const google = meetingEmailContent({
    provider: "google_meet",
    title: "School <review>",
    ownerName: "Julie",
    startAt: "2026-10-01T08:00:00.000Z",
    joinUrl: "https://meet.google.com/example",
    timeZone: "Africa/Johannesburg",
    notes: "Review & questions",
    fallback: true,
  });
  assert.equal(google.subject, "Google Meet link: School <review>");
  assert.match(google.text, /Join Google Meet: https:\/\/meet\.google\.com\/example/);
  assert.match(google.html, /in case the calendar invitation did not arrive/);
  assert.match(google.html, /School &lt;review&gt;/);
  assert.match(google.html, /Review &amp; questions/);

  const zoom = meetingEmailContent({
    provider: "zoom",
    title: "Weekly review",
    ownerName: "Julie",
    startAt: "2026-10-01T08:00:00.000Z",
    joinUrl: "https://zoom.us/j/example",
    timeZone: "Africa/Johannesburg",
  });
  assert.equal(zoom.subject, "Meeting invitation: Weekly review");
  assert.match(zoom.html, /Join Zoom/);
});

test("meeting emails are sent from the creator's own address on the sending domain", () => {
  const domain = "supportyourschool.co.za";
  assert.equal(
    meetingSenderEmail(
      { settingsEmail: "Mcmarsh@SupportYourSchool.co.za", providerEmail: "other@supportyourschool.co.za" },
      domain,
    ),
    "mcmarsh@supportyourschool.co.za",
  );
  assert.equal(
    meetingSenderEmail({ settingsEmail: null, providerEmail: "mcmarsh@supportyourschool.co.za" }, domain),
    "mcmarsh@supportyourschool.co.za",
  );
  assert.equal(
    meetingSenderEmail({ providerEmail: "someone@gmail.com", loginEmail: "tino@supportyourschool.co.za" }, domain),
    "tino@supportyourschool.co.za",
  );
  assert.equal(meetingSenderEmail({ providerEmail: "someone@gmail.com", loginEmail: "x@cyphersoftai.com" }, domain), null);
  assert.equal(meetingSenderEmail({ loginEmail: "evil@notsupportyourschool.co.za" }, domain), null);
});

test("calendar shows UTC meeting times in the workspace time zone and leaves local times alone", () => {
  const zone = "Africa/Johannesburg";
  assert.equal(toWorkspaceWallTime("2026-10-19T14:00:00.000Z", zone), "2026-10-19T16:00");
  assert.equal(toWorkspaceWallTime("2026-10-19T23:30:00.000Z", zone), "2026-10-20T01:30");
  assert.equal(toWorkspaceWallTime("2026-10-19T16:00:00+02:00", zone), "2026-10-19T16:00");
  assert.equal(toWorkspaceWallTime("2026-10-19T16:00", zone), "2026-10-19T16:00");
});

test("Google Meet links are created Open once the Meet create permission is granted", async () => {
  const { GOOGLE_CALENDAR_SCOPES, GOOGLE_MEET_CREATE_SCOPE, canOpenMeetAccess } =
    await import("../convex/calendarIntegration.lib.ts");
  assert.ok((GOOGLE_CALENDAR_SCOPES as readonly string[]).includes(GOOGLE_MEET_CREATE_SCOPE));
  assert.equal(canOpenMeetAccess({ provider: "google_meet", status: "connected", scopes: [GOOGLE_MEET_CREATE_SCOPE] }), true);
  // The old settings permission can't open Calendar-made links (Google answers 403), so it doesn't count.
  assert.equal(
    canOpenMeetAccess({
      provider: "google_meet",
      status: "connected",
      scopes: ["https://www.googleapis.com/auth/meetings.space.settings"],
    }),
    false,
  );
  assert.equal(
    canOpenMeetAccess({ provider: "google_meet", status: "reauthorization_required", scopes: [GOOGLE_MEET_CREATE_SCOPE] }),
    false,
  );
  assert.equal(canOpenMeetAccess(null), false);
});

test("Google events attach the CRM's Open Meet space instead of asking Calendar for a link", () => {
  const event = googleCalendarEventPayload({
    title: "Info session",
    notes: "",
    startAt: "2026-11-24T07:00:00.000Z",
    endAt: "2026-11-24T08:00:00.000Z",
    timeZone: "Africa/Johannesburg",
    attendeeEmails: [],
    requestKey: "request-open",
    meetSpace: { meetingCode: "abc-defg-hij", meetingUri: "https://meet.google.com/abc-defg-hij" },
  });
  assert.equal("createRequest" in event.conferenceData, false);
  assert.deepEqual(event.conferenceData, {
    conferenceId: "abc-defg-hij",
    conferenceSolution: { key: { type: "hangoutsMeet" } },
    entryPoints: [
      { entryPointType: "video", uri: "https://meet.google.com/abc-defg-hij", label: "meet.google.com/abc-defg-hij" },
    ],
  });
});

test("Google API errors keep Google's reason instead of a bare status", async () => {
  const { safeProviderError } = await import("../convex/calendarIntegration.lib.ts");
  assert.equal(
    safeProviderError(403, { error: { code: 403, message: "The caller does not have permission", status: "PERMISSION_DENIED" } }, "Google Meet"),
    "Google Meet returned HTTP 403: The caller does not have permission",
  );
  assert.equal(safeProviderError(500, {}, "Google Meet"), "Google Meet returned HTTP 500.");
  assert.equal(safeProviderError(400, { message: "Bad" }, "Zoom"), "Bad");
});

test("meetings without a video link go to Google Calendar without a Meet link", () => {
  const payload = googleMirrorEventPayload({
    title: "Meeting with Ruimsig Academy",
    notes: "Bring brochures",
    startAt: "2026-11-27T07:15:00.000Z",
    endAt: "2026-11-27T08:15:00.000Z",
    timeZone: "Africa/Johannesburg",
    attendeeEmails: ["principal@school.example"],
    locationMode: "Onsite",
  });
  assert.equal("conferenceData" in payload, false);
  assert.equal(payload.location, "In person");
  assert.deepEqual(payload.attendees, [{ email: "principal@school.example" }]);
  assert.equal(payload.start.timeZone, "Africa/Johannesburg");
  assert.equal(
    "location" in googleMirrorEventPayload({ ...payload, notes: "", startAt: "a", endAt: "b", timeZone: "UTC", attendeeEmails: [], title: "x", locationMode: "Unspecified" }),
    false,
  );
});

test("googleEventRef finds the Google event behind a meeting", () => {
  assert.deepEqual(
    googleEventRef({ conferenceProvider: "google_meet", providerEventId: "g1", providerCalendarId: null }),
    { eventId: "g1", calendarId: "primary", mirror: false },
  );
  assert.deepEqual(googleEventRef({ conferenceProvider: null, googleEventId: "m1" }), {
    eventId: "m1",
    calendarId: "primary",
    mirror: true,
  });
  assert.equal(googleEventRef({ conferenceProvider: "zoom", providerEventId: "z" }), null);
  assert.equal(googleEventRef({}), null);
});

test("a moved meeting's email says it has a new time", () => {
  const content = meetingEmailContent({
    provider: "zoom",
    title: "Demo",
    ownerName: "Tubs",
    startAt: "2026-12-01T08:00:00.000Z",
    joinUrl: "https://zoom.us/j/1",
    timeZone: "Africa/Johannesburg",
    rescheduled: true,
  });
  assert.equal(content.subject, "Updated time: Demo");
  assert.match(content.html, /moved to a new time/);
});

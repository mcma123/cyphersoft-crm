// STANDARD: every email with a meeting join link attaches an invite.ics (convex/AGENTS.md).
import assert from "node:assert/strict";
import test from "node:test";
import { meetingInviteAttachment, meetingInviteUid } from "../convex/bookingSlots.lib.ts";
import { INVITE_ATTACHED_TEXT, calendarLinks, withCalendarLinks } from "../convex/addToCalendar.lib.ts";

const domain = "cyphersoft.co.za";

test("a Google Meet meeting's invite uses Google's own UID, so it merges with Google's invitation", () => {
  assert.equal(
    meetingInviteUid({ calendarEventId: "n17c", conferenceProvider: "google_meet", providerEventId: "g20d4c" }, domain),
    "g20d4c@google.com",
  );
});

test("other meetings share one CRM UID per meeting", () => {
  assert.equal(meetingInviteUid({ calendarEventId: "n17c", conferenceProvider: "zoom" }, domain), "crm-n17c@cyphersoft.co.za");
  assert.equal(
    meetingInviteUid({ calendarEventId: "n17c", conferenceProvider: "google_meet" }, domain),
    "crm-n17c@cyphersoft.co.za",
  );
  assert.equal(meetingInviteUid({ demoId: "n979" }, domain), "crm-demo-n979@cyphersoft.co.za");
  assert.equal(meetingInviteUid({ bookingLinkId: "tn73" }, domain), "booking-tn73@cyphersoft.co.za");
  assert.equal(meetingInviteUid({ calendarEventId: "demo:n979" }, domain), "crm-demo-n979@cyphersoft.co.za");
});

test("the CRM UID uses the company's own sender domain", () => {
  assert.equal(meetingInviteUid({ calendarEventId: "n17c" }, "acme.example"), "crm-n17c@acme.example");
  assert.equal(meetingInviteUid({ bookingLinkId: "tn73" }, "acme.example"), "booking-tn73@acme.example");
});

test("the invite.ics attachment carries the join link and defaults to a 60-minute meeting", () => {
  const invite = meetingInviteAttachment({
    uid: "g20d4c@google.com",
    startAt: "2026-11-11T12:00:00.000Z",
    title: "Eastern Hills Academy demo",
    joinUrl: "https://meet.google.com/fii-bcxt-hdc",
    organizerName: "Tubs",
    organizerEmail: "nthabiseng@cyphersoft.co.za",
    attendeeEmail: "lead@example.com",
    now: "2026-11-11T08:00:00.000Z",
  });
  assert.equal(invite.filename, "invite.ics");
  assert.equal(invite.contentType, "text/calendar; method=REQUEST");
  assert.match(invite.content, /^BEGIN:VCALENDAR\r\n/);
  assert.match(invite.content, /UID:g20d4c@google.com/);
  assert.match(invite.content, /DTSTART:20261111T120000Z\r\nDTEND:20261111T130000Z/);
  assert.match(invite.content, /URL:https:\/\/meet.google.com\/fii-bcxt-hdc/);
  assert.match(invite.content, /ATTENDEE;CN=lead@example.com;.*:mailto:lead@example.com/);
});

test("the email says the invite is attached when asked to", () => {
  const links = calendarLinks({ title: "Demo", startAt: "2026-11-11T12:00:00.000Z" });
  const base = { subject: "s", text: "Hi", html: "<div>Hi</div>" };
  const withNote = withCalendarLinks(base, links, { inviteAttached: true });
  assert.ok(withNote.text.endsWith(INVITE_ATTACHED_TEXT));
  assert.match(withNote.html, /invite\.ics\) is attached/);
  assert.match(withNote.html, /<\/p><\/div>$/);
  const without = withCalendarLinks(base, links);
  assert.ok(!without.text.includes("invite.ics"));
});

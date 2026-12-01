import assert from "node:assert/strict";
import test from "node:test";
import {
  addedToMeetingEmail,
  addedToMeetingSourceRef,
  canManageMeetingAttendees,
  diffAttendees,
  googleAttendeeEmails,
  googleInstant,
  mapGoogleAttendees,
  nextAttendeeLabel,
  sameSet,
  splitTeamEmails,
} from "../convex/meetingAttendees.lib.ts";

test("typed emails of team members become those team members; others stay outside guests", () => {
  const users = new Map([
    ["barry@cyphersoft.co.za", "user-barry"],
    ["mcmarsh@cyphersoft.co.za", "user-mcmarsh"],
  ]);
  assert.deepEqual(
    splitTeamEmails(
      ["Barry@Cyphersoft.co.za", "mcmarsh.fif@gmail.com", "mcmarsh@cyphersoft.co.za", "MCMARSH.fif@gmail.com", "bad"],
      users,
      ["user-julie", "user-barry"],
    ),
    { userIds: ["user-julie", "user-barry", "user-mcmarsh"], emails: ["mcmarsh.fif@gmail.com"] },
  );
});
import { selectUpcomingMeetings } from "../convex/meetingReminders.lib.ts";

test("organizer, owner, demo salesperson, sales managers and admins can change people", () => {
  const base = { createdByUserId: "creator", ownerUserId: "owner", demoSalespersonUserId: "rep" };
  for (const viewerUserId of ["creator", "owner", "rep"]) {
    assert.equal(canManageMeetingAttendees({ ...base, viewerUserId, viewerProfileKey: "sales_only" }), true);
  }
  assert.equal(canManageMeetingAttendees({ ...base, viewerUserId: "x", viewerProfileKey: "sales_manager" }), true);
  assert.equal(canManageMeetingAttendees({ ...base, viewerUserId: "x", viewerProfileKey: "admin" }), true);
  assert.equal(canManageMeetingAttendees({ ...base, viewerUserId: "x", viewerProfileKey: "sales_only" }), false);
  assert.equal(
    canManageMeetingAttendees({ viewerUserId: "x", viewerProfileKey: "sales_only", ownerUserId: null }),
    false,
  );
});

test("diffs added and removed team members and emails case-insensitively", () => {
  const diff = diffAttendees(
    { userIds: ["a", "b"], emails: ["Client@Organization.co.za", "old@x.com"] },
    { userIds: ["b", "c"], emails: ["client@organization.co.za", "new@x.com"] },
  );
  assert.deepEqual(diff, {
    addedUserIds: ["c"],
    removedUserIds: ["a"],
    addedEmails: ["new@x.com"],
    removedEmails: ["old@x.com"],
  });
});

test("keeps the existing attendee label and only adds or removes names", () => {
  assert.equal(nextAttendeeLabel("Mrs Smith", ["Barry", "Julie"], []), "Mrs Smith, Barry, Julie");
  assert.equal(nextAttendeeLabel("Mrs Smith, Barry, Julie", ["barry"], ["Julie"]), "Mrs Smith, Barry");
  assert.equal(nextAttendeeLabel("", [], []), "");
});

test("Google attendee list leaves out the organizer and duplicates", () => {
  assert.deepEqual(
    googleAttendeeEmails(["Barry@ACME.co.za", "barry@acme.co.za", "me@acme.co.za", "bad"], "ME@acme.co.za"),
    ["barry@acme.co.za"],
  );
});

test("maps Google guests to team members and outside emails", () => {
  const users = new Map([
    ["barry@acme.co.za", "user-barry"],
    ["julie.sales@acme.co.za", "user-julie"],
  ]);
  const mapped = mapGoogleAttendees(
    [
      { email: "organizer@acme.co.za", organizer: true, self: true },
      { email: "Barry@acme.co.za" },
      { email: "julie.sales@acme.co.za" },
      { email: "principal@organization.co.za" },
      { email: "room@resource.calendar.google.com", resource: true },
    ],
    users,
    "organizer@acme.co.za",
  );
  assert.deepEqual(mapped.userIds, ["user-barry", "user-julie"]);
  assert.deepEqual(mapped.emails, ["barry@acme.co.za", "julie.sales@acme.co.za", "principal@organization.co.za"]);
  assert.equal(sameSet(mapped.emails, ["PRINCIPAL@organization.co.za", "barry@acme.co.za", "julie.sales@acme.co.za"]), true);
  assert.equal(sameSet(["a"], ["a", "b"]), false);
});

test("converts Google times to UTC instants and ignores all-day dates", () => {
  assert.equal(googleInstant({ dateTime: "2026-11-10T10:00:00+02:00" }), "2026-11-10T08:00:00.000Z");
  assert.equal(googleInstant({ date: "2026-11-10" }), null);
  assert.equal(googleInstant(undefined), null);
});

test("added-to-meeting email names the meeting, time, join link and CRM link", () => {
  const email = addedToMeetingEmail({
    recipientName: "Barry Jones",
    addedByName: "Julie",
    title: "Howick High demo",
    when: "Tuesday, 10 November 2026 at 10:00",
    zone: "Africa/Johannesburg",
    joinUrl: "https://meet.google.com/abc",
    crmUrl: "https://crm.example.com/calendar?event=1",
    googleInvite: true,
  });
  assert.equal(email.subject, "You've been added to Howick High demo, Tuesday, 10 November 2026 at 10:00");
  assert.match(email.text, /^Hi Barry,/);
  assert.match(email.text, /Julie added you/);
  assert.match(email.text, /Google Calendar invitation/);
  assert.match(email.html, /https:\/\/meet\.google\.com\/abc/);
  assert.match(email.html, /calendar\?event=1/);
  const plain = addedToMeetingEmail({ ...email, recipientName: "", addedByName: "", title: "<b>x</b>", when: "now", zone: "UTC" });
  assert.match(plain.html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.equal(addedToMeetingSourceRef("demo:1", "u", "t"), "meeting_added:demo:1:u:t");
  const attached = addedToMeetingEmail({ ...email, recipientName: "Barry", addedByName: "Randy", title: "Demo", when: "Tue", zone: "UTC", googleInvite: false, calendarAttached: true, crmUrl: null });
  assert.match(attached.text, /calendar invitation is attached/);
  assert.doesNotMatch(attached.text, /Google Calendar invitation|View it in the CRM/);
});

test("a team member added to a demo without an online meeting gets its reminders", () => {
  const now = Date.parse("2026-11-10T06:00:00Z");
  const meetings = selectUpcomingMeetings({
    userId: "barry",
    now,
    until: now + 24 * 60 * 60_000,
    events: [],
    demos: [
      { id: "d1", title: "Howick demo", status: "Scheduled", scheduledAt: "2026-11-10T08:00:00Z", salespersonUserId: "julie", attendeeUserIds: ["barry"] },
      { id: "d2", title: "Other demo", status: "Scheduled", scheduledAt: "2026-11-10T09:00:00Z", salespersonUserId: "julie" },
    ],
  });
  assert.deepEqual(meetings.map((meeting) => meeting.id), ["demo:d1"]);
});

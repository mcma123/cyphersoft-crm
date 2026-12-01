import assert from "node:assert/strict";
import test from "node:test";
import {
  meetingReminderShownKey,
  selectUpcomingMeetings,
  type ReminderDemo,
  type ReminderEvent,
} from "../convex/meetingReminders.lib.ts";

const NOW = Date.parse("2026-10-21T08:00:00.000Z");
const UNTIL = NOW + 24 * 60 * 60 * 1000;
const at = (minutes: number) => NOW + minutes * 60_000;
const iso = (minutes: number) => new Date(at(minutes)).toISOString();

function event(overrides: Partial<ReminderEvent> = {}): ReminderEvent {
  return { id: "event-1", title: "Meeting", start: at(25), joinUrl: "https://meet/1", cancelled: false, createdByUserId: "me", ...overrides };
}
function demo(overrides: Partial<ReminderDemo> = {}): ReminderDemo {
  return { id: "demo-1", title: "Organization demo", status: "Scheduled", scheduledAt: iso(25), salespersonUserId: "me", ...overrides };
}
const select = (events: ReminderEvent[], demos: ReminderDemo[] = [], userId = "me") =>
  selectUpcomingMeetings({ userId, now: NOW, until: UNTIL, events, demos });
const ids = (meetings: Array<{ id: string }>) => meetings.map((meeting) => meeting.id);

test("plain events: creator, owner, or attendee; cancelled and out-of-window events never pop", () => {
  assert.deepEqual(ids(select([event()])), ["event-1"]);
  assert.deepEqual(ids(select([event({ createdByUserId: "other", ownerUserId: "me" })])), ["event-1"]);
  assert.deepEqual(ids(select([event({ createdByUserId: "other", attendeeUserIds: ["me"] })])), ["event-1"]);
  assert.deepEqual(ids(select([event({ createdByUserId: "other" })])), []);
  assert.deepEqual(ids(select([event({ cancelled: true })])), []);
  assert.deepEqual(ids(select([event({ start: at(-5) })])), []);
  assert.deepEqual(ids(select([event({ start: at(25 * 60) })])), []);
});

test("a demo's meeting pops only while the demo is upcoming and still linked to it", () => {
  const meeting = event({ demoId: "demo-1", createdByUserId: "me" });
  assert.deepEqual(ids(select([meeting], [demo({ calendarEventId: "event-1" })])), ["event-1"]);
  for (const status of ["Cancelled", "Completed", "No-show"]) {
    assert.deepEqual(ids(select([meeting], [demo({ status, calendarEventId: "event-1" })])), [], status);
  }
  // Deleted demo: the provider meeting may still be scheduled while its cancellation runs.
  assert.deepEqual(ids(select([meeting], [])), []);
  // Rescheduled: the old meeting is orphaned (link cleared or pointing at the new meeting).
  assert.deepEqual(ids(select([meeting], [demo({ status: "Rescheduled", scheduledAt: iso(90) })])), ["demo:demo-1"]);
  assert.deepEqual(
    ids(select([meeting, event({ id: "event-2", demoId: "demo-1", start: at(90) })], [demo({ status: "Rescheduled", scheduledAt: iso(90), calendarEventId: "event-2" })])),
    ["event-2"],
  );
});

test("a demo meeting follows the demo's current salesperson", () => {
  const meeting = event({ demoId: "demo-1", createdByUserId: "old" });
  const linked = demo({ calendarEventId: "event-1", salespersonUserId: "new" });
  assert.deepEqual(ids(select([meeting], [linked], "new")), ["event-1"]);
  assert.deepEqual(ids(select([meeting], [linked], "old")), []);
  assert.deepEqual(ids(select([event({ demoId: "demo-1", createdByUserId: "old", attendeeUserIds: ["guest"] })], [linked], "guest")), ["event-1"]);
});

test("a demo without an active meeting pops itself", () => {
  assert.deepEqual(select([], [demo()]), [{ id: "demo:demo-1", title: "Organization demo", startAt: iso(25), joinUrl: null }]);
  // Its meeting was cancelled in Calendar, or is gone.
  assert.deepEqual(ids(select([event({ demoId: "demo-1", cancelled: true })], [demo({ calendarEventId: "event-1" })])), ["demo:demo-1"]);
  assert.deepEqual(ids(select([], [demo({ calendarEventId: "missing" })])), ["demo:demo-1"]);
  assert.deepEqual(ids(select([], [demo({ status: "Cancelled" })])), []);
  assert.deepEqual(ids(select([], [demo({ salespersonUserId: "other" })])), []);
});

test("join links and times come from the live records", () => {
  const [meeting] = select([event({ joinUrl: "https://meet/new", start: at(40) })]);
  assert.equal(meeting.joinUrl, "https://meet/new");
  assert.equal(meeting.startAt, iso(40));
});

test("a rescheduled meeting gets a new shown key", () => {
  assert.notEqual(
    meetingReminderShownKey({ id: "demo:demo-1", startAt: iso(25) }, 30),
    meetingReminderShownKey({ id: "demo:demo-1", startAt: iso(90) }, 30),
  );
  assert.equal(meetingReminderShownKey({ id: "x", startAt: iso(25) }, 15), `x:${iso(25)}:15`);
});

test("salesperson reminder emails: about a day before and in the last 30 minutes", async () => {
  const { salespersonReminderStage } = await import("../convex/meetingReminderEmails.lib.ts");
  const start = "2026-10-22T08:00:00.000Z";
  const now = (hoursBefore: number) => Date.parse(start) - hoursBefore * 60 * 60_000;
  assert.equal(salespersonReminderStage({ startAt: start, now: now(25) }), null);
  assert.equal(salespersonReminderStage({ startAt: start, now: now(24) }), "24h");
  assert.equal(salespersonReminderStage({ startAt: start, now: now(23.9), sent24For: start }), null);
  // Booked at short notice: no "day before" email, only the 30-minute one.
  assert.equal(salespersonReminderStage({ startAt: start, now: now(3) }), null);
  assert.equal(salespersonReminderStage({ startAt: start, now: now(0.5) }), "30m");
  assert.equal(salespersonReminderStage({ startAt: start, now: now(0.2), sent30For: start }), null);
  // Rescheduled: the earlier send was for another start time.
  assert.equal(salespersonReminderStage({ startAt: start, now: now(0.2), sent30For: "2026-10-21T08:00:00.000Z" }), "30m");
  assert.equal(salespersonReminderStage({ startAt: start, now: now(0) }), null);
});

test("salesperson reminder email content and sourceRef", async () => {
  const { meetingReminderSourceRef, salespersonReminderEmail } = await import("../convex/meetingReminderEmails.lib.ts");
  const email = salespersonReminderEmail({
    stage: "30m",
    recipientName: "Thandi Mokoena",
    title: "Greenfield <Organization> demo",
    when: "Thursday, 22 October 2026 at 10:00",
    zone: "Africa/Johannesburg",
    joinUrl: "https://meet.google.com/abc",
    calendarUrl: "https://crm.example/calendar",
  });
  assert.equal(email.subject, "Starting soon: Greenfield <Organization> demo, Thursday, 22 October 2026 at 10:00");
  assert.match(email.text, /^Hi Thandi,/);
  assert.match(email.text, /Join the meeting: https:\/\/meet\.google\.com\/abc/);
  assert.match(email.html, /Greenfield &lt;Organization&gt; demo/);
  assert.match(email.html, /href="https:\/\/crm\.example\/calendar"/);
  const dayBefore = salespersonReminderEmail({ stage: "24h", recipientName: "", title: "", when: "Thu", zone: "UTC" });
  assert.equal(dayBefore.subject, "Reminder: Meeting, Thu");
  assert.doesNotMatch(dayBefore.text, /Join the meeting/);
  assert.equal(meetingReminderSourceRef("u1", "demo:d1", "24h", 5), "meeting_reminder:u1:demo:d1:24h:5");
});

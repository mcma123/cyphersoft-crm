import assert from "node:assert/strict";
import test from "node:test";
import { dueReminderStage, reminderEmail } from "../convex/bookingReminders.lib.ts";

const START = "2026-10-30T08:00:00.000Z";
const start = Date.parse(START);
const before = (minutes: number) => start - minutes * 60_000;
const BOOKED_EARLY = new Date(before(3 * 24 * 60)).toISOString();

test("the 24-hour reminder is due inside the last day, once per meeting time", () => {
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: before(24 * 60 + 5) }), null);
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: before(24 * 60) }), "24h");
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: before(10 * 60) }), "24h");
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: before(10 * 60), sent24For: START }), null);
});

test("the 30-minute reminder is due in the last half hour, once, and nothing after the start", () => {
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: before(30), sent24For: START }), "30m");
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: before(26), sent24For: START, sent30For: START }), null);
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: start }), null);
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: before(-5) }), null);
});

test("a missed 24-hour window never sends a late reminder; the 30-minute one still goes", () => {
  assert.equal(dueReminderStage({ startAt: START, bookedAt: BOOKED_EARLY, now: before(20) }), "30m");
});

test("no reminder for a window the booking was made inside", () => {
  const bookedToday = new Date(before(5 * 60)).toISOString();
  assert.equal(dueReminderStage({ startAt: START, bookedAt: bookedToday, now: before(4 * 60) }), null);
  assert.equal(dueReminderStage({ startAt: START, bookedAt: bookedToday, now: before(25) }), "30m");
  const bookedLastMinute = new Date(before(20)).toISOString();
  assert.equal(dueReminderStage({ startAt: START, bookedAt: bookedLastMinute, now: before(15) }), null);
});

test("a rescheduled meeting gets its reminders again for the new time", () => {
  const moved = "2026-10-31T08:00:00.000Z";
  const now = Date.parse(moved) - 60 * 60_000;
  assert.equal(dueReminderStage({ startAt: moved, bookedAt: BOOKED_EARLY, now, sent24For: START, sent30For: START }), "24h");
});

test("the reminder names the company, the salesperson, the time, and the Meet link", () => {
  const email = reminderEmail({
    stage: "24h",
    companyName: "Cyphersoft",
    recipientName: "Thandi Mokoena",
    salespersonName: "Michael <Sales>",
    when: "Friday, 30 October 2026 at 10:00",
    zone: "Africa/Johannesburg",
    joinUrl: "https://meet.google.com/abc-defg-hij",
  });
  assert.equal(email.subject, "Reminder: your meeting with Cyphersoft");
  assert.match(email.text, /^Hi Thandi,/);
  assert.match(email.text, /please remember your meeting with Cyphersoft and Michael <Sales> on Friday, 30 October 2026 at 10:00 \(Africa\/Johannesburg time\)/);
  assert.match(email.text, /https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.match(email.html, /Michael &lt;Sales&gt;/);
  assert.doesNotMatch(email.html, /<Sales>/);

  const soon = reminderEmail({ stage: "30m", companyName: "Acme Learning", recipientName: "", salespersonName: "Julie", when: "10:00", zone: "UTC" });
  assert.equal(soon.subject, "Reminder: your meeting with Acme Learning starts soon");
  assert.match(soon.text, /^Hi,\n\nplease remember your meeting with Acme Learning and Julie on 10:00 \(UTC time\)\./);
  assert.doesNotMatch(soon.html, /Google Meet/);
});

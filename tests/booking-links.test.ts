import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

// Convex lib files import siblings without the `.ts` extension; resolve them for this run.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("./") && !/\.[cm]?[jt]s$/.test(specifier) && context.parentURL?.includes("/convex/")) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { DEFAULT_BOOKING_RULES, availableSlots, bookingEventDescription, bookingInviteIcs, bookingRulesError, bookingRulesFromSettings, isOfferedSlot, meetingReminderDue, meetingReminderStage, nextRoundRobin, validBookingPhone, zonedTimeToUtc } =
  await import("../convex/bookingSlots.lib.ts");
const { renderBulkEmailTemplate, usesBookingLink } = await import("../convex/bulkEmail.lib.ts");
const { personalizeEmailDocument, renderEmailBody } = await import("../convex/emailDocument.lib.ts");
const { bookingLinkFor, findUnknownMergeFields, previewEmailTemplate } = await import("../convex/emailTemplates.lib.ts");
const { GOOGLE_FREEBUSY_SCOPE, isBookingReadyConnection } = await import("../convex/calendarIntegration.lib.ts");

const zone = "Africa/Johannesburg";
// Monday 19 Oct 2026, 08:00 in Johannesburg (06:00 UTC).
const mondayMorning = Date.parse("2026-10-19T06:00:00.000Z");

test("wall-clock times convert to UTC in the workspace time zone", () => {
  assert.equal(new Date(zonedTimeToUtc(2026, 10, 19, 8 * 60, zone)).toISOString(), "2026-10-19T06:00:00.000Z");
  assert.equal(new Date(zonedTimeToUtc(2026, 7, 1, 14 * 60 + 30, "Europe/London")).toISOString(), "2026-07-01T13:30:00.000Z");
});

test("slots follow each day's hours, 12 hours' notice and 30 days ahead", () => {
  const slots = availableSlots(DEFAULT_BOOKING_RULES, [], mondayMorning, zone);
  const times = (date: string) => slots.filter((slot) => slot.date === date).map((slot) => slot.time);
  // 12 hours' notice from Monday 08:00 rules out the rest of Monday.
  assert.deepEqual(times("2026-10-19"), []);
  // Tue–Thu 08:30–15:30: last start 15:00.
  assert.equal(times("2026-10-20")[0], "08:30");
  assert.equal(times("2026-10-20").at(-1), "15:00");
  assert.equal(slots.find((slot) => slot.date === "2026-10-20")!.startAt, "2026-10-20T06:30:00.000Z");
  // Fri 09:00–12:00 and next Monday 13:00–15:30.
  assert.deepEqual(times("2026-10-23"), ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"]);
  assert.deepEqual(times("2026-10-26"), ["13:00", "13:30", "14:00", "14:30", "15:00"]);
  // No weekends; nothing beyond 30 days.
  assert.deepEqual([...times("2026-10-24"), ...times("2026-10-25")], []);
  assert.ok(slots.every((slot) => Date.parse(slot.startAt) <= mondayMorning + 30 * 86_400_000));
  assert.ok(times("2026-11-17").length > 0);
});

test("a 60-minute gap is kept around busy time", () => {
  // Busy Tuesday 10:00-10:30 local.
  const busy = [{ start: Date.parse("2026-10-20T08:00:00.000Z"), end: Date.parse("2026-10-20T08:30:00.000Z") }];
  const tuesday = availableSlots(DEFAULT_BOOKING_RULES, busy, mondayMorning, zone).filter((slot) => slot.date === "2026-10-20").map((slot) => slot.time);
  assert.ok(tuesday.includes("08:30"));
  for (const hidden of ["09:00", "09:30", "10:00", "10:30", "11:00"]) assert.ok(!tuesday.includes(hidden), hidden);
  assert.ok(tuesday.includes("11:30"));
});

test("a day with the maximum bookings is no longer offered", () => {
  const full = availableSlots(DEFAULT_BOOKING_RULES, [], mondayMorning, zone, { "2026-10-20": 4 });
  assert.ok(!full.some((slot) => slot.date === "2026-10-20"));
  const open = availableSlots(DEFAULT_BOOKING_RULES, [], mondayMorning, zone, { "2026-10-20": 3 });
  assert.ok(open.some((slot) => slot.date === "2026-10-20"));
});

test("only offered slot starts can be booked", () => {
  assert.equal(isOfferedSlot(DEFAULT_BOOKING_RULES, "2026-10-20T06:30:00.000Z", mondayMorning, zone), true);
  assert.equal(isOfferedSlot(DEFAULT_BOOKING_RULES, "2026-10-20T06:40:00.000Z", mondayMorning, zone), false);
  // Monday 08:00 local is outside Monday's 13:00-15:30 hours.
  assert.equal(isOfferedSlot(DEFAULT_BOOKING_RULES, "2026-10-26T06:00:00.000Z", mondayMorning, zone), false);
});

test("settings are validated, and old single-window settings use the new defaults", () => {
  assert.equal(bookingRulesError(DEFAULT_BOOKING_RULES), null);
  assert.match(bookingRulesError({ ...DEFAULT_BOOKING_RULES, weekHours: [] })!, /at least one day/);
  assert.match(bookingRulesError({ ...DEFAULT_BOOKING_RULES, weekHours: [{ day: 1, startMinutes: 600, endMinutes: 540 }] })!, /start before/);
  assert.match(bookingRulesError({ ...DEFAULT_BOOKING_RULES, meetingMinutes: 20 })!, /15, 30, 45 or 60/);
  assert.match(bookingRulesError({ ...DEFAULT_BOOKING_RULES, maxPerDay: 0 })!, /per day/);
  assert.match(bookingRulesError({ ...DEFAULT_BOOKING_RULES, bufferMinutes: 500 })!, /between appointments/);
  const legacy = bookingRulesFromSettings({ workDays: [1, 2, 3, 4, 5], dayStartMinutes: 480, dayEndMinutes: 1020, meetingMinutes: 30, minNoticeMinutes: 120, horizonDays: 14 });
  assert.deepEqual(legacy, DEFAULT_BOOKING_RULES);
});

test("the calendar invite and the 30-minute reminder", () => {
  const ics = bookingInviteIcs({
    uid: "booking-1@cyphersoft.co.za",
    startAt: "2026-10-20T06:30:00.000Z",
    endAt: "2026-10-20T07:00:00.000Z",
    title: "Meeting: Thandi, Greenfield",
    description: "Good day\nThank you; see you",
    joinUrl: "https://meet.google.com/abc",
    organizerName: "Mike",
    organizerEmail: "mike@cyphersoft.co.za",
    attendeeName: "Thandi",
    attendeeEmail: "thandi@example.com",
    now: "2026-10-19T06:00:00.000Z",
  });
  assert.match(ics, /DTSTART:20261020T063000Z\r\nDTEND:20261020T070000Z/);
  assert.match(ics, /SUMMARY:Meeting: Thandi\\, Greenfield/);
  assert.match(ics, /DESCRIPTION:Good day\\nThank you\\; see you/);
  assert.match(ics, /ATTENDEE;CN=Thandi;.*:mailto:thandi@example.com/);
  const start = "2026-10-20T06:30:00.000Z";
  assert.equal(meetingReminderDue(start, Date.parse("2026-10-20T05:59:00.000Z")), false);
  assert.equal(meetingReminderDue(start, Date.parse("2026-10-20T06:00:00.000Z")), true);
  assert.equal(meetingReminderDue(start, Date.parse("2026-10-20T06:29:00.000Z")), true);
  assert.equal(meetingReminderDue(start, Date.parse("2026-10-20T06:30:00.000Z")), false);
  // Two pop-ups only: 30 minutes and 15 minutes before; never days ahead.
  assert.equal(meetingReminderStage(start, Date.parse("2026-10-18T06:30:00.000Z")), null);
  assert.equal(meetingReminderStage(start, Date.parse("2026-10-20T05:59:00.000Z")), null);
  assert.equal(meetingReminderStage(start, Date.parse("2026-10-20T06:00:00.000Z")), 30);
  assert.equal(meetingReminderStage(start, Date.parse("2026-10-20T06:14:59.000Z")), 30);
  assert.equal(meetingReminderStage(start, Date.parse("2026-10-20T06:15:00.000Z")), 15);
  assert.equal(meetingReminderStage(start, Date.parse("2026-10-20T06:29:00.000Z")), 15);
  assert.equal(meetingReminderStage(start, Date.parse("2026-10-20T06:30:00.000Z")), null);
});

test("round-robin takes turns and skips members who are not ready", () => {
  const ready = new Set(["a", "c"]);
  assert.deepEqual(nextRoundRobin(["a", "b", "c"], 0, (id) => ready.has(id)), { member: "a", index: 0, nextIndex: 1 });
  assert.deepEqual(nextRoundRobin(["a", "b", "c"], 1, (id) => ready.has(id)), { member: "c", index: 2, nextIndex: 0 });
  assert.equal(nextRoundRobin(["b"], 0, (id) => ready.has(id)), null);
  assert.equal(nextRoundRobin([], 0, () => true), null);
});

test("{{booking_link}} is a known merge field, renders as a link, and shows in previews", () => {
  assert.deepEqual(findUnknownMergeFields("Hi {{first_name}}, {{ booking_link }}"), []);
  assert.equal(usesBookingLink("Hello", "Pick a time: {{booking_link}}"), true);
  assert.equal(usesBookingLink("Hello", "No link"), false);
  const values = { firstName: "Thandi", name: "Thandi M", company: "Organization", senderName: "Julie", bookingLink: "https://crm.example.com/book/abc" };
  assert.equal(renderBulkEmailTemplate("Book: {{booking_link}}", values), "Book: https://crm.example.com/book/abc");
  const document = JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Hi " }, { type: "mergeField", attrs: { token: "{{booking_link}}" } }] }],
  });
  const html = renderEmailBody("", personalizeEmailDocument(document, (text) => renderBulkEmailTemplate(text, values), bookingLinkFor(values.bookingLink)));
  assert.match(html, /<a href="https:\/\/crm\.example\.com\/book\/abc"[^>]*>Choose a meeting time<\/a>/);
  const preview = previewEmailTemplate({ subject: "Hi", body: "Book {{booking_link}}", bodyDocument: document }, "Julie");
  assert.match(preview.body, /\/book\/sample/);
});

test("Google connections are booking-ready only with the free/busy permission", () => {
  assert.equal(isBookingReadyConnection({ provider: "google_meet", status: "connected", scopes: [GOOGLE_FREEBUSY_SCOPE] }), true);
  assert.equal(isBookingReadyConnection({ provider: "google_meet", status: "connected", scopes: [] }), false);
  assert.equal(isBookingReadyConnection({ provider: "zoom", status: "connected", scopes: [GOOGLE_FREEBUSY_SCOPE] }), false);
  assert.equal(isBookingReadyConnection(null), false);
});

test("Google appointment-page links are sent as the CRM booking link", async () => {
  const lib = await import("../convex/bulkEmail.lib.ts");
  const google = "https://calendar.google.com/calendar/u/0/appointments/schedules/AcZssZ3awFA-jdUDo5r02";
  const short = "https://calendar.app.google/AbC123xyz";
  assert.equal(lib.usesGoogleAppointmentLink(`Book here: ${google}`), true);
  assert.equal(lib.usesGoogleAppointmentLink(`Book: ${short}.`), true);
  assert.equal(lib.usesGoogleAppointmentLink("https://calendar.google.com/calendar/u/0/r"), false);
  assert.equal(lib.usesGoogleAppointmentLink("https://cyphersoft.co.za/apps/"), false);
  assert.equal(lib.isGoogleAppointmentLink(google), true);
  assert.deepEqual(lib.personalVariablesIn(`Book: ${google}`), ["{{booking_link}}"]);

  const values = { firstName: "Thandi", name: "Thandi M", company: "Greenfield", senderName: "Tubs" };
  const crm = "https://crm.example/book/token123";
  assert.equal(lib.renderBulkEmailTemplate(`Book: ${google}`, { ...values, bookingLink: crm }), `Book: ${crm}`);
  // No booking link issued (sender not booking-ready): the Google link stays.
  assert.equal(lib.renderBulkEmailTemplate(`Book: ${google}`, values), `Book: ${google}`);

  // Rich text: the link label stays, the address becomes the CRM link; other links are untouched.
  const serialized = JSON.stringify({
    type: "doc",
    content: [{
      type: "paragraph",
      content: [
        { type: "text", text: "Tubs Booking", marks: [{ type: "link", attrs: { href: google, target: "_blank" } }] },
        { type: "text", text: " or our site", marks: [{ type: "link", attrs: { href: "https://cyphersoft.co.za/" } }] },
      ],
    }],
  });
  const out = JSON.parse(personalizeEmailDocument(serialized, (text) => lib.renderBulkEmailTemplate(text, { ...values, bookingLink: crm })));
  const [first, second] = out.content[0].content;
  assert.equal(first.text, "Tubs Booking");
  assert.equal(first.marks[0].attrs.href, crm);
  assert.equal(first.marks[0].attrs.target, "_blank");
  assert.equal(second.marks[0].attrs.href, "https://cyphersoft.co.za/");
  const unchanged = JSON.parse(personalizeEmailDocument(serialized, (text) => lib.renderBulkEmailTemplate(text, values)));
  assert.equal(unchanged.content[0].content[0].marks[0].attrs.href, google);
});

const { minutesFromTime, timeWindowEndsAt, timeWindowError, timeWindowRules, timeWindowStartTimes } = await import(
  "../convex/bookingSlots.lib.ts"
);

test("booking link for a specific time only offers that day's window", () => {
  const zone = "Africa/Johannesburg";
  const now = Date.parse("2026-11-12T08:00:00Z"); // Thu 12 Nov, 10:00 local
  const window = { date: "2026-11-19", startMinutes: 15 * 60, endMinutes: 16 * 60, meetingMinutes: 30 };
  const rules = timeWindowRules(DEFAULT_BOOKING_RULES, window, now, zone);
  const slots = availableSlots(rules, [], now, zone).filter((slot: { date: string }) => slot.date === window.date);
  assert.deepEqual(
    slots.map((slot: { time: string }) => slot.time),
    ["15:00", "15:30"],
  );
  // The same weekday a week earlier is never offered once filtered by date, and nothing outside the window is.
  assert.ok(availableSlots(rules, [], now, zone).every((slot: { time: string }) => slot.time >= "15:00" && slot.time < "16:00"));
  // Busy time still hides the overlapping slot; the team gap between meetings does not apply.
  const busy = [{ start: Date.parse("2026-11-19T13:00:00Z"), end: Date.parse("2026-11-19T13:30:00Z") }];
  const freeSlots = availableSlots(rules, busy, now, zone).filter((slot: { date: string }) => slot.date === window.date);
  assert.deepEqual(freeSlots.map((slot: { time: string }) => slot.time), ["15:30"]);
  // A Saturday window works even though the team rules close weekends.
  const saturday = timeWindowRules(DEFAULT_BOOKING_RULES, { ...window, date: "2026-11-14" }, now, zone);
  assert.equal(availableSlots(saturday, [], now, zone).filter((slot: { date: string }) => slot.date === "2026-11-14").length, 2);
});

test("time windows are validated and end when the last meeting ends", () => {
  const zone = "Africa/Johannesburg";
  const now = Date.parse("2026-11-12T08:00:00Z");
  const ok = { date: "2026-11-19", startMinutes: 900, endMinutes: 960, meetingMinutes: 60 };
  assert.equal(timeWindowError(ok, now, zone), null);
  assert.equal(new Date(timeWindowEndsAt(ok, zone)).toISOString(), "2026-11-19T14:00:00.000Z");
  assert.match(timeWindowError({ ...ok, endMinutes: 900 }, now, zone) ?? "", /before the end/);
  assert.match(timeWindowError({ ...ok, endMinutes: 930 }, now, zone) ?? "", /shorter than one meeting/);
  assert.match(timeWindowError({ ...ok, date: "2026-11-11" }, now, zone) ?? "", /already passed/);
  assert.match(timeWindowError({ ...ok, date: "2026-02-30" }, now, zone) ?? "", /valid date/);
  assert.match(timeWindowError({ ...ok, meetingMinutes: 20 }, now, zone) ?? "", /Meeting length/);
  assert.equal(minutesFromTime("15:30"), 930);
  assert.equal(minutesFromTime("25:00"), null);
  assert.deepEqual(timeWindowStartTimes({ startMinutes: 900, endMinutes: 960, meetingMinutes: 60 }), ["15:00"]);
});

const { timeWindowStartsAt } = await import("../convex/bookingSlots.lib.ts");

test("group sessions are one meeting of a Google Meet length", () => {
  const zone = "Africa/Johannesburg";
  const now = Date.parse("2026-11-12T08:00:00Z");
  const session = { date: "2026-11-19", startMinutes: 900, endMinutes: 990, meetingMinutes: 90 };
  // 90 minutes is fine for a group session but not for ordinary booking slots.
  assert.equal(timeWindowError(session, now, zone, { group: true }), null);
  assert.match(timeWindowError(session, now, zone) ?? "", /Meeting length/);
  assert.match(timeWindowError({ ...session, endMinutes: 1020 }, now, zone, { group: true }) ?? "", /start time plus its length/);
  assert.match(timeWindowError({ ...session, meetingMinutes: 120, endMinutes: 1020 }, now, zone, { group: true }) ?? "", /Session length/);
  assert.equal(new Date(timeWindowStartsAt(session, zone)).toISOString(), "2026-11-19T13:00:00.000Z");
  assert.equal(new Date(timeWindowEndsAt(session, zone)).toISOString(), "2026-11-19T14:30:00.000Z");
});

test("the salesperson's calendar event lists who booked", () => {
  const description = bookingEventDescription({
    companyName: "Cyphersoft",
    name: "Robynne Thornton",
    company: "Kloof Junior Primary",
    email: "robynne@example.com",
    phone: "082 123 4567",
    confirmationMessage: "Thanks for booking.",
  });
  assert.ok(
    description.startsWith(
      "Booked by: Robynne Thornton\nOrganization: Kloof Junior Primary\nEmail: robynne@example.com\nPhone: 082 123 4567\n\nThanks for booking.",
    ),
  );
  assert.match(description, /Booked through Cyphersoft's booking page\.$/);
  const noPhone = bookingEventDescription({ companyName: "Acme Learning", name: "A", email: "a@b.co", phone: "", company: null, confirmationMessage: "" });
  assert.equal(noPhone, "Booked by: A\nEmail: a@b.co\n\nBooked through Acme Learning's booking page.");
});

test("booking phone is required and must look like a phone number", () => {
  assert.equal(validBookingPhone("+27 82 123 4567"), "+27 82 123 4567");
  assert.equal(validBookingPhone(" (011) 555-1234 "), "(011) 555-1234");
  assert.equal(validBookingPhone(""), null);
  assert.equal(validBookingPhone(undefined), null);
  assert.equal(validBookingPhone("12345"), null);
  assert.equal(validBookingPhone("call me"), null);
});

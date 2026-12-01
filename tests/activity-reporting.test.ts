import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptedBulkWhatsAppsInRange,
  activityUtcRange,
  approvedQuotesInRange,
  bookedMeetingsInRange,
  completedMeetingsInRange,
  completedDemosInRange,
  demoSourceClass,
  isBulkCustomerEmail,
  isCustomerEmailSent,
  paginateActivityReport,
  reconcileActivityCounts,
  splitCustomerEmails,
} from "../convex/activityReporting.lib.ts";
import { canViewActivitySubject } from "../convex/activityAccess.lib.ts";
import {
  ACTIVITY_REPORT_HEADER,
  buildActivityReportRows,
} from "../src/features/activity/infrastructure/export-activity-report.ts";

test("activity reports are self-only for non-admin users", () => {
  assert.equal(canViewActivitySubject({ id: "user-1", profileKey: "sales_only" }, "user-1"), true);
  assert.equal(canViewActivitySubject({ id: "user-1", profileKey: "sales_only" }, "user-2"), false);
  assert.equal(
    canViewActivitySubject({ id: "manager-1", profileKey: "sales_manager" }, "user-2"),
    false,
  );
});

test("administrators may view another user's activity reports", () => {
  assert.equal(canViewActivitySubject({ id: "admin-1", profileKey: "admin" }, "user-2"), true);
});

test("activity report dates use workspace-local day boundaries", () => {
  assert.deepEqual(activityUtcRange("2026-09-21", "2026-09-27", "Africa/Johannesburg"), {
    startAt: "2026-09-20T22:00:00.000Z",
    endAtExclusive: "2026-09-27T22:00:00.000Z",
  });
});

test("activity report pagination uses fixed 30-row pages", () => {
  const records = Array.from({ length: 61 }, (_, index) => index);
  const first = paginateActivityReport(records);
  const second = paginateActivityReport(records, first.continueCursor ?? undefined);
  const third = paginateActivityReport(records, second.continueCursor ?? undefined);
  assert.equal(first.rows.length, 30);
  assert.equal(second.rows.length, 30);
  assert.deepEqual(third.rows, [60]);
  assert.equal(third.isDone, true);
});

test("manual activity reconciliation preserves dashboard totals", () => {
  assert.deepEqual(reconcileActivityCounts(12, 8), {
    recordedTotal: 12,
    identifiedTotal: 8,
    unspecifiedTotal: 4,
    identifiedOverage: 0,
  });
  assert.deepEqual(reconcileActivityCounts(3, 5), {
    recordedTotal: 3,
    identifiedTotal: 5,
    unspecifiedTotal: 0,
    identifiedOverage: 2,
  });
});

test("emails sent counts only successful customer emails", () => {
  const sent = (kind: string, sourceRef = `${kind}:1`) => ({ kind, status: "sent", sourceRef });
  assert.equal(isCustomerEmailSent(sent("lead")), true);
  assert.equal(isCustomerEmailSent(sent("bulk")), true);
  assert.equal(isCustomerEmailSent(sent("quote")), true);
  assert.equal(isCustomerEmailSent({ ...sent("lead"), status: "failed" }), false);
  assert.equal(isCustomerEmailSent(sent("approval")), false);
  assert.equal(isCustomerEmailSent(sent("bucket_alert")), false);
  assert.equal(isCustomerEmailSent(sent("calendar_meeting", "calendar_invitation:x:1")), true);
  assert.equal(isCustomerEmailSent(sent("calendar_meeting", "booking_reminder:x:24h:1")), false);
  assert.equal(isCustomerEmailSent(sent("calendar_meeting", "booking_confirmation:x:owner")), false);
});

test("bulk and Forecast campaign emails are bulk; everything else counted is individual", () => {
  const sent = (kind: string, sourceRef = `${kind}:1`) => ({ kind, status: "sent", sourceRef });
  assert.equal(isBulkCustomerEmail(sent("bulk")), true);
  assert.equal(isBulkCustomerEmail(sent("forecast_campaign")), true);
  assert.equal(isBulkCustomerEmail(sent("lead")), false);
  assert.equal(isBulkCustomerEmail({ ...sent("bulk"), status: "failed" }), false);

  const rows = [
    sent("bulk"),
    sent("bulk"),
    sent("forecast_campaign"),
    sent("lead"),
    sent("quote"),
    sent("calendar_meeting", "calendar_invitation:x:1"),
    sent("calendar_meeting", "booking_reminder:x:24h:1"),
    sent("approval"),
    { ...sent("bulk"), status: "failed" },
    { ...sent("deal"), status: "failed" },
  ];
  const split = splitCustomerEmails(rows);
  assert.equal(split.bulk.length, 3);
  assert.deepEqual(split.individual.map((row) => row.kind), ["lead", "quote", "calendar_meeting"]);
});

test("the team activity report has one row per person and a Total row", () => {
  const person = (fullName: string, n: number) => ({
    id: fullName,
    fullName,
    username: fullName.toLowerCase(),
    initials: fullName.slice(0, 2),
    profileKey: "sales_only" as const,
    profileLabel: "Sales Only",
    status: "active" as const,
    callsMade: n,
    demosBooked: n + 1,
    demosGiven: n + 2,
    quotesCreated: n + 3,
    quotesApproved: n + 4,
    dealsCreated: n + 5,
    bulkEmailsSent: n + 6,
    emailsSent: n + 7,
    bulkWhatsAppSent: n + 8,
    whatsAppSent: n + 9,
    systemSourcedDemos: n + 10,
    repSourcedDemos: n + 11,
    meetingsBooked: n + 12,
    meetingsCompleted: n + 13,
  });
  const rows = buildActivityReportRows({ rows: [person("Andrew", 1), person("Mike", 10)] as never });
  assert.deepEqual(rows[0], [...ACTIVITY_REPORT_HEADER]);
  assert.deepEqual(rows[1], ["Andrew", "Sales Only", 1, 2, 3, 11, 12, 13, 14, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(rows[3], ["Total", "", 11, 13, 15, 31, 33, 35, 37, 17, 19, 21, 23, 25, 27, 29]);
  assert.equal(rows.length, 4);

  const single = buildActivityReportRows({ rows: [person("Andrew", 1)] as never });
  assert.equal(single.length, 2, "one selected person: header and their row, no Total");
  assert.deepEqual(single[1], ["Andrew", "Sales Only", 1, 2, 3, 11, 12, 13, 14, 4, 5, 6, 7, 8, 9, 10]);
});

test("Bulk WhatsApp Sent counts accepted messages by the day they went out", () => {
  const { startAt, endAtExclusive } = activityUtcRange("2026-11-17", "2026-11-17", "Africa/Johannesburg");
  // 2026-11-17 in Johannesburg is 2026-11-16T22:00Z to 2026-11-17T22:00Z.
  const rows = [
    { id: "delivered", status: "delivered", sentAt: "2026-11-17T08:00:00.000Z", createdAt: "2026-11-17T07:59:00.000Z" },
    { id: "replied", status: "replied", sentAt: "2026-11-17T09:00:00.000Z", createdAt: "2026-11-17T09:00:00.000Z" },
    { id: "failed", status: "failed", createdAt: "2026-11-17T09:00:00.000Z" },
    { id: "pending", status: "pending", createdAt: "2026-11-17T09:00:00.000Z" },
    // Queued the evening before, sent just after local midnight: counts on the 17th.
    { id: "queued-late", status: "sent", sentAt: "2026-11-16T22:05:00.000Z", createdAt: "2026-11-16T21:58:00.000Z" },
    // Sent the next local day.
    { id: "next-day", status: "read", sentAt: "2026-11-17T22:30:00.000Z", createdAt: "2026-11-17T22:30:00.000Z" },
    // No sentAt yet: falls back to when it was queued.
    { id: "no-sent-at", status: "sent", createdAt: "2026-11-17T10:00:00.000Z" },
  ];
  assert.deepEqual(
    acceptedBulkWhatsAppsInRange(rows, startAt, endAtExclusive).map((row) => row.id),
    ["no-sent-at", "replied", "delivered", "queued-late"],
  );
});

test("quotes approved counts real approvals in range on the latest approval day", () => {
  const startAt = "2026-11-15T22:00:00.000Z";
  const endAt = "2026-11-20T22:00:00.000Z";
  const quotes = [
    { id: "today", reviewStatus: "approved", reviewedAt: "2026-11-20T11:02:16.847Z" },
    { id: "monday", reviewStatus: "approved", reviewedAt: "2026-11-16T08:00:00.000Z" },
    { id: "last-week", reviewStatus: "approved", reviewedAt: "2026-11-13T13:53:35.148Z" },
    { id: "at-end", reviewStatus: "approved", reviewedAt: endAt },
    { id: "returned", reviewStatus: "changes_requested", reviewedAt: "2026-11-18T10:00:00.000Z" },
    { id: "pending", reviewStatus: "pending_review", reviewedAt: "2026-11-18T10:00:00.000Z" },
    { id: "never", reviewStatus: "draft" },
    {
      id: "legacy",
      reviewStatus: "approved",
      reviewedAt: "2026-11-16T11:52:00.834Z",
      importSource: "legacy_pdf",
    },
  ];
  assert.deepEqual(
    approvedQuotesInRange(quotes, startAt, endAt).map((quote) => quote.id),
    ["today", "monday"],
  );
});

test("completed demos split into System and Rep sourced by lead source", () => {
  for (const source of ["Cold call", "Drop-off", "Drop off", "Internal Referral", "External Referral", "Expo/Event", "Expo Event"]) {
    assert.equal(demoSourceClass(source), "rep", source);
  }
  for (const source of ["Meta", "Google ads", "Website Lead", "Email outreach", "Facebook", "Meta Google Leads"]) {
    assert.equal(demoSourceClass(source), "system", source);
  }
  for (const source of ["", "Unknown", undefined, "Walk-in"]) {
    assert.equal(demoSourceClass(source), null, String(source));
  }
});

test("sourced demo cards count the user's completed demos in range", () => {
  const demos = [
    { id: "in", status: "Completed", salespersonUserId: "u1", completedDate: "2026-11-18" },
    { id: "late", status: "Completed", salespersonUserId: "u1", completedDate: "2026-11-20" },
    { id: "other-rep", status: "Completed", salespersonUserId: "u2", completedDate: "2026-11-18" },
    { id: "scheduled", status: "Scheduled", salespersonUserId: "u1", completedDate: "2026-11-18" },
    { id: "after", status: "Completed", salespersonUserId: "u1", completedDate: "2026-11-23" },
    { id: "no-date", status: "Completed", salespersonUserId: "u1" },
  ];
  assert.deepEqual(
    completedDemosInRange(demos, "u1", "2026-11-17", "2026-11-22").map((demo) => demo.id),
    ["late", "in"],
  );
});

test("Meetings Booked counts the user's non-cancelled Calendar meetings by booking time", () => {
  const { startAt, endAtExclusive } = activityUtcRange("2026-11-23", "2026-11-23", "Africa/Johannesburg");
  const event = (id: string, extra: Record<string, string>) => ({
    id,
    sourceType: "meeting",
    createdByUserId: "u1",
    createdAt: "2026-11-23T08:00:00.000Z",
    ...extra,
  });
  const events = [
    event("booked", {}),
    event("team", { createdAt: "2026-11-23T09:00:00.000Z" }),
    event("demo-meeting", { sourceType: "demo" }),
    event("blocked", { sourceType: "blocked_time" }),
    event("cancelled", { eventStatus: "cancelled" }),
    event("other-user", { createdByUserId: "u2" }),
    event("yesterday", { createdAt: "2026-11-22T21:00:00.000Z" }),
  ];
  assert.deepEqual(
    bookedMeetingsInRange(events, "u1", startAt, endAtExclusive).map((item) => item.id),
    ["team", "booked"],
  );
});

test("Meetings Booked credits a recorded past meeting on the day it took place", () => {
  const range = (day: string) => activityUtcRange(day, day, "Africa/Johannesburg");
  const events = [
    // Entered today (24 Nov) for a meeting held yesterday at 14:00 SAST.
    {
      id: "recorded",
      sourceType: "meeting",
      createdByUserId: "u1",
      createdAt: "2026-11-24T07:00:00.000Z",
      recordedHeldAt: "2026-11-23T12:00:00.000Z",
    },
    { id: "booked-today", sourceType: "meeting", createdByUserId: "u1", createdAt: "2026-11-24T08:00:00.000Z" },
  ];
  const yesterday = range("2026-11-23");
  const today = range("2026-11-24");
  assert.deepEqual(
    bookedMeetingsInRange(events, "u1", yesterday.startAt, yesterday.endAtExclusive).map((item) => item.id),
    ["recorded"],
  );
  assert.deepEqual(
    bookedMeetingsInRange(events, "u1", today.startAt, today.endAtExclusive).map((item) => item.id),
    ["booked-today"],
  );
});

test("a recorded meeting counts for its salesperson, not the admin who recorded it", () => {
  const range = (day: string) => activityUtcRange(day, day, "Africa/Johannesburg");
  const events = [
    {
      id: "for-rep",
      sourceType: "meeting",
      createdByUserId: "admin",
      ownerUserId: "rep",
      createdAt: "2026-11-24T07:00:00.000Z",
      recordedHeldAt: "2026-11-23T12:00:00.000Z",
    },
    // A normal booked meeting still credits whoever booked it, whatever the owner.
    { id: "booked", sourceType: "meeting", createdByUserId: "admin", ownerUserId: "rep", createdAt: "2026-11-23T08:00:00.000Z" },
  ];
  const day = range("2026-11-23");
  assert.deepEqual(
    bookedMeetingsInRange(events, "rep", day.startAt, day.endAtExclusive).map((item) => item.id),
    ["for-rep"],
  );
  assert.deepEqual(
    bookedMeetingsInRange(events, "admin", day.startAt, day.endAtExclusive).map((item) => item.id),
    ["booked"],
  );
});

// Meetings Completed (30 Nov 2026 request): held meetings (their time has passed) and meetings
// logged afterwards, credited to the meeting's owner.
test("Meetings Completed counts held and logged meetings for their owner", () => {
  const tz = "Africa/Johannesburg";
  const day = activityUtcRange("2026-11-30", "2026-11-30", tz);
  const now = Date.parse("2026-11-30T09:00:00.000Z"); // 11:00 SAST
  const meeting = (id: string, extra: Record<string, unknown>) => ({
    id,
    sourceType: "meeting",
    createdByUserId: "u1",
    ownerUserId: "u1",
    startAt: "2026-11-30T08:00:00.000Z",
    endAt: "2026-11-30T08:30:00.000Z",
    ...extra,
  });
  const events = [
    // Eagle House: Google Meet 10:00-10:30 SAST, stored as UTC instants; ended before 11:00.
    meeting("held-utc", {}),
    // Manual meeting stored as wall time 09:00-09:30 SAST (07:00Z): must not be read as UTC.
    meeting("held-wall", { startAt: "2026-11-30T09:00", endAt: "2026-11-30T09:30" }),
    // Wall time 10:45-11:15 SAST is still going at 11:00: not completed yet.
    meeting("in-progress", { startAt: "2026-11-30T10:45", endAt: "2026-11-30T11:15" }),
    // No end time: start + duration (08:00Z + 30 min) has passed.
    meeting("duration", { startAt: "2026-11-30T07:30:00.000Z", endAt: "", durationMinutes: 30 }),
    // No end or duration: start + 1 hour (08:30Z + 60 min = 09:30Z) is after now.
    meeting("one-hour-default", { startAt: "2026-11-30T08:30:00.000Z", endAt: "" }),
    // Logged afterwards (Record past meeting) by an admin for u1, held at 08:00 SAST today.
    meeting("logged", { createdByUserId: "admin", recordedHeldAt: "2026-11-30T06:00:00.000Z", startAt: "2026-11-30T08:00", endAt: "2026-11-30T08:30" }),
    meeting("later-today", { startAt: "2026-11-30T13:00:00.000Z", endAt: "2026-11-30T13:30:00.000Z" }),
    meeting("cancelled", { eventStatus: "cancelled" }),
    meeting("demo", { sourceType: "demo" }),
    meeting("busy", { sourceType: "blocked_time" }),
    meeting("someone-else", { ownerUserId: "u2" }),
    // Booked by u1 but owned by u2: credit goes to the owner.
    meeting("owned-by-u2", { createdByUserId: "u1", ownerUserId: "u2" }),
    meeting("yesterday", { startAt: "2026-11-29T08:00:00.000Z", endAt: "2026-11-29T08:30:00.000Z" }),
  ];
  const completed = completedMeetingsInRange(events, { userId: "u1", ...day, now, timeZone: tz });
  assert.deepEqual(
    completed.map((item) => [item.id, item.completedBy]),
    [
      ["held-utc", "time_passed"],
      ["duration", "time_passed"],
      ["held-wall", "time_passed"],
      ["logged", "logged"],
    ],
  );
  assert.deepEqual(
    completedMeetingsInRange(events, { userId: "u2", ...day, now, timeZone: tz }).map((item) => item.id),
    ["someone-else", "owned-by-u2"],
  );
  // Without an owner the creator is credited.
  assert.deepEqual(
    completedMeetingsInRange([meeting("legacy", { ownerUserId: undefined })], { userId: "u1", ...day, now, timeZone: tz })
      .map((item) => item.id),
    ["legacy"],
  );
  // Later the same day the 10:45 meeting has ended too.
  const evening = Date.parse("2026-11-30T16:00:00.000Z");
  const ids = completedMeetingsInRange(events, { userId: "u1", ...day, now: evening, timeZone: tz }).map((item) => item.id);
  assert.ok(ids.includes("in-progress") && ids.includes("later-today") && ids.includes("one-hour-default"));
});

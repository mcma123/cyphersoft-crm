import assert from "node:assert/strict";
import test from "node:test";

import {
  EMAIL_ERROR_CATEGORY_LABELS,
  ResendSendError,
  bucketKey,
  bucketKeysInRange,
  bucketLabel,
  buildEmailReport,
  canSeeAllEmailReports,
  classifyEmailError,
  emailErrorDetails,
  emailLogMatchesSearch,
  normalizeEmailLogKinds,
  normalizeEmailLogSearch,
  resolveEmailReportRange,
  toResendSendError,
  type EmailLogReportRow,
} from "../convex/emailLog.lib.ts";

test("toResendSendError keeps the Resend code and status", () => {
  const error = toResendSendError({ message: " Too many requests ", name: "rate_limit_exceeded", statusCode: 429 });
  assert.ok(error instanceof ResendSendError);
  assert.equal(error.message, "Too many requests");
  assert.equal(error.code, "rate_limit_exceeded");
  assert.equal(error.statusCode, 429);

  const fallback = toResendSendError(null);
  assert.equal(fallback.message, "Resend did not return an email ID.");
  assert.equal(fallback.code, null);
  assert.equal(fallback.statusCode, null);
});

test("emailErrorDetails keeps code and status from Resend and plain errors", () => {
  assert.deepEqual(emailErrorDetails(toResendSendError({ message: "Daily quota", name: "daily_quota_exceeded", statusCode: 429 })), {
    errorCode: "daily_quota_exceeded",
    errorStatus: 429,
    errorMessage: "Daily quota",
  });
  assert.deepEqual(emailErrorDetails({ message: "Bad", code: "validation_error", statusCode: 422 }), {
    errorCode: "validation_error",
    errorStatus: 422,
    errorMessage: "Bad",
  });
  assert.deepEqual(emailErrorDetails(new Error("Boom")), { errorCode: null, errorStatus: null, errorMessage: "Boom" });
  assert.equal(emailErrorDetails("x".repeat(2000)).errorMessage.length, 1000);
});

test("classifyEmailError: rate limit by code, status, and message", () => {
  assert.equal(classifyEmailError({ code: "rate_limit_exceeded" }), "rate_limit");
  assert.equal(classifyEmailError({ status: 429 }), "rate_limit");
  assert.equal(classifyEmailError({ message: "Too many requests. You can only make 2 requests per second." }), "rate_limit");
  assert.equal(classifyEmailError({ message: "Rate limit exceeded" }), "rate_limit");
  assert.equal(EMAIL_ERROR_CATEGORY_LABELS.rate_limit, "Resend rate limit exceeded");
});

test("classifyEmailError: quotas, validation, sender, test mode, suppression, other", () => {
  assert.equal(classifyEmailError({ code: "daily_quota_exceeded", status: 429 }), "rate_limit"); // status 429 wins
  assert.equal(classifyEmailError({ code: "daily_quota_exceeded" }), "daily_quota");
  assert.equal(classifyEmailError({ message: "You have reached your daily sending quota." }), "daily_quota");
  assert.equal(classifyEmailError({ code: "monthly_quota_exceeded" }), "monthly_quota");
  assert.equal(classifyEmailError({ message: "Monthly quota reached" }), "monthly_quota");
  assert.equal(classifyEmailError({ code: "validation_error" }), "validation");
  assert.equal(classifyEmailError({ status: 422 }), "validation");
  assert.equal(classifyEmailError({ message: "Invalid `to` field." }), "validation");
  assert.equal(classifyEmailError({ code: "invalid_from_address" }), "invalid_sender");
  assert.equal(classifyEmailError({ status: 403 }), "invalid_sender");
  assert.equal(classifyEmailError({ message: "The example.com domain is not verified." }), "invalid_sender");
  assert.equal(
    classifyEmailError({ message: "You can only send testing emails to your own email address." }),
    "test_mode",
  );
  assert.equal(classifyEmailError({ message: "Recipient has unsubscribed." }), "suppressed");
  assert.equal(classifyEmailError({ message: "Set up your sender in Emails > Settings first." }), "missing_sender");
  assert.equal(classifyEmailError({ message: "Request timed out" }), "interrupted");
  assert.equal(classifyEmailError({ message: "Something odd happened" }), "other");
  assert.equal(classifyEmailError({}), "other");
});

test("resolveEmailReportRange presets", () => {
  const today = "2026-10-13"; // Tuesday
  assert.deepEqual(resolveEmailReportRange("today", today), { preset: "today", startDay: today, endDay: today });
  assert.equal(resolveEmailReportRange("last_7_days", today).startDay, "2026-10-07");
  assert.equal(resolveEmailReportRange("last_30_days", today).startDay, "2026-09-14");
  assert.equal(resolveEmailReportRange("this_month", today).startDay, "2026-10-01");
  assert.equal(resolveEmailReportRange("last_3_months", today).startDay, "2026-08-01");
  assert.equal(resolveEmailReportRange("this_year", today).startDay, "2026-01-01");
  assert.equal(resolveEmailReportRange("last_3_months", "2026-01-15").startDay, "2025-11-01");
});

test("resolveEmailReportRange validates custom ranges", () => {
  assert.deepEqual(resolveEmailReportRange("custom", "2026-10-13", "2026-09-01", "2026-09-30"), {
    preset: "custom",
    startDay: "2026-09-01",
    endDay: "2026-09-30",
  });
  assert.throws(() => resolveEmailReportRange("custom", "2026-10-13"), /valid start and end/);
  assert.throws(() => resolveEmailReportRange("custom", "2026-10-13", "2026-02-30", "2026-03-01"), /valid start and end/);
  assert.throws(() => resolveEmailReportRange("custom", "2026-10-13", "2026-10-02", "2026-10-01"), /cannot be after/);
  assert.throws(() => resolveEmailReportRange("custom", "2026-10-13", "2020-01-01", "2026-01-01"), /two years/);
  assert.throws(() => resolveEmailReportRange("today", "not-a-day"), /invalid/);
});

test("bucketKey: day, Monday-start week, month", () => {
  assert.equal(bucketKey("2026-10-13", "day"), "2026-10-13");
  assert.equal(bucketKey("2026-10-12", "week"), "2026-10-12"); // Monday maps to itself
  assert.equal(bucketKey("2026-10-13", "week"), "2026-10-12");
  assert.equal(bucketKey("2026-10-18", "week"), "2026-10-12"); // Sunday maps to the previous Monday
  assert.equal(bucketKey("2026-11-01", "week"), "2026-10-26"); // across a month boundary
  assert.equal(bucketKey("2026-10-13", "month"), "2026-10");
  assert.equal(bucketLabel("2026-10", "month"), "Oct 2026");
  assert.equal(bucketLabel("2026-10-12", "week"), "Week of 12 Oct");
  assert.equal(bucketLabel("2026-10-13", "day"), "13 Oct");
});

test("bucketKeysInRange zero-fills every bucket", () => {
  assert.deepEqual(bucketKeysInRange("2026-10-10", "2026-10-13", "day"), [
    "2026-10-10",
    "2026-10-11",
    "2026-10-12",
    "2026-10-13",
  ]);
  assert.deepEqual(bucketKeysInRange("2026-10-01", "2026-10-13", "week"), ["2026-09-28", "2026-10-05", "2026-10-12"]);
  assert.deepEqual(bucketKeysInRange("2026-08-15", "2026-10-13", "month"), ["2026-08", "2026-09", "2026-10"]);
  assert.deepEqual(bucketKeysInRange("2026-10-13", "2026-10-01", "day"), []);
});

test("buildEmailReport aggregates totals, series, kinds, senders, and failures", () => {
  const rows: EmailLogReportRow[] = [
    { kind: "bulk", status: "sent", dayKey: "2026-10-12", senderUserId: "u1", senderName: "Ann" },
    { kind: "bulk", status: "sent", dayKey: "2026-10-12", senderUserId: "u1", senderName: "Ann" },
    {
      kind: "bulk",
      status: "failed",
      dayKey: "2026-10-12",
      senderUserId: "u1",
      senderName: "Ann",
      errorCategory: "rate_limit",
      errorMessage: "Too many requests",
    },
    {
      kind: "lead",
      status: "failed",
      dayKey: "2026-10-13",
      senderUserId: "u2",
      senderName: "Ben",
      errorCategory: "rate_limit",
      errorMessage: "Too many requests",
    },
    // No stored category: classified from the message.
    { kind: "quote", status: "failed", dayKey: "2026-10-13", senderName: "Legacy", errorMessage: "Invalid `to` field." },
  ];
  const report = buildEmailReport(rows, { period: "day", startDay: "2026-10-11", endDay: "2026-10-13" });

  assert.deepEqual(report.totals, { total: 5, sent: 2, failed: 3, successRate: 40 });
  assert.deepEqual(
    report.series.map(({ key, sent, failed, successRate }) => ({ key, sent, failed, successRate })),
    [
      { key: "2026-10-11", sent: 0, failed: 0, successRate: null },
      { key: "2026-10-12", sent: 2, failed: 1, successRate: 66.7 },
      { key: "2026-10-13", sent: 0, failed: 2, successRate: 0 },
    ],
  );
  assert.deepEqual(
    report.byKind.map(({ kind, total, sent, failed }) => ({ kind, total, sent, failed })),
    [
      { kind: "bulk", total: 3, sent: 2, failed: 1 },
      { kind: "lead", total: 1, sent: 0, failed: 1 },
      { kind: "quote", total: 1, sent: 0, failed: 1 },
    ],
  );
  assert.equal(report.bySender[0].senderKey, "u1");
  assert.equal(report.bySender.find((sender) => sender.senderName === "Legacy")?.senderKey, "name:Legacy");
  assert.deepEqual(report.byFailureCategory, [
    { category: "rate_limit", label: "Resend rate limit exceeded", count: 2 },
    { category: "validation", label: "Invalid recipient or content", count: 1 },
  ]);
  assert.deepEqual(report.topFailureReasons[0], {
    category: "rate_limit",
    message: "Too many requests",
    count: 2,
    label: "Resend rate limit exceeded",
  });

  const empty = buildEmailReport([], { period: "month", startDay: "2026-09-01", endDay: "2026-10-13" });
  assert.deepEqual(empty.totals, { total: 0, sent: 0, failed: 0, successRate: null });
  assert.deepEqual(empty.series.map((bucket) => bucket.key), ["2026-09", "2026-10"]);
});

test("canSeeAllEmailReports: only admins and sales managers", () => {
  assert.equal(canSeeAllEmailReports("admin"), true);
  assert.equal(canSeeAllEmailReports("sales_manager"), true);
  assert.equal(canSeeAllEmailReports("sales_only"), false);
  assert.equal(canSeeAllEmailReports("sales_plus_development"), false);
  assert.equal(canSeeAllEmailReports("product_stock_manager"), false);
  assert.equal(canSeeAllEmailReports(undefined), false);
});

test("email log kinds and search helpers", () => {
  assert.deepEqual(normalizeEmailLogKinds(["quote", "nope", "bulk", "quote", 3]), ["bulk", "quote"]);
  assert.deepEqual(normalizeEmailLogKinds(undefined), []);
  const search = normalizeEmailLogSearch("  Acme   High ");
  assert.equal(search, "acme high");
  const row = { recipientEmail: "a@b.co", senderName: "Ann", targetLabel: "ACME  High Organization", subject: null };
  assert.equal(emailLogMatchesSearch(row, search), true);
  assert.equal(emailLogMatchesSearch(row, normalizeEmailLogSearch("A@B.CO")), true);
  assert.equal(emailLogMatchesSearch(row, "zzz"), false);
  assert.equal(emailLogMatchesSearch(row, ""), true);
});

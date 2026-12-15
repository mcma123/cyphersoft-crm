// Unified CRM email log rules: Resend error capture/classification, report periods, and aggregation.
// Dependency-free: imported by Convex functions (including "use node" actions), the browser, and tests.

export const EMAIL_LOG_KINDS = [
  "bulk",
  "lead",
  "deal",
  "contact",
  "organization",
  "quote",
  "invoice",
  "demo_confirmation",
  "forecast_campaign",
  "calendar_meeting",
  // Internal quote/invoice approval emails sent with the Quotes bell notifications.
  "approval",
  // Sales-team email when new Meta lead-form leads reach the bucket (bucketAlertActions.ts).
  "bucket_alert",
  // Salesperson's own reminder 24 hours and 30 minutes before a meeting (meetingReminderEmailActions.ts).
  "meeting_reminder",
  // Task owner's own reminder at the task's reminder time (taskReminderEmailActions.ts).
  "task_reminder",
  // Automated notifications (notificationEmailActions.ts).
  "lead_assigned",
  "task_digest",
  "automation_approval",
  "automation_status",
  "social_failure",
  "weekly_pipeline",
  "welcome",
  "test_email",
  "chat_mention",
  // Weekly owner digest (Owner Portal).
  "owner_digest",
] as const;
export type EmailLogKind = (typeof EMAIL_LOG_KINDS)[number];

export const EMAIL_LOG_KIND_LABELS: Record<EmailLogKind, string> = {
  bulk: "Bulk email",
  lead: "Lead email",
  deal: "Deal email",
  contact: "Contact email",
  organization: "Organization email",
  quote: "Quote",
  invoice: "Invoice",
  demo_confirmation: "Demo confirmation",
  forecast_campaign: "Forecast campaign",
  calendar_meeting: "Meeting invitation",
  approval: "Approval",
  bucket_alert: "Bucket alert",
  meeting_reminder: "Meeting reminder",
  task_reminder: "Task reminder",
  lead_assigned: "Assigned to you",
  task_digest: "Daily task digest",
  automation_approval: "Automation approval",
  automation_status: "Automation decision",
  social_failure: "Social post problem",
  weekly_pipeline: "Weekly pipeline",
  welcome: "Welcome",
  test_email: "Test email",
  chat_mention: "Team Messages mention",
  owner_digest: "Weekly owner digest",
};

export type EmailLogStatus = "sent" | "failed";

export const EMAIL_ERROR_CATEGORIES = [
  "rate_limit",
  "daily_quota",
  "monthly_quota",
  "validation",
  "invalid_sender",
  "suppressed",
  "test_mode",
  "interrupted",
  "missing_sender",
  // Approval emails: the colleague has no email address set up in Emails > Settings.
  "missing_recipient",
  "other",
] as const;
export type EmailErrorCategory = (typeof EMAIL_ERROR_CATEGORIES)[number];

export const EMAIL_ERROR_CATEGORY_LABELS: Record<EmailErrorCategory, string> = {
  rate_limit: "Resend rate limit exceeded",
  daily_quota: "Daily sending quota reached",
  monthly_quota: "Monthly sending quota reached",
  validation: "Invalid recipient or content",
  invalid_sender: "Sender address or domain not verified",
  suppressed: "Recipient suppressed or unsubscribed",
  test_mode: "Blocked by test mode",
  interrupted: "Delivery interrupted",
  missing_sender: "No sender configured",
  missing_recipient: "Recipient has no email set up",
  other: "Other error",
};

export const MAX_EMAIL_ERROR_MESSAGE_LENGTH = 1000;

// Resend SDK errors arrive as `{ message, statusCode, name }`; keep all three instead of only the message.
export class ResendSendError extends Error {
  readonly code: string | null;
  readonly statusCode: number | null;
  constructor(message: string, code: string | null, statusCode: number | null) {
    super(message);
    this.name = "ResendSendError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

type ResendLikeError = { message?: unknown; name?: unknown; statusCode?: unknown } | null | undefined;

export function toResendSendError(error: ResendLikeError, fallbackMessage = "Resend did not return an email ID.") {
  const message = typeof error?.message === "string" && error.message.trim() ? error.message.trim() : fallbackMessage;
  const code = typeof error?.name === "string" && error.name.trim() ? error.name.trim() : null;
  const statusCode = typeof error?.statusCode === "number" ? error.statusCode : null;
  return new ResendSendError(message, code, statusCode);
}

export type EmailErrorDetails = {
  errorCode: string | null;
  errorStatus: number | null;
  errorMessage: string;
};

// Normalizes anything thrown by a send path into storable error fields.
export function emailErrorDetails(error: unknown): EmailErrorDetails {
  if (error instanceof ResendSendError) {
    return {
      errorCode: error.code,
      errorStatus: error.statusCode,
      errorMessage: error.message.slice(0, MAX_EMAIL_ERROR_MESSAGE_LENGTH),
    };
  }
  const candidate = error as { message?: unknown; code?: unknown; statusCode?: unknown } | null;
  const message =
    error instanceof Error
      ? error.message
      : typeof candidate?.message === "string"
        ? candidate.message
        : typeof error === "string"
          ? error
          : "The email could not be sent.";
  return {
    errorCode: typeof candidate?.code === "string" ? candidate.code : null,
    errorStatus: typeof candidate?.statusCode === "number" ? candidate.statusCode : null,
    errorMessage: (message || "The email could not be sent.").slice(0, MAX_EMAIL_ERROR_MESSAGE_LENGTH),
  };
}

// Prefers the Resend error code/status; falls back to message text for older rows without a code.
export function classifyEmailError(input: {
  code?: string | null;
  status?: number | null;
  message?: string | null;
}): EmailErrorCategory {
  const code = (input.code ?? "").toLowerCase();
  const message = (input.message ?? "").toLowerCase();
  if (code === "rate_limit_exceeded" || input.status === 429) return "rate_limit";
  if (code === "daily_quota_exceeded") return "daily_quota";
  if (code === "monthly_quota_exceeded") return "monthly_quota";
  if (code === "invalid_from_address" || code === "invalid_access" || input.status === 403) return "invalid_sender";
  if (code === "validation_error" || code === "missing_required_field" || code === "invalid_parameter" || input.status === 422)
    return "validation";

  if (/rate limit|too many requests/.test(message)) return "rate_limit";
  if (/daily (sending )?quota|daily limit/.test(message)) return "daily_quota";
  if (/monthly (sending )?quota|monthly limit/.test(message)) return "monthly_quota";
  if (/test mode|resend\.dev|testing emails/.test(message)) return "test_mode";
  if (/suppress|unsubscrib|opted out|bounced|complain/.test(message)) return "suppressed";
  if (/interrupted|timed out|timeout/.test(message)) return "interrupted";
  if (/sender|from address|domain is not verified|verify a domain|settings\s*>\s*email|emails\s*>\s*settings/.test(message))
    return /not configured|set up|choose|configure|settings\s*>/.test(message) ? "missing_sender" : "invalid_sender";
  if (/invalid|validation|is not a valid|required/.test(message)) return "validation";
  return "other";
}

// ---------- Report periods ----------

export type EmailReportPeriod = "day" | "week" | "month";

export const EMAIL_REPORT_PRESETS = [
  "today",
  "last_7_days",
  "last_30_days",
  "this_month",
  "last_3_months",
  "this_year",
  "custom",
] as const;
export type EmailReportPreset = (typeof EMAIL_REPORT_PRESETS)[number];

export const EMAIL_REPORT_PRESET_LABELS: Record<EmailReportPreset, string> = {
  today: "Today",
  last_7_days: "Last 7 days",
  last_30_days: "Last 30 days",
  this_month: "This month",
  last_3_months: "Last 3 months",
  this_year: "This year",
  custom: "Custom range",
};

export const MAX_EMAIL_REPORT_DAYS = 731;

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDayKey(value: string | null | undefined) {
  if (!value || !DAY_KEY_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

function toDayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function isDayKey(value: string) {
  return parseDayKey(value) !== null;
}

// Calendar day (YYYY-MM-DD) of an instant in the workspace time zone.
export function dayKeyInTimeZone(timestamp: number | string, timeZone: string) {
  const date = typeof timestamp === "string" ? new Date(timestamp) : new Date(timestamp);
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export type EmailReportRange = { preset: EmailReportPreset; startDay: string; endDay: string };

export function resolveEmailReportRange(
  preset: EmailReportPreset,
  todayKey: string,
  customStart?: string | null,
  customEnd?: string | null,
): EmailReportRange {
  const today = parseDayKey(todayKey);
  if (!today) throw new Error("The current report date is invalid.");
  if (preset === "custom") {
    const start = parseDayKey(customStart);
    const end = parseDayKey(customEnd);
    if (!start || !end) throw new Error("Choose a valid start and end date.");
    if (start > end) throw new Error("The start date cannot be after the end date.");
    if ((end.getTime() - start.getTime()) / 86_400_000 > MAX_EMAIL_REPORT_DAYS)
      throw new Error("Choose a range of two years or less.");
    return { preset, startDay: toDayKey(start), endDay: toDayKey(end) };
  }
  let start = today;
  if (preset === "last_7_days") start = addDays(today, -6);
  if (preset === "last_30_days") start = addDays(today, -29);
  if (preset === "this_month") start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  if (preset === "last_3_months") start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 2, 1));
  if (preset === "this_year") start = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  return { preset, startDay: toDayKey(start), endDay: todayKey };
}

// Bucket key for a day: the day itself, the Monday starting its ISO week, or YYYY-MM.
export function bucketKey(dayKey: string, period: EmailReportPeriod) {
  if (period === "month") return dayKey.slice(0, 7);
  if (period === "day") return dayKey;
  const date = parseDayKey(dayKey);
  if (!date) return dayKey;
  const weekday = (date.getUTCDay() + 6) % 7; // Monday = 0
  return toDayKey(addDays(date, -weekday));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function bucketLabel(key: string, period: EmailReportPeriod) {
  if (period === "month") {
    const [year, month] = key.split("-");
    return `${MONTHS[Number(month) - 1] ?? month} ${year}`;
  }
  const date = parseDayKey(key);
  if (!date) return key;
  const label = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  return period === "week" ? `Week of ${label}` : label;
}

// Every bucket key from start to end inclusive, so charts show zero-email periods.
export function bucketKeysInRange(startDay: string, endDay: string, period: EmailReportPeriod) {
  const start = parseDayKey(startDay);
  const end = parseDayKey(endDay);
  if (!start || !end || start > end) return [];
  const keys: string[] = [];
  const seen = new Set<string>();
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    const key = bucketKey(toDayKey(cursor), period);
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

// ---------- Aggregation ----------

export type EmailLogReportRow = {
  kind: EmailLogKind;
  status: EmailLogStatus;
  dayKey: string;
  senderUserId?: string | null;
  senderName: string;
  errorCategory?: EmailErrorCategory | null;
  errorMessage?: string | null;
};

export type EmailReport = {
  totals: { total: number; sent: number; failed: number; successRate: number | null };
  series: { key: string; label: string; sent: number; failed: number; total: number; successRate: number | null }[];
  byKind: { kind: EmailLogKind; label: string; sent: number; failed: number; total: number }[];
  bySender: { senderKey: string; senderName: string; sent: number; failed: number; total: number }[];
  byFailureCategory: { category: EmailErrorCategory; label: string; count: number }[];
  topFailureReasons: { category: EmailErrorCategory; label: string; message: string; count: number }[];
};

function rate(sent: number, total: number) {
  return total === 0 ? null : Math.round((sent / total) * 1000) / 10;
}

export function buildEmailReport(
  rows: readonly EmailLogReportRow[],
  options: { period: EmailReportPeriod; startDay: string; endDay: string },
): EmailReport {
  const buckets = new Map(
    bucketKeysInRange(options.startDay, options.endDay, options.period).map((key) => [key, { sent: 0, failed: 0 }]),
  );
  const kinds = new Map<EmailLogKind, { sent: number; failed: number }>();
  const senders = new Map<string, { senderName: string; sent: number; failed: number }>();
  const categories = new Map<EmailErrorCategory, number>();
  const reasons = new Map<string, { category: EmailErrorCategory; message: string; count: number }>();
  let sent = 0;
  let failed = 0;

  for (const row of rows) {
    const isSent = row.status === "sent";
    if (isSent) sent += 1;
    else failed += 1;
    const key = bucketKey(row.dayKey, options.period);
    const bucket = buckets.get(key) ?? { sent: 0, failed: 0 };
    if (isSent) bucket.sent += 1;
    else bucket.failed += 1;
    buckets.set(key, bucket);

    const kind = kinds.get(row.kind) ?? { sent: 0, failed: 0 };
    if (isSent) kind.sent += 1;
    else kind.failed += 1;
    kinds.set(row.kind, kind);

    const senderKey = row.senderUserId || `name:${row.senderName}`;
    const sender = senders.get(senderKey) ?? { senderName: row.senderName || "Unknown sender", sent: 0, failed: 0 };
    if (isSent) sender.sent += 1;
    else sender.failed += 1;
    senders.set(senderKey, sender);

    if (!isSent) {
      const category = row.errorCategory ?? classifyEmailError({ message: row.errorMessage });
      categories.set(category, (categories.get(category) ?? 0) + 1);
      const message = (row.errorMessage ?? "").trim() || EMAIL_ERROR_CATEGORY_LABELS[category];
      const reasonKey = `${category}|${message}`;
      const reason = reasons.get(reasonKey) ?? { category, message, count: 0 };
      reason.count += 1;
      reasons.set(reasonKey, reason);
    }
  }

  const total = sent + failed;
  return {
    totals: { total, sent, failed, successRate: rate(sent, total) },
    series: [...buckets.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, value]) => ({
        key,
        label: bucketLabel(key, options.period),
        sent: value.sent,
        failed: value.failed,
        total: value.sent + value.failed,
        successRate: rate(value.sent, value.sent + value.failed),
      })),
    byKind: [...kinds.entries()]
      .map(([kind, value]) => ({
        kind,
        label: EMAIL_LOG_KIND_LABELS[kind],
        sent: value.sent,
        failed: value.failed,
        total: value.sent + value.failed,
      }))
      .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label)),
    bySender: [...senders.entries()]
      .map(([senderKey, value]) => ({ senderKey, ...value, total: value.sent + value.failed }))
      .sort((a, b) => b.total - a.total || a.senderName.localeCompare(b.senderName)),
    byFailureCategory: [...categories.entries()]
      .map(([category, count]) => ({ category, label: EMAIL_ERROR_CATEGORY_LABELS[category], count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    topFailureReasons: [...reasons.values()]
      .map((reason) => ({ ...reason, label: EMAIL_ERROR_CATEGORY_LABELS[reason.category] }))
      .sort((a, b) => b.count - a.count || a.message.localeCompare(b.message))
      .slice(0, 10),
  };
}

// ---------- Report access and log search ----------

/** Admins and sales managers see every sender's emails; everyone else only their own. Same rule as Reports. */
export function canSeeAllEmailReports(profileKey: string | null | undefined) {
  return profileKey === "admin" || profileKey === "sales_manager";
}

export function isEmailLogKind(value: unknown): value is EmailLogKind {
  return typeof value === "string" && (EMAIL_LOG_KINDS as readonly string[]).includes(value);
}

/** Valid, de-duplicated kinds in canonical order; an empty result means "every kind". */
export function normalizeEmailLogKinds(values: readonly unknown[] | null | undefined): EmailLogKind[] {
  const requested = new Set((values ?? []).filter(isEmailLogKind));
  return EMAIL_LOG_KINDS.filter((kind) => requested.has(kind));
}

export const MAX_EMAIL_LOG_SEARCH_LENGTH = 100;

export function normalizeEmailLogSearch(value: string | null | undefined) {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, MAX_EMAIL_LOG_SEARCH_LENGTH);
}

export type EmailLogSearchFields = {
  recipientEmail: string;
  recipientName?: string | null;
  subject?: string | null;
  senderName: string;
  senderEmail?: string | null;
  targetLabel?: string | null;
};

/** Case-insensitive substring match over recipient, subject, sender, and linked record; `search` must be normalized. */
export function emailLogMatchesSearch(row: EmailLogSearchFields, search: string) {
  if (!search) return true;
  return [row.recipientEmail, row.recipientName, row.subject, row.senderName, row.senderEmail, row.targetLabel].some(
    (field) => typeof field === "string" && field.toLowerCase().replace(/\s+/g, " ").includes(search),
  );
}

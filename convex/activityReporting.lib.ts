export const ACTIVITY_REPORT_PAGE_SIZE = 30;

function localPartsAt(timestamp: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.get("year")),
    month: Number(values.get("month")),
    day: Number(values.get("day")),
    hour: Number(values.get("hour")),
    minute: Number(values.get("minute")),
    second: Number(values.get("second")),
  };
}

function localDateTimeToUtc(date: string, time: string, timeZone: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute, second] = time.split(":").map(Number);
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let candidate = desiredUtc;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const observed = localPartsAt(candidate, timeZone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
    );
    const adjustment = desiredUtc - observedAsUtc;
    candidate += adjustment;
    if (adjustment === 0) break;
  }

  return new Date(candidate).toISOString();
}

function nextDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

export function activityUtcRange(dateFrom: string, dateTo: string, timeZone: string) {
  return {
    startAt: localDateTimeToUtc(dateFrom, "00:00:00", timeZone),
    endAtExclusive: localDateTimeToUtc(nextDateKey(dateTo), "00:00:00", timeZone),
  };
}

export function paginateActivityReport<T>(records: T[], cursor?: string) {
  const offset = cursor && /^\d+$/.test(cursor) ? Number(cursor) : 0;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new Error("Activity report cursor is invalid.");
  }
  const rows = records.slice(offset, offset + ACTIVITY_REPORT_PAGE_SIZE);
  const nextOffset = offset + rows.length;
  return {
    rows,
    continueCursor: nextOffset < records.length ? String(nextOffset) : null,
    isDone: nextOffset >= records.length,
  };
}

export function reconcileActivityCounts(recordedTotal: number, identifiedTotal: number) {
  return {
    recordedTotal,
    identifiedTotal,
    unspecifiedTotal: Math.max(0, recordedTotal - identifiedTotal),
    identifiedOverage: Math.max(0, identifiedTotal - recordedTotal),
  };
}

// Internal emails (approval requests, bucket alerts, salesperson meeting reminders) and automatic booking confirmations and
// reminders are not counted as a person's customer emails; meeting invitations they send are.
const INTERNAL_EMAIL_KINDS = new Set([
  "approval",
  "bucket_alert",
  "meeting_reminder",
  "task_reminder",
  "lead_assigned",
  "task_digest",
  "automation_approval",
  "automation_status",
  "social_failure",
  "weekly_pipeline",
  "welcome",
  "test_email",
  "chat_mention",
  "owner_digest",
]);

export function isCustomerEmailSent(row: { kind: string; status: string; sourceRef: string }) {
  if (row.status !== "sent" || INTERNAL_EMAIL_KINDS.has(row.kind)) return false;
  if (row.kind === "calendar_meeting") return row.sourceRef.startsWith("calendar_invitation:");
  return true;
}

// Bulk = Emails > Send / "Email selected" sends and Forecast campaign sends. Every other customer
// email (Lead/Deal/Contact/Organization, quotes, invoices, demo confirmations, invitations) is individual.
// Both are counted per recipient (one email log row each).
const BULK_EMAIL_KINDS = new Set(["bulk", "forecast_campaign"]);

export function isBulkCustomerEmail(row: { kind: string; status: string; sourceRef: string }) {
  return isCustomerEmailSent(row) && BULK_EMAIL_KINDS.has(row.kind);
}

export function splitCustomerEmails<T extends { kind: string; status: string; sourceRef: string }>(rows: T[]) {
  const bulk: T[] = [];
  const individual: T[] = [];
  for (const row of rows) {
    if (!isCustomerEmailSent(row)) continue;
    (BULK_EMAIL_KINDS.has(row.kind) ? bulk : individual).push(row);
  }
  return { bulk, individual };
}

export const EMAIL_KIND_LABELS: Record<string, string> = {
  bulk: "Bulk email",
  lead: "Lead email",
  deal: "Deal email",
  contact: "Contact email",
  organization: "Organization email",
  quote: "Quote",
  invoice: "Invoice",
  demo_confirmation: "Demo confirmation",
  forecast_campaign: "Campaign email",
  calendar_meeting: "Meeting invitation",
};

// ---------------------------------------------------------------------------------------------
// WhatsApp. "Bulk WhatsApp Sent" counts WhatsApp > Send messages (crm_whatsapp_messages) per
// recipient once WhatsApp accepted them (sent, delivered, read or replied; pending/failed and test-mode
// skips never count), on the day they were sent. "WhatsApp Sent" counts one-to-one Responses sends
// (crm_whatsapp_sent_log, written only on success).

const ACCEPTED_WHATSAPP_STATUSES = new Set(["sent", "delivered", "read", "replied"]);

/** Bulk sends are queued up to this long before they go out, so the index read starts this early. */
export const BULK_WHATSAPP_QUEUE_MS = 24 * 60 * 60 * 1000;

/** When a bulk WhatsApp went out: its send time, else when it was queued. */
export function bulkWhatsAppSentAt(row: { sentAt?: string | null; createdAt: string }) {
  return row.sentAt || row.createdAt;
}

/** Accepted bulk WhatsApps sent in [startAt, endAtExclusive), newest first. */
export function acceptedBulkWhatsAppsInRange<
  T extends { status: string; sentAt?: string | null; createdAt: string },
>(rows: T[], startAt: string, endAtExclusive: string) {
  return rows
    .filter((row) => {
      if (!ACCEPTED_WHATSAPP_STATUSES.has(row.status)) return false;
      const at = bulkWhatsAppSentAt(row);
      return at >= startAt && at < endAtExclusive;
    })
    .sort((left, right) => bulkWhatsAppSentAt(right).localeCompare(bulkWhatsAppSentAt(left)));
}

export const WHATSAPP_STATUS_LABELS: Record<string, string> = {
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  replied: "Replied",
};

/**
 * Quotes whose latest approval falls in [startAt, endAtExclusive), newest first. Legacy PDF
 * imports are stamped approved at import time, which is not a review, so they never count.
 */
export function approvedQuotesInRange<
  T extends { reviewStatus?: string | null; reviewedAt?: string | null; importSource?: string | null },
>(quotes: T[], startAt: string, endAtExclusive: string) {
  return quotes
    .filter(
      (quote) =>
        quote.reviewStatus === "approved" &&
        quote.importSource !== "legacy_pdf" &&
        !!quote.reviewedAt &&
        quote.reviewedAt >= startAt &&
        quote.reviewedAt < endAtExclusive,
    )
    .sort((left, right) => right.reviewedAt!.localeCompare(left.reviewedAt!));
}

// Completed demos split by where their lead came from. Keys ignore case, spaces and punctuation, so
// "Drop off", "Drop-Off" and "Expo Event" match the listed "Drop-off" and "Expo/Event".
const REP_SOURCED_DEMO_KEYS = new Set([
  "coldcall",
  "dropoff",
  "internalreferral",
  "externalreferral",
  "expoevent",
  "expo",
]);
const SYSTEM_SOURCED_DEMO_KEYS = new Set([
  "meta",
  "metaads",
  "facebook",
  "facebookads",
  "instagram",
  "instagramads",
  "google",
  "googleads",
  "metagoogleleads",
  "websitelead",
  "website",
  "emailoutreach",
]);

export type DemoSourceClass = "system" | "rep";

/** System Sourced = Meta, Google ads, Website Lead, Email outreach; Rep Sourced = Cold call, Drop-off, referrals, Expo/Event. */
export function demoSourceClass(source: string | null | undefined): DemoSourceClass | null {
  const key = (source ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (REP_SOURCED_DEMO_KEYS.has(key)) return "rep";
  if (SYSTEM_SOURCED_DEMO_KEYS.has(key)) return "system";
  return null;
}

/** Demos the user completed (as salesperson) on a day in [dateFrom, dateTo], newest first. */
export function completedDemosInRange<
  T extends { status: string; salespersonUserId?: string | null; completedDate?: string | null },
>(demos: T[], userId: string, dateFrom: string, dateTo: string) {
  return demos
    .filter(
      (demo) =>
        demo.status === "Completed" &&
        demo.salespersonUserId === userId &&
        !!demo.completedDate &&
        demo.completedDate >= dateFrom &&
        demo.completedDate <= dateTo,
    )
    .sort((left, right) => right.completedDate!.localeCompare(left.completedDate!));
}

/**
 * Meetings Booked: Calendar meetings (New meeting, or Schedule Meeting on a record) the user created
 * in [startAt, endAtExclusive), newest first. Demo meetings count as demos; cancelled meetings don't count.
 */
// A meeting counts on the day it was booked (createdAt) for whoever booked it. One recorded after it
// happened (calendar.recordPastMeeting sets recordedHeldAt) counts on the day it took place, for the
// salesperson who held it (ownerUserId), even when someone else (e.g. an admin) recorded it.
export function bookedMeetingsInRange<
  T extends {
    sourceType: string;
    createdByUserId: string;
    ownerUserId?: string | null;
    createdAt: string;
    eventStatus?: string | null;
    recordedHeldAt?: string | null;
  },
>(events: T[], userId: string, startAt: string, endAtExclusive: string) {
  const bookedAt = (event: T) => event.recordedHeldAt || event.createdAt;
  const creditedTo = (event: T) =>
    event.recordedHeldAt ? event.ownerUserId || event.createdByUserId : event.createdByUserId;
  return events
    .filter(
      (event) =>
        event.sourceType === "meeting" &&
        creditedTo(event) === userId &&
        event.eventStatus !== "cancelled" &&
        bookedAt(event) >= startAt &&
        bookedAt(event) < endAtExclusive,
    )
    .sort((left, right) => bookedAt(right).localeCompare(bookedAt(left)));
}

/**
 * Epoch ms of a stored calendar time. Provider meetings store UTC instants ("…Z"); manual and
 * recorded meetings store workspace wall time ("YYYY-MM-DDTHH:mm"), which must not be read as UTC.
 */
export function calendarTimeMs(value: string | null | undefined, timeZone: string) {
  if (!value) return NaN;
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(value)) return Date.parse(value);
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return NaN;
  return Date.parse(localDateTimeToUtc(match[1], `${match[2]}:${match[3]}:00`, timeZone));
}

/** When a meeting ends: its end time, else start + duration, else start + 1 hour (NaN if unknown). */
export function meetingEndMs(
  event: { startAt: string; endAt?: string | null; durationMinutes?: number | null },
  timeZone: string,
) {
  const end = calendarTimeMs(event.endAt, timeZone);
  if (!Number.isNaN(end)) return end;
  const start = calendarTimeMs(event.startAt, timeZone);
  return start + (event.durationMinutes && event.durationMinutes > 0 ? event.durationMinutes : 60) * 60_000;
}

/**
 * Meetings Completed: Calendar meetings (not demos, blocks or tasks; not cancelled) that either
 * were logged afterwards (Record past meeting: counts on recordedHeldAt) or whose time has passed
 * (counts on its start once it has ended). Credited to the meeting's owner, else its creator.
 * Returns the meetings completed in [startAt, endAtExclusive), newest first.
 */
export function completedMeetingsInRange<
  T extends {
    sourceType: string;
    createdByUserId: string;
    ownerUserId?: string | null;
    startAt: string;
    endAt?: string | null;
    durationMinutes?: number | null;
    eventStatus?: string | null;
    recordedHeldAt?: string | null;
  },
>(
  events: T[],
  options: { userId: string; startAt: string; endAtExclusive: string; now: number; timeZone: string },
) {
  const fromMs = Date.parse(options.startAt);
  const toMs = Date.parse(options.endAtExclusive);
  const completed: Array<T & { completedAtMs: number; completedBy: "logged" | "time_passed" }> = [];
  for (const event of events) {
    if (event.sourceType !== "meeting" || event.eventStatus === "cancelled") continue;
    if ((event.ownerUserId || event.createdByUserId) !== options.userId) continue;
    let completedAtMs: number;
    let completedBy: "logged" | "time_passed";
    if (event.recordedHeldAt) {
      completedAtMs = Date.parse(event.recordedHeldAt);
      completedBy = "logged";
    } else {
      if (!(meetingEndMs(event, options.timeZone) <= options.now)) continue;
      completedAtMs = calendarTimeMs(event.startAt, options.timeZone);
      completedBy = "time_passed";
    }
    if (Number.isNaN(completedAtMs) || completedAtMs < fromMs || completedAtMs >= toMs) continue;
    completed.push({ ...event, completedAtMs, completedBy });
  }
  return completed.sort((left, right) => right.completedAtMs - left.completedAtMs);
}

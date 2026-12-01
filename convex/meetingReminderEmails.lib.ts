// Salesperson reminder emails: 24 hours and 30 minutes before each of their meetings and demos
// (the same meetings the CRM pop-ups show). Import-free so Node tests can load it; the stage rule
// mirrors `dueReminderStage` in bookingReminders.lib.ts.

export type ReminderStage = "24h" | "30m";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const HALF_HOUR_MS = 30 * MINUTE_MS;
// The day-before email only goes out while the meeting is still about a day away (at least 20 hours),
// so a meeting booked this morning for this afternoon never gets a "day before" email.
export const DAY_BEFORE_MIN_LEAD_MS = 20 * 60 * MINUTE_MS;

/**
 * Which reminder email is due now for a meeting at `startAt`: "24h" (about a day before), "30m"
 * (in the last 30 minutes), or null. Only the nearest stage fires. `sent24For`/`sent30For` are the
 * start times each stage was already emailed for, so a rescheduled meeting is emailed again.
 */
export function salespersonReminderStage(input: {
  startAt: string;
  now: number;
  sent24For?: string | null;
  sent30For?: string | null;
}): ReminderStage | null {
  const start = Date.parse(input.startAt);
  if (!Number.isFinite(start)) return null;
  const remaining = start - input.now;
  if (remaining <= 0 || remaining > DAY_MS) return null;
  if (remaining <= HALF_HOUR_MS) return input.sent30For === input.startAt ? null : "30m";
  if (remaining < DAY_BEFORE_MIN_LEAD_MS) return null;
  return input.sent24For === input.startAt ? null : "24h";
}

/** Log sourceRef and Resend idempotency key: one email per user, meeting, stage, and start time. */
export function meetingReminderSourceRef(userId: string, meetingId: string, stage: ReminderStage, startMs: number) {
  return `meeting_reminder:${userId}:${meetingId}:${stage}:${startMs}`;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Subject and body of a salesperson's reminder. `when` is the formatted local date and time, `zone` the time zone label. */
export function salespersonReminderEmail(input: {
  stage: ReminderStage;
  recipientName: string;
  title: string;
  when: string;
  zone: string;
  joinUrl?: string | null;
  calendarUrl?: string | null;
}) {
  const firstName = input.recipientName.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const title = input.title.trim() || "Meeting";
  // The date and time are always spelled out, so a meeting booked at short notice is never misdescribed.
  const subject = input.stage === "24h" ? `Reminder: ${title}, ${input.when}` : `Starting soon: ${title}, ${input.when}`;
  const line =
    input.stage === "24h"
      ? `this is a reminder that you have ${title} on ${input.when} (${input.zone} time).`
      : `${title} starts soon, on ${input.when} (${input.zone} time).`;
  const text = [
    greeting,
    line,
    input.joinUrl ? `Join the meeting: ${input.joinUrl}` : "",
    input.calendarUrl ? `Open your CRM calendar: ${input.calendarUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const link = (href: string, label: string) =>
    `<p style="margin:0 0 12px"><a href="${escapeHtml(href)}" style="color:#2563eb">${escapeHtml(label)}</a></p>`;
  const html =
    `<p style="margin:0 0 12px">${escapeHtml(greeting)}</p>` +
    `<p style="margin:0 0 12px">${escapeHtml(line)}</p>` +
    (input.joinUrl ? link(input.joinUrl, "Join the meeting") : "") +
    (input.calendarUrl ? link(input.calendarUrl, "Open your CRM calendar") : "");
  return { subject, text, html };
}

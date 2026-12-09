// Salesperson reminder emails: 24 hours and 30 minutes before each of their meetings and demos
// (the same meetings the CRM pop-ups show). Imports only the pure email layout, so Node tests can
// load it; the stage rule mirrors `dueReminderStage` in bookingReminders.lib.ts.
import { DEFAULT_EMAIL_BRAND, renderNotificationEmail, type EmailBrand } from "./emailLayout.lib.ts";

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

/** Subject and body of a salesperson's reminder. `when` is the formatted local date and time, `zone` the time zone label. */
export function salespersonReminderEmail(input: {
  stage: ReminderStage;
  recipientName: string;
  title: string;
  when: string;
  zone: string;
  joinUrl?: string | null;
  calendarUrl?: string | null;
  brand?: EmailBrand;
  settingsUrl?: string | null;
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
  return renderNotificationEmail(
    {
      subject,
      preheader: `${title}, ${input.when}`,
      heading: input.stage === "24h" ? `Tomorrow: ${title}` : `Starting soon: ${title}`,
      intro: [greeting, line],
      rows: [
        { label: "When", value: `${input.when} (${input.zone})` },
        ...(input.joinUrl ? [{ label: "Join the meeting", value: input.joinUrl, href: input.joinUrl }] : []),
      ],
      button: input.joinUrl
        ? { label: "Join the meeting", href: input.joinUrl }
        : input.calendarUrl
          ? { label: "Open your CRM calendar", href: input.calendarUrl }
          : null,
      ...(input.joinUrl && input.calendarUrl
        ? { sections: [{ rows: [{ label: "CRM calendar", value: "Open your CRM calendar", href: input.calendarUrl }] }] }
        : {}),
      footerNote: "Reminders for your meetings and demos in the CRM.",
    },
    input.brand ?? DEFAULT_EMAIL_BRAND,
    { settingsUrl: input.settingsUrl },
  );
}

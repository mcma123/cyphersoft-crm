// Reminder emails to people who booked a meeting through a booking link (/book or /meet): one 24 hours
// before and one 30 minutes before, to the booker only. Imports only the pure email layout, so Node
// tests can load it.
import { DEFAULT_EMAIL_BRAND, renderNotificationEmail, type EmailBrand } from "./emailLayout.lib.ts";

export type ReminderStage = "24h" | "30m";

const MINUTE_MS = 60_000;
export const REMINDER_LEAD_MS: Record<ReminderStage, number> = {
  "24h": 24 * 60 * MINUTE_MS,
  "30m": 30 * MINUTE_MS,
};

/**
 * Which reminder is due now for a meeting at `startAt`, if any. A stage is sent once per meeting
 * time (`sent24For` / `sent30For` hold the start it was sent for, so a reschedule sends it again).
 * A stage is skipped when the meeting was booked inside its window (the confirmation just went out),
 * and only the nearest stage fires, so a missed 24-hour window never sends a late "tomorrow" email.
 */
export function dueReminderStage(input: {
  startAt: string;
  bookedAt?: string | null;
  now: number;
  sent24For?: string | null;
  sent30For?: string | null;
}): ReminderStage | null {
  const start = Date.parse(input.startAt);
  if (!Number.isFinite(start)) return null;
  const remaining = start - input.now;
  if (remaining <= 0 || remaining > REMINDER_LEAD_MS["24h"]) return null;
  const booked = input.bookedAt ? Date.parse(input.bookedAt) : Number.NaN;
  const bookedAhead = Number.isFinite(booked) ? start - booked : Number.POSITIVE_INFINITY;
  const stage: ReminderStage = remaining <= REMINDER_LEAD_MS["30m"] ? "30m" : "24h";
  if (bookedAhead <= REMINDER_LEAD_MS[stage]) return null;
  const sentFor = stage === "24h" ? input.sent24For : input.sent30For;
  return sentFor === input.startAt ? null : stage;
}

/**
 * Subject and body of a reminder. `when` is the formatted local time, `zone` the time zone label,
 * `companyName` the live Company Profile name.
 */
export function reminderEmail(input: {
  stage: ReminderStage;
  companyName: string;
  recipientName: string;
  salespersonName: string;
  when: string;
  zone: string;
  joinUrl?: string | null;
  brand?: EmailBrand;
}) {
  const firstName = input.recipientName.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const company = input.companyName.trim();
  const withWhom = input.salespersonName.trim()
    ? `${company} and ${input.salespersonName.trim()}`
    : company;
  const time = `${input.when} (${input.zone} time)`;
  // The date is always spelled out, so a reschedule never makes the wording wrong.
  const subject =
    input.stage === "24h"
      ? `Reminder: your meeting with ${company}`
      : `Reminder: your meeting with ${company} starts soon`;
  const line = `please remember your meeting with ${withWhom} on ${time}.`;
  // Sent to customers: the company's brand, no CRM notification-settings link.
  return renderNotificationEmail(
    {
      subject,
      preheader: `Your meeting with ${withWhom}, ${input.when}`,
      heading: input.stage === "24h" ? `Your meeting with ${company}` : `Your meeting with ${company} starts soon`,
      intro: [greeting, line],
      rows: [
        { label: "When", value: time },
        ...(input.joinUrl ? [{ label: "Join with Google Meet", value: input.joinUrl, href: input.joinUrl }] : []),
      ],
      button: input.joinUrl ? { label: "Join the meeting", href: input.joinUrl } : null,
    },
    input.brand ?? { ...DEFAULT_EMAIL_BRAND, companyName: company || DEFAULT_EMAIL_BRAND.companyName, signOff: company || DEFAULT_EMAIL_BRAND.signOff },
  );
}

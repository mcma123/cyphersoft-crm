// Reminder emails to people who booked a meeting through a booking link (/book or /meet): one 24 hours
// before and one 30 minutes before, to the booker only. Import-free so Node tests can load it.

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

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
  const text = `${greeting}\n\n${line}${input.joinUrl ? `\n\nJoin with Google Meet: ${input.joinUrl}` : ""}`;
  const html =
    `<p style="margin:0 0 12px">${escapeHtml(greeting)}</p>` +
    `<p style="margin:0 0 12px">${escapeHtml(line)}</p>` +
    (input.joinUrl
      ? `<p style="margin:0 0 12px"><a href="${escapeHtml(input.joinUrl)}" style="color:#2563eb">Join with Google Meet</a></p>`
      : "");
  return { subject, text, html };
}

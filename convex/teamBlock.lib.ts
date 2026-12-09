// Emails telling everyone that time was blocked (or freed) for the whole team on the Calendar.
// Imports only the pure email layout, so Convex functions and node tests share it.
import { DEFAULT_EMAIL_BRAND, renderNotificationEmail, type EmailBrand } from "./emailLayout.lib.ts";

export function teamBlockEmail(input: {
  kind: "blocked" | "removed";
  recipientName: string;
  blockedByName: string;
  title: string;
  /** e.g. "Friday, 13 November 2026, 10:00–11:00" or "Friday, 13 November 2026 (all day)". */
  when: string;
  zone: string;
  joinUrl?: string | null;
  crmUrl?: string | null;
  calendarAttached?: boolean;
  brand?: EmailBrand;
}) {
  const firstName = input.recipientName.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const by = input.blockedByName.trim() || "A colleague";
  const title = input.title.trim() || "Busy";
  const removed = input.kind === "removed";
  const subject = (removed ? `Team time freed: ${title}, ${input.when}` : `Team time blocked: ${title}, ${input.when}`)
    .replace(/[\r\n]+/g, " ")
    .slice(0, 200);
  const line = removed
    ? `${by} removed the whole-team block "${title}" on ${input.when} (${input.zone} time). That time is free again.`
    : `${by} blocked out ${input.when} (${input.zone} time) for the whole team: ${title}. Nobody can be booked then, including on client booking links.`;
  const notes = removed
    ? []
    : [
        input.joinUrl ? `Join the meeting: ${input.joinUrl}` : "",
        input.calendarAttached ? "A calendar invitation is attached, so it shows in your calendar." : "",
      ].filter(Boolean);
  const text = [greeting, line, ...notes, input.crmUrl ? `View it in the CRM: ${input.crmUrl}` : ""]
    .filter(Boolean)
    .join("\n\n");
  const { html } = renderNotificationEmail(
    {
      subject,
      preheader: line,
      heading: removed ? `Team time freed: ${title}` : `Team time blocked: ${title}`,
      intro: [greeting, line],
      rows: [
        { label: "When", value: `${input.when} (${input.zone})` },
        ...(!removed && input.joinUrl ? [{ label: "Join the meeting", value: input.joinUrl, href: input.joinUrl }] : []),
      ],
      sections:
        !removed && input.calendarAttached ? [{ paragraphs: ["A calendar invitation is attached, so it shows in your calendar."] }] : [],
      button: input.crmUrl ? { label: "View it in the CRM", href: input.crmUrl } : null,
      footerNote: "Sent to the whole team when time is blocked on the CRM calendar.",
    },
    input.brand ?? DEFAULT_EMAIL_BRAND,
  );
  return { subject, text, html };
}

/** Log sourceRef and Resend idempotency key: one email per person per change. */
export function teamBlockSourceRef(eventId: string, kind: "blocked" | "removed", userId: string) {
  return `team_block:${eventId}:${kind}:${userId}`;
}

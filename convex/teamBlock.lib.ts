// Emails telling everyone that time was blocked (or freed) for the whole team on the Calendar.
// Import-free so Convex functions and node tests share it.

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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
  const paragraph = (value: string) => `<p style="margin:0 0 12px">${escapeHtml(value)}</p>`;
  const link = (href: string, label: string) =>
    `<p style="margin:0 0 12px"><a href="${escapeHtml(href)}" style="color:#2563eb">${escapeHtml(label)}</a></p>`;
  const html =
    paragraph(greeting) +
    paragraph(line) +
    (removed || !input.joinUrl ? "" : link(input.joinUrl, "Join the meeting")) +
    (!removed && input.calendarAttached
      ? paragraph("A calendar invitation is attached, so it shows in your calendar.")
      : "") +
    (input.crmUrl ? link(input.crmUrl, "View it in the CRM") : "");
  return {
    subject,
    text,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111827">${html}</div>`,
  };
}

/** Log sourceRef and Resend idempotency key: one email per person per change. */
export function teamBlockSourceRef(eventId: string, kind: "blocked" | "removed", userId: string) {
  return `team_block:${eventId}:${kind}:${userId}`;
}

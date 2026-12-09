// "Add to my calendar" links for meeting emails (added-to-meeting notices, booking confirmations and
// reminders, meeting invitations, demo confirmations, team reminders). Google Calendar and Outlook
// on the web (Microsoft 365 / Outlook.com) open a prefilled event; desktop Outlook, Apple and other
// calendars use the attached invite.ics. Import-free so
// Convex functions and node tests share it.

export type CalendarEventInput = {
  title: string;
  /** UTC instant (ISO). */
  startAt: string;
  /** UTC instant (ISO); defaults to an hour after the start. */
  endAt?: string | null;
  details?: string | null;
  location?: string | null;
};

export type CalendarLinks = { google: string; outlook: string };

const DEFAULT_MINUTES = 60;

function instants(input: CalendarEventInput) {
  const start = new Date(input.startAt);
  const parsedEnd = input.endAt ? new Date(input.endAt) : null;
  const end =
    parsedEnd && Number.isFinite(parsedEnd.getTime()) && parsedEnd > start
      ? parsedEnd
      : new Date(start.getTime() + DEFAULT_MINUTES * 60_000);
  return { start, end };
}

/** 2026-11-10T09:00:00.000Z -> 20261110T090000Z */
function compactUtc(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function details(input: CalendarEventInput) {
  return [input.details?.trim(), input.location?.trim() ? `Join: ${input.location.trim()}` : ""]
    .filter(Boolean)
    .join("\n\n");
}

export function googleCalendarUrl(input: CalendarEventInput) {
  const { start, end } = instants(input);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: input.title.trim() || "Meeting",
    dates: `${compactUtc(start)}/${compactUtc(end)}`,
  });
  const body = details(input);
  if (body) params.set("details", body);
  if (input.location?.trim()) params.set("location", input.location.trim());
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function outlookCalendarUrl(input: CalendarEventInput) {
  const { start, end } = instants(input);
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: input.title.trim() || "Meeting",
    startdt: start.toISOString(),
    enddt: end.toISOString(),
  });
  const body = details(input);
  if (body) params.set("body", body);
  if (input.location?.trim()) params.set("location", input.location.trim());
  return `https://outlook.office.com/calendar/0/deeplink/compose?${params.toString()}`;
}

/** Null when the start time is missing or invalid, so callers can pass the result straight through. */
export function calendarLinks(input: CalendarEventInput | null | undefined): CalendarLinks | null {
  if (!input?.startAt || !Number.isFinite(Date.parse(input.startAt))) return null;
  return { google: googleCalendarUrl(input), outlook: outlookCalendarUrl(input) };
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function addToCalendarHtml(links: CalendarLinks | null | undefined) {
  if (!links) return "";
  const link = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" style="color:#2563eb">${label}</a>`;
  return `<p style="margin:0 0 12px"><strong>Add to my calendar:</strong> ${link(links.google, "Google Calendar")} · ${link(links.outlook, "Outlook on the web")}</p>`;
}

export function addToCalendarText(links: CalendarLinks | null | undefined) {
  if (!links) return "";
  return `Add to my calendar:\nGoogle Calendar: ${links.google}\nOutlook on the web: ${links.outlook}`;
}

/**
 * Adds the links to an already built email. When the HTML is wrapped in one styled <div> (or a
 * <body>), the block goes inside it so it keeps the email's font.
 */
export function withCalendarLinks<T extends { text: string; html: string }>(
  email: T,
  links: CalendarLinks | null | undefined,
  /** Also says an invite.ics is attached (for senders whose email body doesn't already say so). */
  options?: { inviteAttached?: boolean },
): T {
  if (!links) return email;
  const note = options?.inviteAttached ? INVITE_ATTACHED_TEXT : "";
  const block =
    addToCalendarHtml(links) + (note ? `<p style="margin:0 0 12px;color:#4b5563">${escapeHtml(note)}</p>` : "");
  // Branded layout (emailLayout.lib.ts): inside the card, where the layout leaves a slot.
  const html = email.html.includes("<!--crm-extra-->")
    ? email.html.replace("<!--crm-extra-->", `${block}<!--crm-extra-->`)
    : /<\/body>/i.test(email.html)
    ? email.html.replace(/<\/body>/i, `${block}</body>`)
    : /<\/div>\s*$/.test(email.html)
      ? email.html.replace(/<\/div>\s*$/, `${block}</div>`)
      : `${email.html}${block}`;
  const text = `${email.text}\n\n${addToCalendarText(links)}${note ? `\n\n${note}` : ""}`;
  return { ...email, text, html };
}

/** STANDARD wording: the line an email adds when it attaches an invite.ics. */
export const INVITE_ATTACHED_TEXT =
  "A calendar invite (invite.ics) is attached: open it to add this meeting to your calendar (this is the one to use for desktop Outlook).";

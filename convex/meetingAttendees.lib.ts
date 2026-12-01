// Adding and removing people on an existing meeting or demo (calendar.ts, calendarIntegrations.ts)
// and mapping Google Calendar attendee changes back into the CRM (calendarSync.ts).
// Import-free so Node tests can load it.

export const MAX_MEETING_ATTENDEES = 50;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value?: string | null) {
  const email = value?.trim().toLowerCase() ?? "";
  return email && EMAIL_PATTERN.test(email) && email.length <= 254 ? email : null;
}

/**
 * Who may add or remove people: the person who created the meeting, its owner, the demo's
 * salesperson, Sales Managers and Admins.
 */
export function canManageMeetingAttendees(input: {
  viewerUserId: string;
  viewerProfileKey: string;
  createdByUserId?: string | null;
  ownerUserId?: string | null;
  demoSalespersonUserId?: string | null;
}) {
  if (input.viewerProfileKey === "admin" || input.viewerProfileKey === "sales_manager") return true;
  return [input.createdByUserId, input.ownerUserId, input.demoSalespersonUserId].some(
    (userId) => Boolean(userId) && userId === input.viewerUserId,
  );
}

/**
 * Typed email addresses that belong to an active team member become that team member (so they get
 * the CRM notice, the meeting on their CRM calendar and its reminders); the rest stay outside guests.
 */
export function splitTeamEmails(
  emails: readonly string[],
  usersByEmail: ReadonlyMap<string, string>,
  userIds: readonly string[] = [],
) {
  const ids = new Set(userIds);
  const outside: string[] = [];
  for (const raw of emails) {
    const email = normalizeEmail(raw);
    if (!email) continue;
    const userId = usersByEmail.get(email);
    if (userId) ids.add(userId);
    else if (!outside.includes(email)) outside.push(email);
  }
  return { userIds: [...ids], emails: outside };
}

export function diffAttendees(
  before: { userIds: readonly string[]; emails: readonly string[] },
  after: { userIds: readonly string[]; emails: readonly string[] },
) {
  const beforeUsers = new Set(before.userIds);
  const afterUsers = new Set(after.userIds);
  const beforeEmails = new Set(before.emails.map((email) => email.toLowerCase()));
  const afterEmails = new Set(after.emails.map((email) => email.toLowerCase()));
  return {
    addedUserIds: [...afterUsers].filter((id) => !beforeUsers.has(id)),
    removedUserIds: [...beforeUsers].filter((id) => !afterUsers.has(id)),
    addedEmails: [...afterEmails].filter((email) => !beforeEmails.has(email)),
    removedEmails: [...beforeEmails].filter((email) => !afterEmails.has(email)),
  };
}

/**
 * Keeps the existing free-text attendee label (often the client's name) and only adds the names
 * of new people and removes the names of people taken off.
 */
export function nextAttendeeLabel(previous: string, added: readonly string[], removed: readonly string[]) {
  const removedKeys = new Set(removed.map((name) => name.trim().toLowerCase()).filter(Boolean));
  const parts = previous
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !removedKeys.has(part.toLowerCase()));
  const keys = new Set(parts.map((part) => part.toLowerCase()));
  for (const name of added) {
    const trimmed = name.trim();
    if (!trimmed || keys.has(trimmed.toLowerCase())) continue;
    parts.push(trimmed);
    keys.add(trimmed.toLowerCase());
  }
  return parts.join(", ");
}

/** The full Google attendee list: every person's email except the organizer's own account. */
export function googleAttendeeEmails(emails: readonly string[], organizerEmail?: string | null) {
  const organizer = normalizeEmail(organizerEmail);
  const unique = new Set<string>();
  for (const value of emails) {
    const email = normalizeEmail(value);
    if (email && email !== organizer) unique.add(email);
  }
  return [...unique];
}

export type GoogleEventAttendee = {
  email?: string;
  self?: boolean;
  organizer?: boolean;
  resource?: boolean;
};

/**
 * Splits a Google event's attendees into CRM team members (matched by any of their email
 * addresses) and outside emails. The organizer and meeting rooms are left out.
 */
export function mapGoogleAttendees(
  attendees: readonly GoogleEventAttendee[] | undefined,
  usersByEmail: ReadonlyMap<string, string>,
  organizerEmail?: string | null,
) {
  const organizer = normalizeEmail(organizerEmail);
  const userIds: string[] = [];
  const emails: string[] = [];
  for (const attendee of attendees ?? []) {
    if (attendee.resource || attendee.organizer || attendee.self) continue;
    const email = normalizeEmail(attendee.email);
    if (!email || email === organizer) continue;
    const userId = usersByEmail.get(email);
    if (userId) {
      if (!userIds.includes(userId)) userIds.push(userId);
      if (!emails.includes(email)) emails.push(email);
    } else if (!emails.includes(email)) {
      emails.push(email);
    }
  }
  return { userIds, emails };
}

export function sameSet(left: readonly string[], right: readonly string[]) {
  const a = new Set(left.map((value) => value.toLowerCase()));
  const b = new Set(right.map((value) => value.toLowerCase()));
  return a.size === b.size && [...a].every((value) => b.has(value));
}

/** Google returns a dateTime with an offset; the CRM stores UTC instants. */
export function googleInstant(value?: { dateTime?: string; date?: string } | null) {
  const raw = value?.dateTime ?? null;
  if (!raw) return null;
  const time = Date.parse(raw);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "You've been added" notice for a CRM team member. `when` is the formatted local date and time. */
export function addedToMeetingEmail(input: {
  recipientName: string;
  addedByName: string;
  title: string;
  when: string;
  zone: string;
  joinUrl?: string | null;
  crmUrl?: string | null;
  googleInvite?: boolean;
  /** A calendar invitation (.ics) is attached because no Google invitation is sent. */
  calendarAttached?: boolean;
}) {
  const firstName = input.recipientName.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const title = input.title.trim() || "Meeting";
  const subject = `You've been added to ${title}, ${input.when}`;
  const line = `${input.addedByName.trim() || "A colleague"} added you to ${title} on ${input.when} (${input.zone} time).`;
  const inviteLine = input.googleInvite
    ? "A Google Calendar invitation has also been sent to you, so it shows in your calendar."
    : input.calendarAttached
      ? "A calendar invitation is attached, so it shows in your calendar."
      : "";
  const text = [
    greeting,
    line,
    inviteLine,
    input.joinUrl ? `Join the meeting: ${input.joinUrl}` : "",
    input.crmUrl ? `View it in the CRM: ${input.crmUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const paragraph = (value: string) => `<p style="margin:0 0 12px">${escapeHtml(value)}</p>`;
  const link = (href: string, label: string) =>
    `<p style="margin:0 0 12px"><a href="${escapeHtml(href)}" style="color:#2563eb">${escapeHtml(label)}</a></p>`;
  const html =
    paragraph(greeting) +
    paragraph(line) +
    (inviteLine ? paragraph(inviteLine) : "") +
    (input.joinUrl ? link(input.joinUrl, "Join the meeting") : "") +
    (input.crmUrl ? link(input.crmUrl, "View it in the CRM") : "");
  return { subject, text, html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111827">${html}</div>` };
}

/** Log sourceRef and Resend idempotency key: one notice per person per change. */
export function addedToMeetingSourceRef(meetingId: string, userId: string, changeKey: string) {
  return `meeting_added:${meetingId}:${userId}:${changeKey}`;
}

// Shared rules for bulk CRM email: used by Convex functions and the browser (keep dependency-free).

export const MAX_BULK_EMAIL_RECIPIENTS = 100;
export const MAX_BULK_EMAIL_SOURCE_RECORDS = 500;
export const MAX_EMAIL_ATTACHMENTS = 3;
export const MAX_EMAIL_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_EMAIL_ATTACHMENTS_TOTAL_BYTES = 20 * 1024 * 1024;
export const MAX_BULK_EMAIL_SUBJECT_LENGTH = 200;
export const MAX_BULK_EMAIL_MESSAGE_LENGTH = 5_000;

// Emails > Send may email every filtered match: up to 1,000 recipients, sent in the background in
// chunks (bulkEmailActions.continueBulkEmail). Other modules' bulk email keeps the 100 cap.
export const MAX_LARGE_BULK_EMAIL_RECIPIENTS = 1000;
export const BULK_EMAIL_SEND_CHUNK = 100;
// A running chunk holds this lease; a "sending" batch whose lease has expired was interrupted.
export const BULK_EMAIL_CONTINUATION_LEASE_MS = 3 * 60 * 1000;

export function bulkEmailLimits(allowLargeBatch?: boolean) {
  return allowLargeBatch
    ? { maxRecipients: MAX_LARGE_BULK_EMAIL_RECIPIENTS, maxSources: MAX_LARGE_BULK_EMAIL_RECIPIENTS }
    : { maxRecipients: MAX_BULK_EMAIL_RECIPIENTS, maxSources: MAX_BULK_EMAIL_SOURCE_RECORDS };
}

export function isBulkEmailStalled(status: string, continuingUntil: string | undefined, now: number) {
  if (status !== "sending") return false;
  const until = continuingUntil ? Date.parse(continuingUntil) : NaN;
  return !Number.isFinite(until) || until < now;
}

export const ALLOWED_EMAIL_ATTACHMENT_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "application/msword": "Word",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.ms-excel": "Excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "text/csv": "CSV",
  "image/png": "PNG",
  "image/jpeg": "JPEG",
};

export const BULK_EMAIL_VARIABLES = [
  { token: "{{first_name}}", label: "First name" },
  { token: "{{name}}", label: "Full name" },
  { token: "{{company}}", label: "Organization / company" },
  { token: "{{sender_name}}", label: "Your name" },
  // A personal link where the recipient picks a time on the sender's Google Calendar (bookingLinks.ts).
  { token: "{{booking_link}}", label: "Booking link" },
] as const;

export const BOOKING_LINK_LABEL = "Choose a meeting time";

/**
 * Per-person variables found in the texts, e.g. ["{{first_name}}"]; empty when there are none. A quote
 * or invoice email that uses them goes to each recipient as their own copy.
 */
export function personalVariablesIn(...texts: Array<string | null | undefined>) {
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of (text ?? "").matchAll(/\{\{\s*(first_name|name|booking_link)\s*\}\}/gi)) {
      found.add(`{{${match[1].toLowerCase()}}}`);
    }
  }
  // A Google appointment-page link is sent as the recipient's own booking link.
  if (usesGoogleAppointmentLink(...texts)) found.add("{{booking_link}}");
  return Array.from(found);
}

export type BulkEmailRecipientValues = {
  firstName: string;
  name: string;
  company: string;
  senderName: string;
  // Only set when the message uses {{booking_link}} or a Google appointment-page link.
  bookingLink?: string;
};

/** True when the subject or body asks for a booking link. */
export function usesBookingLink(...texts: Array<string | null | undefined>) {
  return texts.some((text) => /\{\{\s*booking_link\s*\}\}/i.test(text ?? ""));
}

// Google Calendar appointment (booking) pages typed into an email. Bookings made there never reach
// the CRM, so at send time they are replaced with the recipient's CRM booking link when the sender
// can take bookings (otherwise they are left as they are).
const GOOGLE_APPOINTMENT_LINK =
  /https?:\/\/(?:calendar\.google\.com\/calendar\/(?:u\/\d+\/)?appointments\/|calendar\.app\.google\/)[^\s"'<>\\)\]]*/gi;

export function isGoogleAppointmentLink(href: string | null | undefined) {
  GOOGLE_APPOINTMENT_LINK.lastIndex = 0;
  const match = GOOGLE_APPOINTMENT_LINK.exec((href ?? "").trim());
  return Boolean(match && match.index === 0);
}

/** True when the subject, body, or serialized document contains a Google appointment-page link. */
export function usesGoogleAppointmentLink(...texts: Array<string | null | undefined>) {
  return texts.some((text) => {
    GOOGLE_APPOINTMENT_LINK.lastIndex = 0;
    return GOOGLE_APPOINTMENT_LINK.test(text ?? "");
  });
}

/** Google appointment-page URLs in plain text become `bookingLink` (unchanged without one). */
export function replaceGoogleAppointmentLinks(text: string, bookingLink: string | undefined) {
  const url = bookingLink?.trim();
  return url ? text.replace(GOOGLE_APPOINTMENT_LINK, url) : text;
}

export function normalizeRecipientEmail(value: string | null | undefined) {
  return (value ?? "").trim().toLowerCase();
}

export function isValidRecipientEmail(value: string | null | undefined) {
  const email = normalizeRecipientEmail(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function firstNameFrom(name: string) {
  return name.trim().split(/\s+/)[0] ?? "";
}

export function renderBulkEmailTemplate(template: string, values: BulkEmailRecipientValues) {
  const replacements: Record<string, string> = {
    first_name: values.firstName.trim() || "there",
    name: values.name.trim() || values.company.trim() || "there",
    company: values.company.trim() || "your organization",
    sender_name: values.senderName.trim(),
    booking_link: values.bookingLink?.trim() ?? "",
  };
  const rendered = template.replace(/\{\{\s*(first_name|name|company|sender_name|booking_link)\s*\}\}/gi, (_, key: string) =>
    replacements[key.toLowerCase()] ?? "",
  );
  return replaceGoogleAppointmentLinks(rendered, values.bookingLink);
}

export function validateBulkEmailContent(subject: string, message: string) {
  const cleanSubject = subject.replace(/[\r\n]+/g, " ").trim();
  const cleanMessage = message.trim();
  if (!cleanSubject) return { ok: false, error: "Email subject is required." } as const;
  if (cleanSubject.length > MAX_BULK_EMAIL_SUBJECT_LENGTH)
    return { ok: false, error: `Email subject must be ${MAX_BULK_EMAIL_SUBJECT_LENGTH} characters or fewer.` } as const;
  if (!cleanMessage) return { ok: false, error: "Email message is required." } as const;
  if (cleanMessage.length > MAX_BULK_EMAIL_MESSAGE_LENGTH)
    return { ok: false, error: "Email message must be 5,000 characters or fewer." } as const;
  return { ok: true, subject: cleanSubject, message: cleanMessage } as const;
}

export function validateEmailAttachmentFile(file: { name: string; size: number; contentType: string }) {
  const name = file.name.trim();
  if (!name) return "Attachment name is required.";
  if (name.length > 200) return "Attachment names must be 200 characters or fewer.";
  if (!ALLOWED_EMAIL_ATTACHMENT_TYPES[file.contentType.toLowerCase()])
    return "Attach a PDF, Word, Excel, CSV, PNG, or JPEG file.";
  if (file.size <= 0) return "The attachment is empty.";
  if (file.size > MAX_EMAIL_ATTACHMENT_BYTES) return "Attachments must be 10 MB or smaller.";
  return null;
}

export function validateEmailAttachmentSet(files: Array<{ size: number }>) {
  if (files.length > MAX_EMAIL_ATTACHMENTS)
    return `Attach at most ${MAX_EMAIL_ATTACHMENTS} files per email.`;
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_EMAIL_ATTACHMENTS_TOTAL_BYTES) return "Attachments must total 20 MB or less.";
  return null;
}

export type ResolvedSource<TTarget> = {
  sourceId: string;
  sourceLabel: string;
  outcome:
    | { kind: "resolved"; email: string; name: string; company: string; target: TTarget }
    | { kind: "missing"; reason: string }
    | { kind: "suppressed"; email: string; reason: string };
};

export type GroupedRecipient<TTarget> = {
  email: string;
  name: string;
  company: string;
  target: TTarget;
  sourceIds: string[];
};

// One email per normalized address; every source record that resolves to it is attached to that send.
export function groupBulkEmailRecipients<TTarget>(sources: Array<ResolvedSource<TTarget>>) {
  const recipients = new Map<string, GroupedRecipient<TTarget>>();
  const missing: Array<{ sourceId: string; sourceLabel: string; reason: string }> = [];
  const suppressed: Array<{ sourceId: string; sourceLabel: string; email: string; reason: string }> = [];
  for (const source of sources) {
    const outcome = source.outcome;
    if (outcome.kind === "missing") {
      missing.push({ sourceId: source.sourceId, sourceLabel: source.sourceLabel, reason: outcome.reason });
      continue;
    }
    if (outcome.kind === "suppressed") {
      suppressed.push({
        sourceId: source.sourceId,
        sourceLabel: source.sourceLabel,
        email: outcome.email,
        reason: outcome.reason,
      });
      continue;
    }
    const email = normalizeRecipientEmail(outcome.email);
    const existing = recipients.get(email);
    if (existing) {
      if (!existing.sourceIds.includes(source.sourceId)) existing.sourceIds.push(source.sourceId);
      continue;
    }
    recipients.set(email, {
      email,
      name: outcome.name,
      company: outcome.company,
      target: outcome.target,
      sourceIds: [source.sourceId],
    });
  }
  return { recipients: Array.from(recipients.values()), missing, suppressed };
}

// Primary organization contacts win; opted-out contacts and invalid addresses are never chosen.
export function pickEmailableContact<T extends { email: string; emailOptOut?: boolean; isPrimaryForOrganization?: boolean }>(
  contacts: T[],
) {
  return contacts
    .filter((contact) => !contact.emailOptOut && isValidRecipientEmail(contact.email))
    .sort((a, b) => Number(Boolean(b.isPrimaryForOrganization)) - Number(Boolean(a.isPrimaryForOrganization)))[0];
}

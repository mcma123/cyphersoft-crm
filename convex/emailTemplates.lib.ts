import { personalizeEmailDocument } from "./emailDocument.lib";
// Email template rules shared by Convex functions, the browser, and tests.
// Only depends on bulkEmail.lib (itself dependency-free) so templates follow the exact bulk-send rules.
import {
  BOOKING_LINK_LABEL,
  BULK_EMAIL_VARIABLES,
  MAX_BULK_EMAIL_MESSAGE_LENGTH,
  MAX_BULK_EMAIL_SUBJECT_LENGTH,
  renderBulkEmailTemplate,
  validateBulkEmailContent,
  type BulkEmailRecipientValues,
} from "./bulkEmail.lib";

export const MAX_TEMPLATES_PER_USER = 100;
export const MAX_TEMPLATE_NAME_LENGTH = 80;
export const MAX_TEMPLATE_SUBJECT_LENGTH = MAX_BULK_EMAIL_SUBJECT_LENGTH;
export const MAX_TEMPLATE_BODY_LENGTH = MAX_BULK_EMAIL_MESSAGE_LENGTH;
export const TEMPLATE_MERGE_FIELDS = BULK_EMAIL_VARIABLES;

/** Profiles that may share/unshare templates and edit or archive any shared template. */
export const SHARED_TEMPLATE_MANAGER_PROFILES = ["sales_manager", "admin"] as const;

export function canManageSharedTemplates(profileKey: string | null | undefined) {
  return (SHARED_TEMPLATE_MANAGER_PROFILES as readonly string[]).includes(profileKey ?? "");
}

export function normalizeTemplateName(value: string) {
  const name = (value ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "Template name is required." } as const;
  if (name.length > MAX_TEMPLATE_NAME_LENGTH)
    return { ok: false, error: `Template name must be ${MAX_TEMPLATE_NAME_LENGTH} characters or fewer.` } as const;
  return { ok: true, name } as const;
}

const KNOWN_MERGE_FIELDS = new Set(
  BULK_EMAIL_VARIABLES.map((variable) => variable.token.replace(/[{}]/g, "").trim().toLowerCase()),
);

/** Every distinct `{{token}}` in the text that the bulk sender would not replace, as written. */
export function findUnknownMergeFields(text: string) {
  const unknown: string[] = [];
  for (const match of (text ?? "").matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)) {
    const key = match[1].trim().toLowerCase();
    if (KNOWN_MERGE_FIELDS.has(key)) continue;
    if (!unknown.includes(match[0])) unknown.push(match[0]);
  }
  return unknown;
}

export type EmailTemplateInput = { name: string; subject: string; body: string; bodyDocument?: string };

export type EmailTemplateValidation =
  | { ok: true; name: string; subject: string; body: string }
  | { ok: false; error: string };

export function validateEmailTemplate(input: EmailTemplateInput): EmailTemplateValidation {
  const name = normalizeTemplateName(input.name);
  if (!name.ok) return name;
  const content = validateBulkEmailContent(input.subject ?? "", input.body ?? "");
  if (!content.ok) return { ok: false, error: content.error };
  const unknown = findUnknownMergeFields(`${content.subject}\n${content.message}`);
  if (unknown.length) {
    const allowed = BULK_EMAIL_VARIABLES.map((variable) => variable.token).join(", ");
    return {
      ok: false,
      error: `Unknown merge field${unknown.length === 1 ? "" : "s"} ${unknown.join(", ")}. Use only ${allowed}.`,
    };
  }
  return { ok: true, name: name.name, subject: content.subject, body: content.message };
}

/** Example recipient used for template previews. */
export const SAMPLE_TEMPLATE_RECIPIENT: Omit<BulkEmailRecipientValues, "senderName"> = {
  firstName: "Thandi",
  name: "Thandi Mokoena",
  company: "Greenfield Primary School",
};

export const SAMPLE_BOOKING_LINK = "https://crm.supportyourschool.co.za/book/sample";

/** Merge-field link rendering shared by previews and sends: {{booking_link}} becomes a labelled link. */
export function bookingLinkFor(bookingLink: string | undefined) {
  return (token: string) =>
    bookingLink && /^\{\{\s*booking_link\s*\}\}$/i.test(token.trim())
      ? { href: bookingLink, label: BOOKING_LINK_LABEL }
      : null;
}

export function previewEmailTemplate(template: { subject: string; body: string; bodyDocument?: string }, senderName: string) {
  const values: BulkEmailRecipientValues = { ...SAMPLE_TEMPLATE_RECIPIENT, senderName: senderName ?? "", bookingLink: SAMPLE_BOOKING_LINK };
  return {
    subject: renderBulkEmailTemplate((template.subject ?? "").replace(/[\r\n]+/g, " ").trim(), values),
    body: renderBulkEmailTemplate((template.body ?? "").trim(), values),
    ...(template.bodyDocument ? { bodyDocument: personalizeEmailDocument(template.bodyDocument, text => renderBulkEmailTemplate(text, values), bookingLinkFor(values.bookingLink)) } : {}),
  };
}

export function copyTemplateName(name: string) {
  const base = `Copy of ${(name ?? "").replace(/\s+/g, " ").trim()}`;
  return base.length > MAX_TEMPLATE_NAME_LENGTH ? `${base.slice(0, MAX_TEMPLATE_NAME_LENGTH - 1).trimEnd()}…` : base;
}

/** Row shape returned by `emailTemplates.listTemplates` / `getTemplate`. */
export type EmailTemplateSummary = {
  id: string;
  name: string;
  subject: string;
  body: string;
  bodyDocument?: string;
  shared: boolean;
  ownerUserId: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  isMine: boolean;
  canEdit: boolean;
  canShare: boolean;
};

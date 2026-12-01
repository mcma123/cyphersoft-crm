// Pure rules for the WhatsApp module (bulk WhatsApp follow-ups sent through Zernio).
// Import-free so the browser, Convex functions and node tests can all use it.

export const ZERNIO_API_BASE = "https://zernio.com/api/v1";

/** New WhatsApp Business numbers may message 250 unique contacts per day (Meta tier). */
export const MAX_WHATSAPP_RECIPIENTS = 250;
/** Messages sent per action run; the rest continue in the background. */
export const WHATSAPP_SEND_CHUNK = 50;
/** Pause between messages, under Zernio's per-minute API limit. */
export const WHATSAPP_SEND_INTERVAL_MS = 1100;
/** A background chunk holds the send for this long; a retry before then reports progress instead. */
export const WHATSAPP_CONTINUATION_LEASE_MS = 3 * 60_000;

export const WHATSAPP_RECIPIENT_MODULES = ["leads", "deals", "contacts", "organizations"] as const;
export type WhatsAppRecipientModule = (typeof WHATSAPP_RECIPIENT_MODULES)[number];

const SOUTH_AFRICA_COUNTRY_CODE = "27";
const MIN_E164_DIGITS = 8;
const MAX_E164_DIGITS = 15;

/**
 * A phone number as WhatsApp digits with the country code (e.g. "27821234567"), or null.
 * Local South African numbers ("082 123 4567", "821234567") get 27; "+", "00" and "+27 (0)" are handled.
 */
export function normalizeWhatsAppNumber(value: string | null | undefined): string | null {
  const input = value?.trim();
  if (!input) return null;
  const withoutExtension = input.replace(/\s*(?:ext(?:ension)?\.?|x)\s*\d+\s*$/i, "");
  const digits = withoutExtension.replace(/\D/g, "");
  if (!digits) return null;

  let international: string;
  if (withoutExtension.startsWith("+")) international = digits;
  else if (digits.startsWith("00")) international = digits.slice(2);
  else if (digits.startsWith("0")) international = `${SOUTH_AFRICA_COUNTRY_CODE}${digits.slice(1)}`;
  else if (digits.length === 9) international = `${SOUTH_AFRICA_COUNTRY_CODE}${digits}`;
  else international = digits;

  // "+27 (0) 82 …": drop the local trunk 0.
  if (international.startsWith(`${SOUTH_AFRICA_COUNTRY_CODE}0`)) {
    international = `${SOUTH_AFRICA_COUNTRY_CODE}${international.slice(3)}`;
  }
  if (
    international.length < MIN_E164_DIGITS ||
    international.length > MAX_E164_DIGITS ||
    international.startsWith("0")
  ) {
    return null;
  }
  return international;
}

/** The first usable WhatsApp number among the candidates, in order. */
export function firstWhatsAppNumber(...candidates: Array<string | null | undefined>) {
  for (const candidate of candidates) {
    const number = normalizeWhatsAppNumber(candidate);
    if (number) return number;
  }
  return null;
}

/** "+27 82 123 4567"-style display of a normalised number. */
export function formatWhatsAppNumber(digits: string) {
  if (digits.startsWith(SOUTH_AFRICA_COUNTRY_CODE) && digits.length === 11) {
    return `+27 ${digits.slice(2, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

/** Comma/space separated numbers (e.g. ZERNIO_TEST_NUMBERS) as a set of normalised numbers. */
export function parseNumberList(value: string | null | undefined) {
  return new Set(
    (value ?? "")
      .split(/[,;\n]+/)
      .map((item) => normalizeWhatsAppNumber(item))
      .filter((item): item is string => Boolean(item)),
  );
}

// ---------------------------------------------------------------------------------------------
// Templates: WhatsApp templates are created and approved in Zernio/Meta and use numbered
// placeholders {{1}}, {{2}} or named ones {{first_name}}. The CRM maps each placeholder to a field
// of the recipient.

export const WHATSAPP_FIELDS = [
  { value: "first_name", label: "First name" },
  { value: "name", label: "Full name" },
  { value: "company", label: "Organization / company" },
  { value: "sender_name", label: "Your name" },
  { value: "booking_link", label: "Booking link" },
  { value: "custom", label: "Custom text" },
] as const;
export type WhatsAppField = (typeof WHATSAPP_FIELDS)[number]["value"];

export type WhatsAppParamMapping = { field: WhatsAppField; customValue?: string };

export type WhatsAppTemplateComponent = {
  type?: string;
  format?: string;
  text?: string;
  buttons?: Array<{ type?: string; text?: string; url?: string }>;
};

export type WhatsAppTemplate = {
  id?: string;
  name: string;
  language: string;
  status: string;
  category?: string;
  components: WhatsAppTemplateComponent[];
};

export type WhatsAppRecipientValues = {
  name: string;
  company: string;
  senderName: string;
  bookingLink?: string | null;
  /** `{{sender_name}}` when the sender has no name: the live Company Profile name. */
  companyName: string;
};

export function isWhatsAppField(value: string): value is WhatsAppField {
  return WHATSAPP_FIELDS.some((field) => field.value === value);
}

export function firstNameOf(name: string) {
  return name.trim().split(/\s+/)[0] ?? "";
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/**
 * Placeholders of one text, in Zernio's order. Numbered ({{1}}, {{2}}): unique, ascending.
 * Named ({{first_name}}, Meta `parameter_format: NAMED`): unique, in order of first appearance.
 */
function placeholdersIn(text: string | undefined): Array<{ index: number; name?: string }> {
  const tokens = [...new Set([...(text ?? "").matchAll(PLACEHOLDER)].map((match) => match[1]))];
  if (tokens.every((token) => /^\d+$/.test(token))) {
    return tokens.map(Number).sort((a, b) => a - b).map((index) => ({ index }));
  }
  return tokens.map((name, position) => ({ index: position + 1, name: name.toLowerCase() }));
}

const componentType = (component: WhatsAppTemplateComponent) => (component.type ?? "").toUpperCase();

export type WhatsAppTemplateSlot = {
  section: "header" | "body" | "button";
  /** Placeholder number ({{1}}), position for named placeholders, or button position. */
  index: number;
  /** Placeholder name for named templates ({{first_name}}). */
  name?: string;
  label: string;
};

/** The placeholder as written in the template: {{first_name}} or {{1}}. */
export function slotPlaceholder(slot: Pick<WhatsAppTemplateSlot, "index" | "name">) {
  return `{{${slot.name ?? slot.index}}}`;
}

const FIELD_ALIASES: Record<string, WhatsAppField> = {
  first_name: "first_name",
  firstname: "first_name",
  name: "name",
  full_name: "name",
  company: "company",
  organization: "company",
  organization_name: "company",
  sender_name: "sender_name",
  booking_link: "booking_link",
  booking_url: "booking_link",
};

/** The CRM field a named placeholder asks for ({{company}} -> company), or null. */
export function suggestedField(slot: Pick<WhatsAppTemplateSlot, "name">): WhatsAppField | null {
  return slot.name ? FIELD_ALIASES[slot.name] ?? null : null;
}

/**
 * Number of values Zernio's `templateParams` needs, in its order: text-header variables, then body
 * variables, then one per dynamic URL button. Named placeholders fill in order of appearance.
 */
export function templateParamSlots(template: Pick<WhatsAppTemplate, "components">) {
  const slots: WhatsAppTemplateSlot[] = [];
  const header = template.components.find(
    (component) => componentType(component) === "HEADER" && (component.format ?? "TEXT").toUpperCase() === "TEXT",
  );
  for (const { index, name } of placeholdersIn(header?.text)) {
    slots.push({ section: "header", index, ...(name ? { name } : {}), label: `Header ${slotPlaceholder({ index, name })}` });
  }
  const body = template.components.find((component) => componentType(component) === "BODY");
  for (const { index, name } of placeholdersIn(body?.text)) {
    slots.push({ section: "body", index, ...(name ? { name } : {}), label: slotPlaceholder({ index, name }) });
  }
  const buttons = template.components.find((component) => componentType(component) === "BUTTONS");
  (buttons?.buttons ?? []).forEach((button, position) => {
    if ((button.type ?? "").toUpperCase() === "URL" && placeholdersIn(button.url).length) {
      slots.push({ section: "button", index: position, label: `Button "${button.text ?? position + 1}" link` });
    }
  });
  return slots;
}

/** Whether any placeholder is mapped to the booking link (the send then issues one per recipient). */
export function mappingUsesBookingLink(mapping: readonly WhatsAppParamMapping[]) {
  return mapping.some((item) => item.field === "booking_link");
}

/** One value per template slot, from the mapping and the recipient. Empty values get a fallback. */
export function renderTemplateParams(
  mapping: readonly WhatsAppParamMapping[],
  values: WhatsAppRecipientValues,
): string[] {
  return mapping.map((item) => {
    switch (item.field) {
      case "first_name":
        return firstNameOf(values.name) || "there";
      case "name":
        return values.name.trim() || "there";
      case "company":
        return values.company.trim() || "your organization";
      case "sender_name":
        return values.senderName.trim() || values.companyName.trim();
      case "booking_link":
        return values.bookingLink?.trim() || "";
      case "custom":
        return (item.customValue ?? "").trim();
    }
  });
}

/** Problems with a mapping for a template, or null when it can be sent. */
export function validateParamMapping(
  template: Pick<WhatsAppTemplate, "components">,
  mapping: readonly WhatsAppParamMapping[],
): string | null {
  const slots = templateParamSlots(template);
  if (mapping.length !== slots.length) {
    return `This template needs ${slots.length} value${slots.length === 1 ? "" : "s"}; ${mapping.length} mapped.`;
  }
  for (const [position, item] of mapping.entries()) {
    if (!isWhatsAppField(item.field)) return `Unknown field for ${slots[position].label}.`;
    if (item.field === "custom" && !(item.customValue ?? "").trim()) {
      return `Enter the custom text for ${slots[position].label}.`;
    }
    if ((item.customValue ?? "").length > 1000) return "Custom text must be 1,000 characters or fewer.";
  }
  return null;
}

/** The message as the recipient will read it: header and body with the values filled in. */
export function previewTemplateText(template: Pick<WhatsAppTemplate, "components">, params: readonly string[]) {
  const slots = templateParamSlots(template);
  const valueFor = (section: "header" | "body", token: string) => {
    const named = !/^\d+$/.test(token);
    const position = slots.findIndex(
      (slot) =>
        slot.section === section && (named ? slot.name === token.toLowerCase() : !slot.name && slot.index === Number(token)),
    );
    return position >= 0 ? params[position] ?? "" : "";
  };
  const fill = (text: string | undefined, section: "header" | "body") =>
    (text ?? "").replace(PLACEHOLDER, (_, token: string) => valueFor(section, token));
  const parts: string[] = [];
  for (const component of template.components) {
    const type = componentType(component);
    if (type === "HEADER" && (component.format ?? "TEXT").toUpperCase() === "TEXT" && component.text) {
      parts.push(fill(component.text, "header"));
    } else if (type === "BODY") {
      parts.push(fill(component.text, "body"));
    } else if (type === "FOOTER" && component.text) {
      parts.push(component.text);
    }
  }
  return parts.filter(Boolean).join("\n\n");
}

/** Zernio/Meta template statuses that may be sent. */
export function isTemplateSendable(template: Pick<WhatsAppTemplate, "status">) {
  return template.status.toUpperCase() === "APPROVED";
}

// ---------------------------------------------------------------------------------------------
// Delivery status from Zernio webhooks.

export const WHATSAPP_MESSAGE_STATUSES = ["pending", "sent", "delivered", "read", "replied", "failed"] as const;
export type WhatsAppMessageStatus = (typeof WHATSAPP_MESSAGE_STATUSES)[number];

const STATUS_RANK: Record<WhatsAppMessageStatus, number> = {
  pending: 0,
  failed: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  replied: 5,
};

/** Webhooks may arrive out of order: a status only moves forward (a late "delivered" never undoes "read"). */
export function shouldAdvanceStatus(current: WhatsAppMessageStatus, next: WhatsAppMessageStatus) {
  if (next === "failed") return current === "pending" || current === "sent";
  return STATUS_RANK[next] > STATUS_RANK[current];
}

/** Zernio webhook event name -> message status, or null for events that don't change it. */
export function statusForWebhookEvent(event: string): WhatsAppMessageStatus | null {
  switch (event) {
    case "message.sent":
      return "sent";
    case "message.delivered":
      return "delivered";
    case "message.read":
    case "message.played":
      return "read";
    case "message.failed":
      return "failed";
    default:
      return null;
  }
}

/** A reply asking not to be messaged again. */
export function isOptOutReply(text: string | null | undefined) {
  const normalized = (text ?? "").trim().toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ");
  return ["stop", "unsubscribe", "opt out", "optout", "stop messaging", "remove me", "cancel"].includes(normalized);
}

// ---------------------------------------------------------------------------------------------
// Background sends.

export function isWhatsAppSendStalled(
  send: { status: string; continuingUntil?: string | null; updatedAt: string },
  now: number,
) {
  if (send.status !== "sending") return false;
  const lease = send.continuingUntil ? Date.parse(send.continuingUntil) : Number.NaN;
  if (Number.isFinite(lease)) return lease < now;
  return Date.parse(send.updatedAt) + WHATSAPP_CONTINUATION_LEASE_MS < now;
}

/** Friendly text for a Zernio error response. */
export function zernioErrorMessage(status: number, body: unknown) {
  const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const code = String(record.code ?? record.error ?? "");
  const detail = String(record.message ?? record.error_description ?? record.error ?? "").trim();
  if (status === 401 || code === "invalid_credentials" || code === "missing_credentials") {
    return "Zernio rejected the API key. Check ZERNIO_API_KEY on the Convex deployment.";
  }
  if (status === 402) return "Zernio billing needs attention (no payment method or usage limit reached).";
  if (status === 403) return detail || "Zernio refused this request (your plan may need the Inbox add-on).";
  if (status === 429) return "Zernio rate limit reached. Try again in a minute.";
  if (code === "TEMPLATE_REQUIRED") return "WhatsApp needs an approved template to start this conversation.";
  if (code === "INVALID_TEMPLATE_PARAMS") return "The template values don't match the template's placeholders.";
  return (detail || `Zernio returned HTTP ${status}.`).slice(0, 1000);
}

// ---------------------------------------------------------------------------------------------
// Webhook signatures: X-Zernio-Signature (legacy X-Late-Signature) is the lowercase hex
// HMAC-SHA256 of the raw body, keyed with the webhook secret. Web Crypto, so it runs in Convex
// HTTP actions and in node tests.

export async function hmacSha256Hex(secret: string, body: string) {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

export async function verifyZernioSignature(secret: string, body: string, supplied: string | null | undefined) {
  if (!secret || !supplied) return false;
  const value = supplied.trim().toLowerCase().replace(/^sha256=/, "");
  return constantTimeEqual(await hmacSha256Hex(secret, body), value);
}

// ---------------------------------------------------------------------------------------------
// Webhook payloads. Zernio documents the envelope (id, event, timestamp) and the account,
// conversation and message blocks, but not every field name, so this reads them defensively.

export type ParsedZernioWebhook = {
  eventId: string | null;
  event: string;
  messageIds: string[];
  phone: string | null;
  text: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  test: boolean;
  /** Zernio conversation id (replies are posted to it). */
  conversationId: string | null;
  /** "incoming" (from the customer) or "outgoing" (an echo of something sent from the number). */
  direction: "incoming" | "outgoing" | null;
  senderName: string | null;
  mediaType: string | null;
  mediaUrl: string | null;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

export function parseZernioWebhook(body: unknown): ParsedZernioWebhook {
  const root = asRecord(body);
  const data = asRecord(root.data ?? root.payload);
  const message = asRecord(root.message ?? data.message ?? data);
  const conversation = asRecord(root.conversation ?? data.conversation);
  const sender = asRecord(message.sender ?? message.from ?? conversation.participant);
  const error = asRecord(message.error ?? data.error ?? root.error);
  const ids = [
    message.id,
    message.messageId,
    message.platformMessageId,
    message.externalId,
    message.wamid,
    data.messageId,
    root.messageId,
  ]
    .map((value) => firstString(value))
    .filter((value): value is string => Boolean(value));
  const errors = Array.isArray(message.errors) ? asRecord(message.errors[0]) : {};
  const attachments = Array.isArray(message.attachments) ? message.attachments.map(asRecord) : [];
  const attachment = attachments[0] ?? asRecord(message.attachment ?? message.media);
  const directionText = (firstString(message.direction, data.direction, root.direction) ?? "").toLowerCase();
  const direction =
    directionText === "incoming" || directionText === "inbound"
      ? "incoming"
      : directionText === "outgoing" || directionText === "outbound"
        ? "outgoing"
        : null;
  const mediaUrl = firstString(attachment.url, attachment.link, attachment.mediaUrl, message.attachmentUrl, message.mediaUrl);
  return {
    eventId: firstString(root.id, root.eventId),
    event: firstString(root.event, root.type) ?? "",
    messageIds: Array.from(new Set(ids)),
    phone: normalizeWhatsAppNumber(
      firstString(
        sender.phone,
        sender.phoneNumber,
        sender.id,
        message.from,
        message.participantId,
        conversation.participantId,
        conversation.participantUsername,
      ),
    ),
    text: firstString(message.text, message.message, message.body, asRecord(message.content).text),
    errorCode: firstString(error.code, errors.code, message.errorCode),
    errorMessage: firstString(error.message, error.title, errors.title, errors.message, message.errorMessage),
    test: root.test === true,
    conversationId: firstString(
      message.conversationId,
      conversation.id,
      conversation.conversationId,
      data.conversationId,
      root.conversationId,
    ),
    direction,
    senderName: firstString(sender.name, sender.displayName, sender.profileName, conversation.participantName),
    mediaType:
      firstString(attachment.type, attachment.mediaType, message.attachmentType, message.mediaType) ??
      (mediaUrl ? "file" : null),
    mediaUrl: mediaUrl && /^https:\/\//i.test(mediaUrl) ? mediaUrl : null,
  };
}

// ---------------------------------------------------------------------------------------------
// WhatsApp > Responses: the shared-number inbox.

/** WhatsApp only allows free text within 24 hours of the customer's last message. */
export const REPLY_WINDOW_MS = 24 * 60 * 60_000;
/** Chats (and webhook receipts) are deleted after 7 days to keep the database small. */
export const CHAT_RETENTION_MS = 7 * 24 * 60 * 60_000;
export const MAX_CHAT_TEXT = 4096;
export const CHAT_PREVIEW_LENGTH = 120;

export function replyWindowEndsAt(lastInboundAt: string | null | undefined) {
  const at = lastInboundAt ? Date.parse(lastInboundAt) : Number.NaN;
  return Number.isFinite(at) ? new Date(at + REPLY_WINDOW_MS).toISOString() : null;
}

export function isReplyWindowOpen(lastInboundAt: string | null | undefined, now: number) {
  const endsAt = replyWindowEndsAt(lastInboundAt);
  return endsAt !== null && Date.parse(endsAt) > now;
}

export function chatRetentionCutoff(now: number) {
  return new Date(now - CHAT_RETENTION_MS).toISOString();
}

const MEDIA_LABEL: Record<string, string> = {
  image: "📷 Photo",
  video: "🎥 Video",
  audio: "🎤 Voice note",
  file: "📎 File",
  document: "📎 Document",
  sticker: "Sticker",
  location: "📍 Location",
};

export function mediaLabel(mediaType: string | null | undefined) {
  return mediaType ? (MEDIA_LABEL[mediaType.toLowerCase()] ?? "📎 Attachment") : null;
}

/** One-line thread preview: the text (trimmed) or a media label. */
export function chatPreview(text: string | null | undefined, mediaType?: string | null) {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  const label = mediaLabel(mediaType);
  const value = clean || label || "";
  return value.length > CHAT_PREVIEW_LENGTH ? `${value.slice(0, CHAT_PREVIEW_LENGTH - 1)}…` : value;
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  CHAT_RETENTION_MS,
  chatPreview,
  chatRetentionCutoff,
  firstWhatsAppNumber,
  isReplyWindowOpen,
  replyWindowEndsAt,
  formatWhatsAppNumber,
  hmacSha256Hex,
  isOptOutReply,
  isWhatsAppSendStalled,
  normalizeWhatsAppNumber,
  parseNumberList,
  parseZernioWebhook,
  previewTemplateText,
  renderTemplateParams,
  shouldAdvanceStatus,
  slotPlaceholder,
  suggestedField,
  statusForWebhookEvent,
  templateParamSlots,
  validateParamMapping,
  verifyZernioSignature,
  zernioErrorMessage,
} from "../convex/whatsapp.lib.ts";

test("South African numbers normalise to WhatsApp digits", () => {
  assert.equal(normalizeWhatsAppNumber("082 123 4567"), "27821234567");
  assert.equal(normalizeWhatsAppNumber("+27 (0) 82 123 4567"), "27821234567");
  assert.equal(normalizeWhatsAppNumber("0027821234567"), "27821234567");
  assert.equal(normalizeWhatsAppNumber("821234567"), "27821234567");
  assert.equal(normalizeWhatsAppNumber("+44 7700 900123"), "447700900123");
  assert.equal(normalizeWhatsAppNumber("012 345 6789 ext 12"), "27123456789");
  assert.equal(normalizeWhatsAppNumber("123"), null);
  assert.equal(normalizeWhatsAppNumber(""), null);
  assert.equal(firstWhatsAppNumber("", "n/a", "0821234567"), "27821234567");
  assert.equal(formatWhatsAppNumber("27821234567"), "+27 82 123 4567");
  assert.deepEqual([...parseNumberList("0821234567, +27 83 000 0000;bad")], ["27821234567", "27830000000"]);
});

const template = {
  components: [
    { type: "HEADER", format: "TEXT", text: "Hi {{1}}" },
    { type: "BODY", text: "Hello {{1}}, {{2}} here from Cyphersoft. Book a demo for {{3}}." },
    { type: "FOOTER", text: "Reply STOP to opt out" },
    { type: "BUTTONS", buttons: [{ type: "URL", text: "Book", url: "https://x.test/{{1}}" }, { type: "QUICK_REPLY", text: "Later" }] },
  ],
};

test("template slots follow Zernio's order: header, body, URL buttons", () => {
  assert.deepEqual(
    templateParamSlots(template).map((slot) => `${slot.section}:${slot.index}`),
    ["header:1", "body:1", "body:2", "body:3", "button:0"],
  );
  assert.equal(templateParamSlots({ components: [{ type: "BODY", text: "No variables" }] }).length, 0);
});

test("params render from the recipient and the preview fills the text", () => {
  const mapping = [
    { field: "first_name" as const },
    { field: "first_name" as const },
    { field: "sender_name" as const },
    { field: "company" as const },
    { field: "custom" as const, customValue: "demo" },
  ];
  assert.equal(validateParamMapping(template, mapping), null);
  const params = renderTemplateParams(mapping, { name: "Thandi Nkosi", company: "", senderName: "Barry", companyName: "Cyphersoft" });
  assert.deepEqual(params, ["Thandi", "Thandi", "Barry", "your organization", "demo"]);
  assert.equal(
    previewTemplateText(template, params),
    "Hi Thandi\n\nHello Thandi, Barry here from Cyphersoft. Book a demo for your organization.\n\nReply STOP to opt out",
  );
  // A sender without a name falls back to the company name from the Company Profile.
  assert.equal(
    renderTemplateParams([{ field: "sender_name" as const }], { name: "", company: "", senderName: " ", companyName: "Acme Learning" })[0],
    "Acme Learning",
  );
  assert.match(validateParamMapping(template, mapping.slice(0, 2)) ?? "", /needs 5 values/);
  assert.match(
    validateParamMapping(template, [...mapping.slice(0, 4), { field: "custom" as const, customValue: " " }]) ?? "",
    /custom text/,
  );
});

test("named placeholders fill in order of appearance and map to CRM fields", () => {
  const named = {
    components: [
      {
        type: "BODY",
        text:
          "Hi {{first_name}} 👋 interest in an app for {{company}}. Best for [Organization name]. " +
          "Book: {{booking_link}}. Again {{first_name}}.\n\n{{sender_name}}",
      },
    ],
  };
  const slots = templateParamSlots(named);
  assert.deepEqual(slots.map(slotPlaceholder), ["{{first_name}}", "{{company}}", "{{booking_link}}", "{{sender_name}}"]);
  const mapping = slots.map((slot) => ({ field: suggestedField(slot) ?? ("custom" as const) }));
  assert.deepEqual(mapping.map((item) => item.field), ["first_name", "company", "booking_link", "sender_name"]);
  assert.equal(validateParamMapping(named, mapping), null);
  const params = renderTemplateParams(mapping, {
    name: "Thandi Nkosi",
    company: "Rosebank Primary",
    senderName: "Barry",
    bookingLink: "https://book.test/x",
    companyName: "Cyphersoft",
  });
  assert.deepEqual(params, ["Thandi", "Rosebank Primary", "https://book.test/x", "Barry"]);
  assert.equal(
    previewTemplateText(named, params),
    "Hi Thandi 👋 interest in an app for Rosebank Primary. Best for [Organization name]. Book: https://book.test/x. Again Thandi.\n\nBarry",
  );
  assert.match(validateParamMapping(named, []) ?? "", /needs 4 values/);
  assert.equal(suggestedField({ name: "favourite_colour" }), null);
  assert.equal(suggestedField({}), null);
});

test("status only moves forward", () => {
  assert.equal(shouldAdvanceStatus("sent", "delivered"), true);
  assert.equal(shouldAdvanceStatus("read", "delivered"), false);
  assert.equal(shouldAdvanceStatus("replied", "read"), false);
  assert.equal(shouldAdvanceStatus("sent", "failed"), true);
  assert.equal(shouldAdvanceStatus("delivered", "failed"), false);
  assert.equal(statusForWebhookEvent("message.read"), "read");
  assert.equal(statusForWebhookEvent("message.received"), null);
});

test("STOP replies are opt-outs", () => {
  assert.equal(isOptOutReply("STOP"), true);
  assert.equal(isOptOutReply(" Unsubscribe. "), true);
  assert.equal(isOptOutReply("stop sending me these"), false);
  assert.equal(isOptOutReply("Yes please"), false);
});

test("webhook signature is the hex HMAC-SHA256 of the raw body", async () => {
  const body = JSON.stringify({ id: "evt_1", event: "message.read" });
  const signature = await hmacSha256Hex("secret", body);
  assert.match(signature, /^[0-9a-f]{64}$/);
  assert.equal(await verifyZernioSignature("secret", body, signature), true);
  assert.equal(await verifyZernioSignature("secret", body, `sha256=${signature.toUpperCase()}`), true);
  assert.equal(await verifyZernioSignature("other", body, signature), false);
  assert.equal(await verifyZernioSignature("", body, signature), false);
  assert.equal(await verifyZernioSignature("secret", body, null), false);
});

test("webhook payloads are read defensively", () => {
  const delivered = parseZernioWebhook({
    id: "evt_2",
    event: "message.delivered",
    message: { id: "wamid.ABC", platformMessageId: "wamid.ABC" },
  });
  assert.deepEqual(delivered.messageIds, ["wamid.ABC"]);
  assert.equal(delivered.eventId, "evt_2");
  const received = parseZernioWebhook({
    id: "evt_3",
    event: "message.received",
    data: { message: { text: "STOP", sender: { phone: "+27 82 123 4567" } } },
  });
  assert.equal(received.phone, "27821234567");
  assert.equal(received.text, "STOP");
  const failed = parseZernioWebhook({ event: "message.failed", message: { id: "m1", error: { code: 131026, message: "Undeliverable" } } });
  assert.equal(failed.errorCode, "131026");
  assert.equal(failed.errorMessage, "Undeliverable");
});

test("stalled sends and Zernio errors", () => {
  const now = Date.parse("2026-11-12T10:00:00Z");
  assert.equal(isWhatsAppSendStalled({ status: "sending", continuingUntil: "2026-11-12T09:59:00Z", updatedAt: "" }, now), true);
  assert.equal(isWhatsAppSendStalled({ status: "sending", continuingUntil: "2026-11-12T10:01:00Z", updatedAt: "" }, now), false);
  assert.equal(isWhatsAppSendStalled({ status: "sent", updatedAt: "2026-11-12T09:00:00Z" }, now), false);
  assert.match(zernioErrorMessage(401, {}), /API key/);
  assert.match(zernioErrorMessage(400, { code: "TEMPLATE_REQUIRED" }), /approved template/);
  assert.equal(zernioErrorMessage(500, { message: "Boom" }), "Boom");
});

test("Responses: free-text replies only within 24 hours of the customer's last message", () => {
  const last = "2026-11-10T08:00:00.000Z";
  const at = (iso: string) => Date.parse(iso);
  assert.equal(replyWindowEndsAt(last), "2026-11-11T08:00:00.000Z");
  assert.equal(isReplyWindowOpen(last, at("2026-11-11T07:59:59.000Z")), true);
  assert.equal(isReplyWindowOpen(last, at("2026-11-11T08:00:00.000Z")), false);
  assert.equal(isReplyWindowOpen(null, at("2026-11-10T09:00:00.000Z")), false);
  assert.equal(replyWindowEndsAt("not a date"), null);
});

test("Responses: chats older than 7 days are cleared", () => {
  const now = Date.parse("2026-11-12T12:00:00.000Z");
  assert.equal(chatRetentionCutoff(now), "2026-11-05T12:00:00.000Z");
  assert.equal(CHAT_RETENTION_MS, 7 * 24 * 60 * 60 * 1000);
});

test("Responses: thread previews are one short line or a media label", () => {
  assert.equal(chatPreview("  Hello\n  there  "), "Hello there");
  assert.equal(chatPreview("", "image"), "📷 Photo");
  assert.equal(chatPreview(null, "weird"), "📎 Attachment");
  const long = chatPreview("x".repeat(500));
  assert.equal(long.length, 120);
  assert.ok(long.endsWith("…"));
});

test("Responses: webhooks carry the conversation, direction, sender and media", () => {
  const incoming = parseZernioWebhook({
    id: "evt_9",
    event: "message.received",
    account: { accountId: "acc_1" },
    message: {
      id: "wamid.IN",
      conversationId: "conv_1",
      direction: "incoming",
      text: "Yes please, send the quote",
      sender: { name: "Thandi", phone: "0821234567" },
      attachments: [{ type: "image", url: "https://cdn.zernio.com/a.jpg" }],
    },
  });
  assert.equal(incoming.conversationId, "conv_1");
  assert.equal(incoming.direction, "incoming");
  assert.equal(incoming.senderName, "Thandi");
  assert.equal(incoming.phone, "27821234567");
  assert.equal(incoming.mediaType, "image");
  assert.equal(incoming.mediaUrl, "https://cdn.zernio.com/a.jpg");
  const echo = parseZernioWebhook({ event: "message.received", message: { direction: "outgoing", text: "hi" } });
  assert.equal(echo.direction, "outgoing");
  const unsafe = parseZernioWebhook({ event: "message.received", message: { attachmentUrl: "javascript:alert(1)" } });
  assert.equal(unsafe.mediaUrl, null);
  const plain = parseZernioWebhook({ event: "message.received", message: { text: "hi" } });
  assert.equal(plain.conversationId, null);
  assert.equal(plain.direction, null);
  assert.equal(plain.mediaType, null);
});

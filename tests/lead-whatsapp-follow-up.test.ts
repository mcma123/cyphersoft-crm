import assert from "node:assert/strict";
import test from "node:test";
import {
  hasWhatsAppFollowUpFilter,
  leadWhatsAppFollowUpMap,
  WHATSAPP_FOLLOW_UP_VALUES,
  whatsAppFollowUpStatus,
} from "../convex/leadWhatsAppFollowUp.lib.ts";

const NOW = Date.parse("2026-11-17T10:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();
const [NOT_YET, ONCE, TWICE_PLUS] = WHATSAPP_FOLLOW_UP_VALUES;

const lead = { _id: "lead1", phones: ["27821234567"] };
const emailed = [{ targetType: "lead", targetId: "lead1", status: "sent" }];
const base = {
  bulkEmails: emailed,
  demos: [],
  bookedLinks: [],
  deals: [],
  whatsApps: [],
  threads: [],
  probabilities: new Map([["lead1", 10]]),
};
type Sources = Parameters<typeof leadWhatsAppFollowUpMap>[1];
const valueFor = (overrides: Partial<Sources> = {}) =>
  leadWhatsAppFollowUpMap([lead], { ...base, ...overrides }, NOW).get("lead1") ?? "";
const whatsApp = (overrides: Partial<Sources["whatsApps"][number]> = {}) => ({
  targetType: "lead",
  targetId: "lead1",
  phone: "27821234567",
  status: "delivered",
  sentAt: daysAgo(10),
  createdAt: daysAgo(10),
  ...overrides,
});

test("an emailed 10% lead with no other engagement is ready for a first WhatsApp", () => {
  assert.equal(valueFor(), NOT_YET);
});

test("needs a sent bulk email and 10%", () => {
  assert.equal(valueFor({ bulkEmails: [] }), "");
  assert.equal(valueFor({ bulkEmails: [{ targetType: "lead", targetId: "lead1", status: "failed" }] }), "");
  assert.equal(valueFor({ probabilities: new Map([["lead1", 20]]) }), "");
  assert.equal(valueFor({ probabilities: new Map() }), "");
});

test("any demo, on the lead or its deal, excludes the lead (even Cancelled)", () => {
  assert.equal(valueFor({ demos: [{ sourceLeadId: "lead1" }] }), "");
  assert.equal(
    valueFor({ demos: [{ sourceDealId: "deal1" }], deals: [{ _id: "deal1", sourceLeadId: "lead1" }] }),
    "",
  );
});

test("a booked booking link excludes the lead", () => {
  assert.equal(valueFor({ bookedLinks: [{ leadId: "lead1" }] }), "");
});

test("a WhatsApp reply or a customer message in Responses excludes the lead", () => {
  assert.equal(valueFor({ whatsApps: [whatsApp({ status: "replied" })] }), "");
  assert.equal(valueFor({ threads: [{ phone: "27821234567", lastInboundAt: daysAgo(30) }] }), "");
  // A thread with only our messages is not a reply.
  assert.equal(valueFor({ threads: [{ phone: "27821234567", lastInboundAt: null }] }), NOT_YET);
});

test("a WhatsApp in the last 7 days excludes the lead; older ones count", () => {
  assert.equal(valueFor({ whatsApps: [whatsApp({ sentAt: daysAgo(3) })] }), "");
  assert.equal(valueFor({ whatsApps: [whatsApp({ sentAt: daysAgo(8) })] }), ONCE);
  assert.equal(
    valueFor({ whatsApps: [whatsApp({ sentAt: daysAgo(20) }), whatsApp({ sentAt: daysAgo(9), status: "read" })] }),
    TWICE_PLUS,
  );
});

test("failed or pending WhatsApps do not count", () => {
  assert.equal(
    valueFor({ whatsApps: [whatsApp({ status: "failed", sentAt: null, createdAt: daysAgo(1) })] }),
    NOT_YET,
  );
});

test("WhatsApps to the lead's deal or number count for the lead", () => {
  assert.equal(
    valueFor({
      deals: [{ _id: "deal1", sourceLeadId: "lead1" }],
      whatsApps: [whatsApp({ targetType: "deal", targetId: "deal1", phone: "27000000000" })],
    }),
    ONCE,
  );
  assert.equal(valueFor({ whatsApps: [whatsApp({ targetType: "contact", targetId: "contact9" })] }), ONCE);
  assert.equal(
    valueFor({ whatsApps: [whatsApp({ targetType: "organization", targetId: "organization9", status: "replied" })] }),
    "",
  );
  // Another number, another record: not this lead.
  assert.equal(valueFor({ whatsApps: [whatsApp({ targetType: "contact", targetId: "c", phone: "27999999999" })] }), NOT_YET);
});

test("status rule and filter detection", () => {
  const input = {
    bulkEmailsSent: 1,
    probability: 10,
    hasDemo: false,
    booked: false,
    replied: false,
    whatsAppsSent: 0,
    lastWhatsAppMs: null,
    nowMs: NOW,
  };
  assert.equal(whatsAppFollowUpStatus(input), NOT_YET);
  assert.equal(whatsAppFollowUpStatus({ ...input, hasDemo: true }), "");
  assert.equal(whatsAppFollowUpStatus({ ...input, whatsAppsSent: 3, lastWhatsAppMs: NOW - 8 * 86_400_000 }), TWICE_PLUS);
  assert.equal(hasWhatsAppFollowUpFilter([{ column: "whatsAppFollowUp" }]), true);
  assert.equal(hasWhatsAppFollowUpFilter([{ column: "emailFollowUp" }]), false);
});

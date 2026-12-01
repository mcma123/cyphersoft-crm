import assert from "node:assert/strict";
import test from "node:test";
import {
  BULK_EMAIL_CONTINUATION_LEASE_MS,
  MAX_BULK_EMAIL_RECIPIENTS,
  MAX_BULK_EMAIL_SOURCE_RECORDS,
  MAX_LARGE_BULK_EMAIL_RECIPIENTS,
  bulkEmailLimits,
  isBulkEmailStalled,
  MAX_EMAIL_ATTACHMENT_BYTES,
  groupBulkEmailRecipients,
  isValidRecipientEmail,
  pickEmailableContact,
  renderBulkEmailTemplate,
  validateBulkEmailContent,
  validateEmailAttachmentFile,
  validateEmailAttachmentSet,
  type ResolvedSource,
} from "../convex/bulkEmail.lib.ts";

type Target = { type: string; id: string };

function resolved(sourceId: string, email: string, name = "Thandi Mokoena"): ResolvedSource<Target> {
  return {
    sourceId,
    sourceLabel: `Task ${sourceId}`,
    outcome: { kind: "resolved", email, name, company: "Sunrise Primary", target: { type: "lead", id: `lead-${sourceId}` } },
  };
}

test("recipients are de-duplicated by normalized email and keep every source task", () => {
  const result = groupBulkEmailRecipients([
    resolved("t1", "thandi@sunrise.co.za"),
    resolved("t2", "  THANDI@sunrise.co.za "),
    resolved("t3", "principal@hill.co.za", "Mr Hill"),
    resolved("t1", "thandi@sunrise.co.za"),
  ]);
  assert.equal(result.recipients.length, 2);
  assert.deepEqual(result.recipients[0].sourceIds, ["t1", "t2"]);
  assert.equal(result.recipients[0].email, "thandi@sunrise.co.za");
  assert.deepEqual(result.recipients[1].sourceIds, ["t3"]);
});

test("missing and suppressed sources are reported and never become recipients", () => {
  const result = groupBulkEmailRecipients<Target>([
    resolved("t1", "ok@organization.co.za"),
    { sourceId: "t2", sourceLabel: "Internal admin", outcome: { kind: "missing", reason: "No linked person." } },
    {
      sourceId: "t3",
      sourceLabel: "Bounced lead",
      outcome: { kind: "suppressed", email: "gone@organization.co.za", reason: "Previous delivery bounced." },
    },
  ]);
  assert.deepEqual(result.recipients.map((item) => item.email), ["ok@organization.co.za"]);
  assert.deepEqual(result.missing, [{ sourceId: "t2", sourceLabel: "Internal admin", reason: "No linked person." }]);
  assert.equal(result.suppressed[0].email, "gone@organization.co.za");
});

test("organization recipient resolution prefers primary contacts and skips opted-out or invalid ones", () => {
  const contacts = [
    { id: "c1", email: "bad-address", isPrimaryForOrganization: true },
    { id: "c2", email: "teacher@organization.co.za", isPrimaryForOrganization: false },
    { id: "c3", email: "optout@organization.co.za", isPrimaryForOrganization: true, emailOptOut: true },
    { id: "c4", email: "head@organization.co.za", isPrimaryForOrganization: true },
  ];
  assert.equal(pickEmailableContact(contacts)?.id, "c4");
  assert.equal(pickEmailableContact(contacts.slice(0, 3))?.id, "c2");
  assert.equal(pickEmailableContact([contacts[0], contacts[2]]), undefined);
  assert.equal(isValidRecipientEmail("  Head@Organization.co.za "), true);
  assert.equal(isValidRecipientEmail("no-at-sign"), false);
});

test("templates personalize each recipient with safe fallbacks", () => {
  const values = { firstName: "Thandi", name: "Thandi Mokoena", company: "Sunrise Primary", senderName: "Sam Sales" };
  assert.equal(
    renderBulkEmailTemplate("Hi {{first_name}} at {{ company }}, from {{SENDER_NAME}} ({{unknown}})", values),
    "Hi Thandi at Sunrise Primary, from Sam Sales ({{unknown}})",
  );
  assert.equal(
    renderBulkEmailTemplate("Hi {{first_name}} / {{name}} / {{company}}", { firstName: "", name: "", company: "", senderName: "" }),
    "Hi there / there / your organization",
  );
});

test("subject and message are validated and normalized", () => {
  assert.deepEqual(validateBulkEmailContent(" Price\r\nlist ", " Body "), { ok: true, subject: "Price list", message: "Body" });
  assert.equal(validateBulkEmailContent("", "Body").ok, false);
  assert.equal(validateBulkEmailContent("Subject", " ").ok, false);
  assert.equal(validateBulkEmailContent("x".repeat(201), "Body").ok, false);
  assert.equal(validateBulkEmailContent("Subject", "x".repeat(5_001)).ok, false);
});

test("attachments are limited by type, size, count, and total size", () => {
  const pdf = { name: "Price list 2026.pdf", size: 1_000, contentType: "application/pdf" };
  assert.equal(validateEmailAttachmentFile(pdf), null);
  assert.match(validateEmailAttachmentFile({ ...pdf, contentType: "application/x-msdownload" }) ?? "", /PDF, Word/);
  assert.match(validateEmailAttachmentFile({ ...pdf, size: MAX_EMAIL_ATTACHMENT_BYTES + 1 }) ?? "", /10 MB/);
  assert.match(validateEmailAttachmentFile({ ...pdf, size: 0 }) ?? "", /empty/);
  assert.match(validateEmailAttachmentFile({ ...pdf, name: "  " }) ?? "", /name is required/);
  assert.equal(validateEmailAttachmentSet([{ size: 1 }, { size: 1 }, { size: 1 }]), null);
  assert.match(validateEmailAttachmentSet([{ size: 1 }, { size: 1 }, { size: 1 }, { size: 1 }]) ?? "", /at most 3/);
  assert.match(validateEmailAttachmentSet([{ size: 9e6 }, { size: 9e6 }, { size: 9e6 }]) ?? "", /20 MB/);
});

test("only Emails > Send may email up to 1,000 recipients", () => {
  assert.deepEqual(bulkEmailLimits(), {
    maxRecipients: MAX_BULK_EMAIL_RECIPIENTS,
    maxSources: MAX_BULK_EMAIL_SOURCE_RECORDS,
  });
  assert.deepEqual(bulkEmailLimits(true), {
    maxRecipients: MAX_LARGE_BULK_EMAIL_RECIPIENTS,
    maxSources: MAX_LARGE_BULK_EMAIL_RECIPIENTS,
  });
  assert.equal(MAX_BULK_EMAIL_RECIPIENTS, 100);
  assert.equal(MAX_LARGE_BULK_EMAIL_RECIPIENTS, 1000);
});

test("a sending batch is stalled only once its lease has expired", () => {
  const now = Date.parse("2026-10-22T10:00:00.000Z");
  const live = new Date(now + BULK_EMAIL_CONTINUATION_LEASE_MS).toISOString();
  const expired = new Date(now - 1).toISOString();
  assert.equal(isBulkEmailStalled("sending", live, now), false);
  assert.equal(isBulkEmailStalled("sending", expired, now), true);
  assert.equal(isBulkEmailStalled("sending", undefined, now), true);
  assert.equal(isBulkEmailStalled("sent", expired, now), false);
  assert.equal(isBulkEmailStalled("partially_sent", undefined, now), false);
});

test("quote and invoice emails detect per-person variables", async () => {
  const { personalVariablesIn } = await import("../convex/bulkEmail.lib.ts");
  assert.deepEqual(personalVariablesIn("Quote for {{company}}", "Regards {{sender_name}}"), []);
  assert.deepEqual(
    personalVariablesIn("Hi {{ First_Name }}", undefined, '{"text":"{{booking_link}} {{name}} {{first_name}}"}'),
    ["{{first_name}}", "{{booking_link}}", "{{name}}"],
  );
});

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const bundle = await build({
  stdin: {
    contents: `export { quoteDueDate } from './convex/quoteDueDate.lib';
      export { searchQuoteEmailRecipients, validRecipientEmail, parseRecipientEmails, recipientListError, currentRecipientEntry, appendRecipientEmail, MAX_DOCUMENT_EMAIL_RECIPIENTS, recipientNamesByEmail, quoteLinkedRecipientEmail } from './convex/quoteEmailRecipients.lib';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: "node", format: "cjs", packages: "external",
});
const loaded = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url), loaded, loaded.exports,
);
const {
  quoteDueDate, searchQuoteEmailRecipients, validRecipientEmail,
  parseRecipientEmails, recipientListError, currentRecipientEntry, appendRecipientEmail, MAX_DOCUMENT_EMAIL_RECIPIENTS, recipientNamesByEmail, quoteLinkedRecipientEmail,
} = loaded.exports;

test("quote due dates add 30 calendar days across month, year and leap boundaries", () => {
  for (const [created, expected] of [
    ["2026-10-06T15:30:00.000Z", "2026-11-05"],
    ["2026-12-15T23:59:59.999Z", "2027-01-14"],
    ["2028-02-01", "2028-03-02"],
    ["2027-02-01", "2027-03-03"],
  ]) assert.equal(quoteDueDate(created), expected);
  assert.throws(() => quoteDueDate("invalid"), /creation date/);
});

const lead = { _id: "l1", name: "Rooksana", company: "Al Huda Girls Academy", email: " ROOKSANA@example.com ", updatedAt: "2026-10-06" };
const deal = { _id: "d1", name: "Robotics package", account: lead.company, contactName: "Rooksana", contactEmail: "sales@example.com", sourceLeadId: "l1", updatedAt: "2026-10-06" };

test("one letter offers leads and deals, and names/company/email are searchable", () => {
  const results = searchQuoteEmailRecipients([lead], [deal], [], "R");
  assert.deepEqual(new Set(results.map(r => r.kind)), new Set(["lead", "deal"]));
  assert.equal(results.find(r => r.kind === "lead").email, "rooksana@example.com");
  for (const query of ["Rooksana", "al huda", "example.com"]) {
    assert.equal(searchQuoteEmailRecipients([lead], [deal], [], query).length, 2);
  }
  assert.deepEqual(searchQuoteEmailRecipients([lead], [deal], [], "  "), []);
  assert.deepEqual(searchQuoteEmailRecipients([lead], [deal], [], "no match"), []);
});

test("deals resolve saved contact emails then linked lead emails when their own email is missing", () => {
  const missing = { ...deal, contactEmail: "", sourceContactId: "c1" };
  assert.equal(searchQuoteEmailRecipients([lead], [missing], [{ _id: "c1", email: "contact@example.com" }], "robot").find(r => r.kind === "deal").email, "contact@example.com");
  assert.equal(searchQuoteEmailRecipients([lead], [missing], [], "robot").find(r => r.kind === "deal").email, "rooksana@example.com");
  assert.equal(searchQuoteEmailRecipients([], [missing], [], "robot")[0].email, null);
});

test("missing/invalid emails cannot be selected and refreshed data supplies the new address", () => {
  assert.equal(validRecipientEmail("Rooksana"), null);
  assert.equal(validRecipientEmail("a@b"), null);
  assert.equal(searchQuoteEmailRecipients([{ ...lead, email: "invalid" }], [], [], "R")[0].email, null);
  assert.equal(searchQuoteEmailRecipients([{ ...lead, email: "new@example.com" }], [], [], "R")[0].email, "new@example.com");
});

test("search returns bounded suggestions without merging people who share an email", () => {
  const leads = Array.from({ length: 30 }, (_, i) => ({ ...lead, _id: `l${i}`, name: `Recipient ${i}` }));
  const results = searchQuoteEmailRecipients(leads, [], [], "R");
  assert.equal(results.length, 20);
  assert.equal(new Set(results.map(r => r.id)).size, 20);
});

test("the To field accepts several addresses separated by semicolons, commas or spaces", () => {
  const parsed = parseRecipientEmails("Principal@alhudaacademy.co.za; rooksana.charfaray@gmail.com");
  assert.deepEqual(parsed, { emails: ["principal@alhudaacademy.co.za", "rooksana.charfaray@gmail.com"], invalid: [] });
  assert.equal(recipientListError(parsed), null);
  assert.deepEqual(parseRecipientEmails(" a@x.co , b@y.co A@x.co;; ").emails, ["a@x.co", "b@y.co"]);
  assert.deepEqual(parseRecipientEmails("a@x.co Rooksana").invalid, ["Rooksana"]);
  assert.match(recipientListError(parseRecipientEmails("a@x.co; Rooksana")), /Rooksana/);
  assert.match(recipientListError(parseRecipientEmails("  ")), /valid email/);
  const many = Array.from({ length: MAX_DOCUMENT_EMAIL_RECIPIENTS + 1 }, (_, i) => `p${i}@x.co`).join(";");
  assert.match(recipientListError(parseRecipientEmails(many)), /at most/);
});

test("recipient search uses the entry being typed and selections append to the list", () => {
  assert.equal(currentRecipientEntry("a@x.co; rook"), "rook");
  assert.equal(currentRecipientEntry("a@x.co; "), "");
  assert.equal(appendRecipientEmail("a@x.co; rook", "rooksana@gmail.com"), "a@x.co; rooksana@gmail.com; ");
  assert.equal(appendRecipientEmail("", "a@x.co"), "a@x.co; ");
  assert.equal(appendRecipientEmail("A@x.co; a", "a@x.co"), "A@x.co; ");
});

test("quote email recipients get names from contacts, then leads, then deals", () => {
  const lead = { _id: "l1", name: "Rosebank lead", company: "Rosebank High", email: "Thandi@Organization.co.za",
    firstName: "Thandi", lastName: "Mokoena", updatedAt: "" };
  const deal = { _id: "d1", name: "Deal", account: "Rosebank High", contactName: "Sipho Dube",
    contactEmail: "sipho@organization.co.za", updatedAt: "" };
  const contact = { email: "sipho@organization.co.za", fullName: "Sipho N. Dube" };
  assert.deepEqual(
    recipientNamesByEmail(["thandi@organization.co.za", "sipho@organization.co.za", "unknown@organization.co.za"], [lead], [deal], [contact]),
    [
      { email: "thandi@organization.co.za", name: "Thandi Mokoena" },
      { email: "sipho@organization.co.za", name: "Sipho N. Dube" },
      { email: "unknown@organization.co.za", name: "" },
    ],
  );
});

test("Send quote prefills the deal email, then its contact, then its lead", () => {
  const lead = { email: "Lead@Organization.co.za" };
  const contact = { email: "contact@organization.co.za" };
  assert.equal(quoteLinkedRecipientEmail({ deal: { contactEmail: " Deal@Organization.co.za " }, contact, lead }), "deal@organization.co.za");
  assert.equal(quoteLinkedRecipientEmail({ deal: { contactEmail: "" }, contact, lead }), "contact@organization.co.za");
  assert.equal(quoteLinkedRecipientEmail({ deal: { contactEmail: "not-an-email" }, contact: null, lead }), "lead@organization.co.za");
  assert.equal(quoteLinkedRecipientEmail({ lead }), "lead@organization.co.za");
  assert.equal(quoteLinkedRecipientEmail({ deal: null, contact: { email: "" }, lead: { email: "nope" } }), null);
  assert.equal(quoteLinkedRecipientEmail({}), null);
});

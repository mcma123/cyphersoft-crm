import test from "node:test";
import assert from "node:assert/strict";
import {
  CONTACT_LEAD_SOURCE,
  addContactLeadResults,
  contactLeadName,
  contactLeadSummary,
  contactToLeadInput,
  emptyContactLeadResult,
  matchesOpenLead,
} from "../convex/contactLead.lib.ts";
import { LEAD_SOURCES } from "../convex/leadSources.lib.ts";
import { DROPDOWN_FIELD_DEFS, isLockedOption } from "../convex/dropdownOptions.lib.ts";

const contact = {
  fullName: "Thandi  Mokoena",
  email: " thandi@organization.co.za ",
  phone: "011 555 0100",
  mobile: "082 555 0100",
  title: "",
  position: "Principal",
};

test("Existing Contact is a listed, locked lead source", () => {
  assert.ok((LEAD_SOURCES as readonly string[]).includes(CONTACT_LEAD_SOURCE));
  assert.ok(DROPDOWN_FIELD_DEFS.leadSource.defaults.includes(CONTACT_LEAD_SOURCE));
  assert.equal(isLockedOption("leadSource", "existing contact"), true);
});

test("names use stored first/last, else split the full name", () => {
  assert.deepEqual(contactLeadName({ fullName: "A B", firstName: "Ann", lastName: "Bee" }), {
    firstName: "Ann",
    lastName: "Bee",
  });
  assert.deepEqual(contactLeadName({ fullName: "Mary Jane van Wyk" }), { firstName: "Mary", lastName: "Jane van Wyk" });
  assert.deepEqual(contactLeadName({ fullName: "John Smith", firstName: "John" }), { firstName: "John", lastName: "Smith" });
});

test("maps a contact to lead fields with organization, region, and fixed defaults", () => {
  const result = contactToLeadInput(contact, { organizationName: "Sunrise Primary", accountName: "Acme", organizationRegion: "Gauteng" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.input, {
    firstName: "Thandi",
    lastName: "Mokoena",
    contactName: "Thandi Mokoena",
    company: "Sunrise Primary",
    email: "thandi@organization.co.za",
    phone: "011 555 0100",
    mobile: "082 555 0100",
    title: "Principal",
    state: "Gauteng",
    leadSource: "Existing Contact",
    leadStatus: "New",
    rating: "Unrated",
    dataSource: "Contacts module",
  });
});

test("company falls back organization → account → contact name; region prefers mailing province", () => {
  const withAccount = contactToLeadInput({ ...contact, mailingStateProvince: "KZN" }, { accountName: "Acme", organizationRegion: "Gauteng" });
  assert.ok(withAccount.ok);
  if (withAccount.ok) {
    assert.equal(withAccount.input.company, "Acme");
    assert.equal(withAccount.input.state, "KZN");
  }
  const alone = contactToLeadInput(contact);
  assert.ok(alone.ok);
  if (alone.ok) assert.equal(alone.input.company, "Thandi Mokoena");
});

test("single-word names still produce a last name", () => {
  const result = contactToLeadInput({ ...contact, fullName: "Sipho" });
  assert.ok(result.ok);
  if (result.ok) assert.deepEqual([result.input.firstName, result.input.lastName], ["Sipho", "Sipho"]);
});

test("archived and email-less contacts are skipped", () => {
  assert.deepEqual(contactToLeadInput({ ...contact, email: "  " }), { ok: false, reason: "no-email" });
  assert.deepEqual(contactToLeadInput({ ...contact, archivedAt: "2026-01-01" }), { ok: false, reason: "archived" });
});

test("open-lead matching: email ignores case, name match, closed/archived ignored", () => {
  const lead = { email: "THANDI@organization.co.za", name: "Someone else", leadStatus: "New" };
  assert.equal(matchesOpenLead(contact, lead), true);
  assert.equal(matchesOpenLead(contact, { email: "x@y.z", name: "thandi mokoena", leadStatus: "Working" }), true);
  assert.equal(matchesOpenLead(contact, { ...lead, leadStatus: "Converted" }), false);
  assert.equal(matchesOpenLead(contact, { ...lead, leadStatus: "Disqualified" }), false);
  assert.equal(matchesOpenLead(contact, { ...lead, archivedAt: "2026-01-01" }), false);
  assert.equal(matchesOpenLead(contact, { email: "x@y.z", name: "Other", leadStatus: "New" }), false);
});

test("bulk results add up and summarise", () => {
  const total = addContactLeadResults(
    { ...emptyContactLeadResult(), created: 2, skippedNoEmail: 1 },
    { ...emptyContactLeadResult(), created: 1, existing: 3 },
  );
  assert.deepEqual(total, { created: 3, existing: 3, skippedNoEmail: 1, skippedArchived: 0, failed: 0 });
  assert.equal(contactLeadSummary(total), "3 leads created · 3 already leads · 1 skipped (no email)");
});

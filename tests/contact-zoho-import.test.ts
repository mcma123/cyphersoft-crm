import assert from "node:assert/strict";
import test from "node:test";
import {
  contactEmailIdentity,
  contactNameAccountIdentity,
  inferContactPosition,
  importedContactOwner,
} from "../convex/contactImport.lib.ts";
import {
  contactImportColumns,
  mapContactImportRow,
} from "../src/features/contacts/application/contact-spreadsheet.ts";

test("contact import template keeps business fields and excludes Zoho identifiers and owners", () => {
  assert.equal(contactImportColumns.includes("Contact Name"), true);
  assert.equal(contactImportColumns.includes("Account Name"), true);
  assert.equal(contactImportColumns.includes("Mobile"), true);
  assert.equal(
    contactImportColumns.some(
      (column) => /(^|\.)id$/i.test(column) || /owner|created by|modified by/i.test(column),
    ),
    false,
  );
});

test("maps the retained Zoho contact columns without provider metadata", () => {
  const mapped = mapContactImportRow({
    "Record Id": "zcrm_contact_1",
    "Contact Owner.id": "zcrm_user_1",
    "Contact Owner": "Legacy Owner",
    "First Name": "Thandi",
    "Last Name": "Mokoena",
    "Contact Name": "Thandi Mokoena",
    "Account Name.id": "zcrm_account_1",
    "Account Name": "St Theresa's Organization",
    Email: "THANDI@EXAMPLE.ORG",
    Title: "Head of Academics",
    Department: "Academics",
    Phone: "011 555 0100",
    Mobile: "082 555 0101",
    Description: "Primary contact",
    "Email Opt Out": "true",
    "Last Activity Time": "2026-09-15 10:30:00",
    "Mailing address building/flat": "Admin Block",
    "Mailing street": "1 Main Road",
    "Mailing city": "Johannesburg",
    "Mailing state/province": "Gauteng",
    "Mailing postal": "2001",
    "Mailing country": "South Africa",
    "Created Time": "2026-07-22 12:43:14",
    "Modified Time": "2026-09-17 09:00:00",
  });

  assert.deepEqual(mapped, {
    firstName: "Thandi",
    lastName: "Mokoena",
    fullName: "Thandi Mokoena",
    organizationName: "St Theresa's Organization",
    email: "THANDI@EXAMPLE.ORG",
    title: "Head of Academics",
    department: "Academics",
    phone: "011 555 0100",
    mobile: "082 555 0101",
    notes: "Primary contact",
    emailOptOut: true,
    lastActivityAt: "2026-09-15T10:30:00+02:00",
    mailingAddressLine1: "Admin Block",
    mailingStreet: "1 Main Road",
    mailingCity: "Johannesburg",
    mailingStateProvince: "Gauteng",
    mailingPostalCode: "2001",
    mailingCountry: "South Africa",
    sourceCreatedAt: "2026-07-22T12:43:14+02:00",
    sourceUpdatedAt: "2026-09-17T09:00:00+02:00",
  });
  assert.equal("ownerName" in mapped, false);
  assert.equal("recordId" in mapped, false);
});

test("falls back to first and last name and normalizes boolean and Excel timestamps", () => {
  const mapped = mapContactImportRow({
    "First Name": "Amina",
    "Last Name": "Khan",
    "Account Name": "Example Organization",
    "Email Opt Out": false,
    "Created Time": 46_000,
  });

  assert.equal(mapped.fullName, "Amina Khan");
  assert.equal(mapped.emailOptOut, false);
  assert.match(mapped.sourceCreatedAt, /^2025-/);
});

test("infers canonical positions from job title and department", () => {
  assert.equal(inferContactPosition("Chief Executive Officer"), "CEO/Managing Director");
  assert.equal(inferContactPosition("Co-Founder"), "Owner/Director");
  assert.equal(inferContactPosition("Head of Sales"), "Director");
  assert.equal(inferContactPosition("Financial Accountant"), "Finance");
  assert.equal(inferContactPosition("Purchasing Officer"), "Procurement");
  assert.equal(inferContactPosition("Account Manager", "Sales"), "Sales");
  assert.equal(inferContactPosition("Office Manager"), "Operations");
  assert.equal(inferContactPosition("Project Manager"), "Manager");
  assert.equal(inferContactPosition("Mr"), "Other");
});

test("contact duplicate identities ignore punctuation, case, and Zoho IDs", () => {
  assert.equal(contactEmailIdentity(" THANDI@EXAMPLE.ORG "), "email:thandi@example.org");
  assert.equal(
    contactNameAccountIdentity("Thandi Mokoena", "St. Theresa's Organization"),
    contactNameAccountIdentity("THANDI MOKOENA", "St Theresas Organization"),
  );
});

test("contact imports derive ownership only from the authenticated actor", () => {
  assert.deepEqual(importedContactOwner({ _id: "actor-1", fullName: "Importing User" }), {
    ownerUserId: "actor-1",
    ownerName: "Importing User",
  });
});

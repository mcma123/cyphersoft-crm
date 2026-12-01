import assert from "node:assert/strict";
import test from "node:test";
import {
  accountDuplicateIdentities,
  addIdentityKeys,
  findDuplicateReason,
  leadDuplicateIdentities,
  normalizeEmail,
  normalizePhone,
  normalizeWebsiteHost,
} from "../convex/importDeduplication.lib.ts";

function keysFor(identities: ReturnType<typeof leadDuplicateIdentities>) {
  return new Set(identities.map((identity) => identity.key));
}

test("normalizes email and South African phone variants", () => {
  assert.equal(normalizeEmail("  Person@Example.COM "), "person@example.com");
  assert.equal(normalizePhone("082 123 4567"), "27821234567");
  assert.equal(normalizePhone("+27 (82) 123-4567"), "27821234567");
  assert.equal(normalizePhone("0027 82 123 4567"), "27821234567");
  assert.equal(normalizePhone("123"), "");
});

test("matches lead email regardless of case, whitespace, or company", () => {
  const known = keysFor(
    leadDuplicateIdentities({
      email: "person@example.com",
      firstName: "First",
      lastName: "Person",
      company: "Original Company",
    }),
  );
  const reason = findDuplicateReason(
    known,
    leadDuplicateIdentities({
      email: " PERSON@EXAMPLE.COM ",
      firstName: "Other",
      lastName: "Name",
      company: "Different Company",
    }),
  );
  assert.equal(reason, "email");
});

test("matches a mobile number against an existing phone number", () => {
  const known = keysFor(leadDuplicateIdentities({ phone: "082 123 4567", company: "Alpha" }));
  const reason = findDuplicateReason(
    known,
    leadDuplicateIdentities({ mobile: "+27 82 123 4567", company: "Beta" }),
  );
  assert.equal(reason, "phone");
});

test("matches normalized person name only within the same company", () => {
  const known = keysFor(
    leadDuplicateIdentities({
      firstName: "Thandi",
      lastName: "Mokoena",
      company: "ACME (Pty) Ltd",
    }),
  );

  assert.equal(
    findDuplicateReason(
      known,
      leadDuplicateIdentities({
        firstName: " THANDI ",
        lastName: "Mokoena",
        company: "acme pty ltd",
      }),
    ),
    "name",
  );
  assert.equal(
    findDuplicateReason(
      known,
      leadDuplicateIdentities({
        firstName: "Thandi",
        lastName: "Mokoena",
        company: "Another Company",
      }),
    ),
    null,
  );
});

test("allows different named contacts at the same company", () => {
  const known = keysFor(
    leadDuplicateIdentities({ firstName: "Sam", lastName: "One", company: "Acme" }),
  );
  assert.equal(
    findDuplicateReason(
      known,
      leadDuplicateIdentities({ firstName: "Sam", lastName: "Two", company: "Acme" }),
    ),
    null,
  );
});

test("uses organization as a fallback for company-only lead rows", () => {
  const known = keysFor(leadDuplicateIdentities({ company: "Rosebank Primary" }));
  assert.equal(
    findDuplicateReason(known, leadDuplicateIdentities({ company: "rosebank-primary" })),
    "organization",
  );
});

test("normalizes account names and website domains", () => {
  const identities = accountDuplicateIdentities({
    name: "Example & Sons (Pty) Ltd",
    website: "https://www.Example.co.za/about",
  });
  const known = new Set(identities.map((identity) => identity.key));

  assert.equal(
    findDuplicateReason(
      known,
      accountDuplicateIdentities({ name: "example and sons pty ltd", website: "" }),
    ),
    "organization",
  );
  assert.equal(normalizeWebsiteHost("www.Example.co.za/contact"), "example.co.za");
  assert.equal(
    findDuplicateReason(
      known,
      accountDuplicateIdentities({ name: "A renamed business", website: "example.co.za" }),
    ),
    "website",
  );
});

test("adding accepted identities detects a later duplicate in the same batch", () => {
  const known = new Set<string>();
  const first = leadDuplicateIdentities({ email: "batch@example.com", company: "First" });
  assert.equal(findDuplicateReason(known, first), null);
  addIdentityKeys(known, first);
  assert.equal(
    findDuplicateReason(
      known,
      leadDuplicateIdentities({ email: "BATCH@example.com", company: "Second" }),
    ),
    "email",
  );
});

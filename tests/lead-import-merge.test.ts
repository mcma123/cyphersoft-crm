import assert from "node:assert/strict";
import test from "node:test";
import {
  importedLeadDisplayName,
  importedLeadHasIdentity,
  leadPersonCompanyKey,
  leadScoreForRatingAndStatus,
  safeLeadImportPatch,
} from "../convex/leadImport.lib.ts";

test("matches lead people by normalized name and company", () => {
  assert.equal(
    leadPersonCompanyKey({
      firstName: " Thandi ",
      lastName: "Mokoena",
      company: "ACME (Pty) Ltd",
    }),
    "thandi mokoena|acme pty ltd",
  );
  assert.notEqual(
    leadPersonCompanyKey({ firstName: "Thandi", lastName: "Mokoena", company: "Acme" }),
    leadPersonCompanyKey({ firstName: "Lebo", lastName: "Dube", company: "Acme" }),
  );
});

test("safe merge fills missing operational fields without replacing existing values", () => {
  const patch = safeLeadImportPatch(
    {
      contactName: "",
      title: "Principal",
      email: "current@example.com",
      phone: "",
      source: "Other",
      annualRevenue: 0,
      description: "",
      leadConversionTime: undefined,
      overallSalesDuration: undefined,
      lossReason: "",
      terms: undefined,
      streetAddress: "",
      state: "",
    },
    {
      contactName: "Thandi Mokoena",
      title: "Head of Organization",
      email: "zoho@example.com",
      phone: "011 555 0100",
      leadSource: "Advertisement",
      annualRevenue: 125_000,
      description: "Requested a proposal.",
      leadConversionTime: 0,
      overallSalesDuration: 12,
      lossReason: "Competition",
      terms: "Third term",
      streetAddress: "12 Main Road",
      state: "Gauteng",
    },
  );

  assert.deepEqual(patch, {
    contactName: "Thandi Mokoena",
    phone: "011 555 0100",
    description: "Requested a proposal.",
    source: "Advertisement",
    leadSource: "Advertisement",
    value: 125_000,
    annualRevenue: 125_000,
    leadConversionTime: 0,
    overallSalesDuration: 12,
    lossReason: "Competition",
    terms: "Third term",
    streetAddress: "12 Main Road",
    state: "Gauteng",
  });
});

test("qualified status always reaches the qualification threshold", () => {
  assert.equal(leadScoreForRatingAndStatus("Unrated", "Qualified"), 75);
  assert.equal(leadScoreForRatingAndStatus("Hot", "Working"), 90);
  assert.equal(leadScoreForRatingAndStatus("Warm", "Working"), 75);
  assert.equal(leadScoreForRatingAndStatus("Cold", "Working"), 40);
});

test("company-less imported leads retain a useful person identity", () => {
  const input = {
    firstName: "",
    lastName: "",
    contactName: "Madimakatso Malebapo",
    company: "",
    email: "madimakatso7@gmail.com",
  };
  assert.equal(importedLeadHasIdentity(input), true);
  assert.equal(importedLeadDisplayName(input), "Madimakatso Malebapo");
  assert.equal(importedLeadHasIdentity({ company: "" }), false);
});

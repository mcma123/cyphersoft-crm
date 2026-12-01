import assert from "node:assert/strict";
import test from "node:test";
import { searchLeads } from "../convex/leadSearch.lib.ts";

const leads = [
  {
    firstName: "Lerato",
    lastName: "Mokoena",
    contactName: "Dr Lerato Mokoena",
    company: "North High",
    email: "lerato@northhigh.co.za",
    phone: "0115550100",
    mobile: "0825550100",
    leadOwner: "Taylor",
    leadSource: "Referral",
    leadStatus: "Working",
  },
  {
    firstName: "Peter",
    lastName: "Jacobs",
    contactName: "P. Jacobs",
    company: "Metro District",
    email: "peter@metro.gov.za",
    phone: "0125550100",
    mobile: "",
    leadOwner: "Morgan",
    leadSource: "Zoho",
    leadStatus: "Qualified",
  },
];

test("lead search matches full names and identifying fields case-insensitively", () => {
  assert.deepEqual(
    searchLeads(leads, "lerato moko").map((lead) => lead.company),
    ["North High"],
  );
  assert.deepEqual(
    searchLeads(leads, " METRO ").map((lead) => lead.company),
    ["Metro District"],
  );
  assert.deepEqual(
    searchLeads(leads, "082555").map((lead) => lead.company),
    ["North High"],
  );
  assert.deepEqual(searchLeads(leads, ""), leads);
});

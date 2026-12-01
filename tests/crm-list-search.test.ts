import assert from "node:assert/strict";
import test from "node:test";
import { filterAccountsExact, searchAccounts } from "../convex/accountFilters.lib.ts";
import { searchLeads } from "../convex/leadSearch.lib.ts";

const accounts = [
  {
    name: "North High",
    contactName: "A. Ndlovu",
    dealsCount: 2,
    openDeals: 1,
    touchpoints: 4,
    lastContactAt: "2026-09-20",
    totalValueZar: 125000,
    ownerName: "Taylor",
    industry: "Education",
    city: "Johannesburg",
    website: "northhigh.co.za",
    employeeBand: "50-200",
  },
  {
    name: "Metro District",
    contactName: "P. Jacobs",
    dealsCount: 1,
    openDeals: 1,
    touchpoints: 2,
    lastContactAt: "2026-09-19",
    totalValueZar: 250000,
    ownerName: "Morgan",
    industry: "Government",
    city: "Pretoria",
    website: "metro.gov.za",
    employeeBand: "1k-5k",
  },
];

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

test("account filters use trimmed, case-insensitive exact AND matching", () => {
  assert.deepEqual(
    filterAccountsExact(accounts, [
      { column: "industry", value: " education " },
      { column: "ownerName", value: "TAYLOR" },
    ]).map((account) => account.name),
    ["North High"],
  );
  assert.equal(
    filterAccountsExact(accounts, [{ column: "totalValueZar", value: "125000" }]).length,
    1,
  );
});

test("account search matches identifying fields and combines with exact filters", () => {
  assert.deepEqual(
    searchAccounts(accounts, "pretoria").map((account) => account.name),
    ["Metro District"],
  );
  assert.deepEqual(
    searchAccounts(
      filterAccountsExact(accounts, [{ column: "ownerName", value: "Taylor" }]),
      "north",
    ).map((account) => account.name),
    ["North High"],
  );
});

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

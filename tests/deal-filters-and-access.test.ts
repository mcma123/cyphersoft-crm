import assert from "node:assert/strict";
import test from "node:test";
import { canDeleteDeals, canEditDealDetails, canWriteDeals } from "../convex/dealAccess.lib.ts";
import { filterDealsExact, searchDeals } from "../convex/dealFilters.lib.ts";

const deals = [
  {
    name: "Organization renewal",
    account: "North High",
    contactName: "A. Ndlovu",
    stage: "Quote Sent",
    status: "On Track",
    value: 125000,
    probability: 50,
    closeDate: "2026-10-01",
    owner: "Taylor",
    leadSource: "Referral",
    lastContactedAt: "2026-09-20T09:00:00.000Z",
    lossReason: "",
    description: "Annual renewal",
  },
  {
    name: "District rollout",
    account: "Metro District",
    contactName: "P. Jacobs",
    stage: "Approved",
    status: "At Risk",
    value: 250000,
    probability: 80,
    closeDate: "2026-11-15",
    owner: "Morgan",
    leadSource: "Zoho",
    lastContactedAt: "2026-09-19T08:00:00.000Z",
    lossReason: "Budget",
    description: "Multi-organization rollout",
  },
];

test("deal filters use trimmed, case-insensitive exact AND matching", () => {
  const filtered = filterDealsExact(deals, [
    { column: "stage", value: " quote sent " },
    { column: "owner", value: "TAYLOR" },
  ]);

  assert.deepEqual(
    filtered.map((deal) => deal.name),
    ["Organization renewal"],
  );
  assert.equal(filterDealsExact(deals, [{ column: "value", value: "125000" }]).length, 1);
  assert.deepEqual(filterDealsExact(deals, []), deals);
});

test("deal deletion is available to every deal editor and not read-only viewers", () => {
  for (const profile of ["sales_only", "sales_plus_development", "sales_manager", "admin"]) {
    assert.equal(canDeleteDeals(profile), true, profile);
  }

  assert.equal(canDeleteDeals("product_stock_manager"), false);
  assert.equal(canDeleteDeals("unknown"), false);
});

test("deal-detail editing is available to every deal viewer without broadening other writes", () => {
  for (const profile of [
    "sales_only",
    "sales_plus_development",
    "sales_manager",
    "admin",
    "product_stock_manager",
  ]) {
    assert.equal(canEditDealDetails(profile), true, profile);
  }

  assert.equal(canEditDealDetails("unknown"), false);
  assert.equal(canWriteDeals("product_stock_manager"), false);
});

test("deal search is trimmed, case-insensitive, partial, and composes with filters", () => {
  assert.deepEqual(
    searchDeals(deals, " metro ").map((deal) => deal.name),
    ["District rollout"],
  );
  assert.deepEqual(
    searchDeals(filterDealsExact(deals, [{ column: "stage", value: "Quote Sent" }]), "north").map(
      (deal) => deal.name,
    ),
    ["Organization renewal"],
  );
  assert.deepEqual(searchDeals(deals, ""), deals);
});

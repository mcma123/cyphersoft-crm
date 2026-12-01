import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDemoConversions,
  buildProductSalesBreakdown,
  isDateInReportRange,
  resolveReportDateRange,
} from "../convex/reports.lib.ts";

test("report presets resolve inclusive natural-date ranges", () => {
  assert.deepEqual(resolveReportDateRange("year_to_date", "2026-09-14"), {
    preset: "year_to_date",
    startDate: "2026-01-01",
    endDate: "2026-09-14",
  });
  const range = resolveReportDateRange("custom", "2026-09-14", "2026-03-01", "2026-03-31");
  assert.equal(isDateInReportRange("2026-03-01T23:59:00.000Z", range), true);
  assert.equal(isDateInReportRange("2026-03-31", range), true);
  assert.equal(isDateInReportRange("2026-04-01", range), false);
  assert.equal(isDateInReportRange("not-a-date", range), false);
});

test("custom report ranges reject invalid or reversed dates", () => {
  assert.throws(
    () => resolveReportDateRange("custom", "2026-09-14", "2026-04-01", "2026-03-01"),
    /cannot be after/,
  );
  assert.throws(
    () => resolveReportDateRange("custom", "2026-09-14", "", "2026-03-01"),
    /valid report start and end date/,
  );
});

test("product sales uses paid invoices and groups snapshot lines by product", () => {
  const invoices = [
    { _id: "paid-1", status: "Paid" },
    { _id: "paid-2", status: "Paid" },
    { _id: "sent", status: "Sent" },
  ];
  const items = [
    {
      invoiceId: "paid-1",
      productId: "kit",
      productName: "Old kit name",
      quantity: 2,
      lineTotalZar: 200,
      createdAt: "2026-01-01",
    },
    {
      invoiceId: "paid-2",
      productId: "kit",
      productName: "New kit name",
      quantity: 1,
      lineTotalZar: 125,
      createdAt: "2026-02-01",
    },
    {
      invoiceId: "paid-2",
      productId: "training",
      productName: "Training",
      quantity: 3,
      lineTotalZar: 300,
      createdAt: "2026-02-01",
    },
    {
      invoiceId: "sent",
      productId: "kit",
      productName: "New kit name",
      quantity: 10,
      lineTotalZar: 1_000,
      createdAt: "2026-03-01",
    },
  ];

  assert.deepEqual(buildProductSalesBreakdown(invoices, items), [
    {
      productId: "kit",
      productName: "New kit name",
      revenue: 325,
      units: 3,
      invoiceCount: 2,
      share: 0.52,
    },
    {
      productId: "training",
      productName: "Training",
      revenue: 300,
      units: 3,
      invoiceCount: 1,
      share: 0.48,
    },
  ]);
});

test("demo conversions count completed demos linked through leads or deals", () => {
  const leads = [{ _id: "lead-1" }, { _id: "lead-2", primaryOpportunityId: "deal-2" }, { _id: "lead-3" }];
  const allLeads = [...leads, { _id: "old-lead", primaryOpportunityId: "deal-old" }];
  const deals = [
    { _id: "deal-1", status: "Closed Won", sourceLeadId: "lead-1" },
    { _id: "deal-2", status: "Closed Won" },
    { _id: "deal-3", status: "On Track", sourceLeadId: "lead-3" },
    { _id: "deal-old", status: "Closed Won" },
  ];
  const demos = [
    { _id: "d1", status: "Completed", completedDate: "2026-03-01", sourceLeadId: "lead-1" },
    { _id: "d2", status: "Completed", completedDate: "2026-03-02", sourceLeadId: "lead-1" },
    { _id: "d3", status: "Completed", completedDate: "2026-03-03", sourceDealId: "deal-3" },
    { _id: "d4", status: "Cancelled", completedDate: "2026-03-04", sourceLeadId: "lead-2" },
    { _id: "d5", status: "Completed", completedDate: "2026-03-05", sourceLeadId: "old-lead" },
    { _id: "d6", status: "Scheduled", sourceLeadId: "lead-2" },
  ];
  const result = buildDemoConversions({
    leads,
    allLeads,
    allCompletedDemos: demos,
    periodDemos: demos,
    deals,
  });
  // lead-1 (two demos, counted once) and lead-3 (via its deal); lead-2's demo was cancelled.
  assert.deepEqual(result.leadToDemo, { leadCount: 3, leadsWithDemo: 2, rate: 2 / 3 });
  // d1, d2 (lead-1 won deal), d5 (old lead's primary opportunity won); d3 is still open.
  assert.deepEqual(result.demoToWin, { demoCount: 4, wonDemos: 3, rate: 3 / 4 });
});

test("demo conversions are zero when there is nothing to measure", () => {
  const result = buildDemoConversions({
    leads: [],
    allLeads: [],
    allCompletedDemos: [],
    periodDemos: [],
    deals: [],
  });
  assert.equal(result.leadToDemo.rate, 0);
  assert.equal(result.demoToWin.rate, 0);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  addMonths,
  agedReceivables,
  attentionGroups,
  balancesAt,
  buildOwnerOverview,
  cashEvents,
  change,
  lastTwelveMonths,
  openInvoicesAt,
  periodFigures,
  previousWeeks,
  resolveOwnerPeriods,
  summaryFacts,
  targetPace,
  type OwnerData,
  type OwnerInvoice,
} from "../convex/ownerPortal.lib.ts";

function emptyData(): OwnerData {
  return {
    leads: [],
    deals: [],
    quotes: [],
    invoices: [],
    payments: [],
    invoiceItems: [],
    products: [],
    demos: [],
    tasks: [],
    emails: [],
    whatsappSent: [],
    socialPublished: [],
    snapshots: [],
  };
}

function invoice(partial: Partial<OwnerInvoice> & { id: string }): OwnerInvoice {
  return {
    invoiceNumber: `INV-${partial.id}`,
    organizationName: "Acme",
    status: "Sent",
    invoiceDate: "2026-11-01",
    totalZar: 1000,
    ownerName: "Mike",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...partial,
  };
}

test("periods compare with the same stretch one step earlier", () => {
  assert.deepEqual(resolveOwnerPeriods("this_month", "2026-12-15"), {
    preset: "this_month",
    current: { start: "2026-12-01", end: "2026-12-15" },
    previous: { start: "2026-11-01", end: "2026-11-15" },
  });
  assert.deepEqual(resolveOwnerPeriods("last_month", "2026-03-10").current, {
    start: "2026-02-01",
    end: "2026-02-28",
  });
  assert.deepEqual(resolveOwnerPeriods("this_quarter", "2026-12-15").previous, {
    start: "2026-07-01",
    end: "2026-09-15",
  });
  assert.deepEqual(resolveOwnerPeriods("year_to_date", "2026-12-15").previous, {
    start: "2025-01-01",
    end: "2025-12-15",
  });
  assert.equal(addMonths("2026-03-31", -1), "2026-02-28");
  assert.deepEqual(lastTwelveMonths("2026-12-15").slice(0, 2), ["2026-01", "2026-02"]);
  assert.deepEqual(previousWeeks("2026-12-14"), {
    lastWeek: { start: "2026-12-07", end: "2026-12-13" },
    weekBefore: { start: "2026-11-30", end: "2026-12-06" },
  });
});

test("cash counts payments, and the unrecorded part of a paid invoice on its paid date", () => {
  const invoices = [
    invoice({ id: "a", status: "Paid", paidAt: "2026-11-20T10:00:00.000Z" }),
    invoice({ id: "b", status: "Partially Paid" }),
    invoice({ id: "c", status: "Draft" }),
  ];
  const events = cashEvents(invoices, [
    { invoiceId: "a", amountZar: 400, paymentDate: "2026-11-10" },
    { invoiceId: "b", amountZar: 250, paymentDate: "2026-11-12" },
    { invoiceId: "c", amountZar: 999, paymentDate: "2026-11-12" },
  ]);
  assert.deepEqual(
    events.map((e) => [e.invoiceId, e.dayKey, e.amount]),
    [
      ["a", "2026-11-10", 400],
      ["b", "2026-11-12", 250],
      ["a", "2026-11-20", 600],
    ],
  );
  const open = openInvoicesAt(invoices, events, "2026-12-15");
  assert.deepEqual(
    open.map((row) => [row.id, row.balance, row.ageDays]),
    [["b", 750, 44]],
  );
  assert.deepEqual(
    openInvoicesAt(invoices, events, "2026-11-15").map((row) => [row.id, row.balance]),
    [
      ["a", 600],
      ["b", 750],
    ],
  );
});

test("aged receivables put each balance in its age bucket", () => {
  const buckets = agedReceivables([
    { id: "1", invoiceNumber: "1", organizationName: "A", invoiceDate: "", balance: 100, ageDays: 5 },
    { id: "2", invoiceNumber: "2", organizationName: "A", invoiceDate: "", balance: 200, ageDays: 45 },
    { id: "3", invoiceNumber: "3", organizationName: "B", invoiceDate: "", balance: 300, ageDays: 120 },
  ]);
  assert.deepEqual(
    buckets.map((b) => b.amount),
    [100, 200, 0, 300],
  );
});

test("period figures count leads, wins, losses and the win rate", () => {
  const data = emptyData();
  data.leads = [
    { createdAt: "2026-12-02", status: "New", score: 80, ownerName: "Mike", source: "Website" },
    { createdAt: "2026-12-03", status: "Disqualified", score: 90, ownerName: "Mike", source: "Website" },
    { createdAt: "2026-11-03", status: "New", score: 10, ownerName: "Barry", source: "Referral" },
  ];
  const deal = {
    name: "D",
    account: "A",
    value: 5000,
    createdAt: "2026-11-01",
    updatedAt: "2026-11-01",
    ownerName: "Mike",
  };
  data.deals = [
    { ...deal, id: "1", status: "Closed Won", closeDate: "2026-12-05" },
    { ...deal, id: "2", status: "Closed Won", closeDate: "2026-12-06", value: 3000 },
    { ...deal, id: "3", status: "Closed Lost", closeDate: "2026-12-07" },
    { ...deal, id: "4", status: "On Track", closeDate: "2027-01-07" },
  ];
  const figures = periodFigures(data, [], { start: "2026-12-01", end: "2026-12-15" });
  assert.equal(figures.newLeads, 2);
  assert.equal(figures.qualifiedLeads, 1);
  assert.equal(figures.dealsWon, 2);
  assert.equal(figures.dealsWonValue, 8000);
  assert.equal(figures.averageDealSize, 4000);
  assert.equal(figures.winRate, 2 / 3);
  // Pipeline at a past day includes deals that were still open then.
  assert.equal(balancesAt(data, [], "2026-12-05").openDealCount, 3);
  assert.equal(balancesAt(data, [], "2026-12-15").openPipelineValue, 5000);
  assert.equal(change(150, 100), 0.5);
  assert.equal(change(5, 0), null);
});

test("target pace compares with what is expected by today", () => {
  const behind = targetPace(31000, 10000, "2026-12", "2026-12-16");
  assert.equal(behind?.status, "behind");
  assert.equal(Math.round(behind?.gap ?? 0), 6000);
  assert.equal(targetPace(31000, 20000, "2026-12", "2026-12-16")?.status, "on_pace");
  assert.equal(targetPace(100, 120, "2026-12", "2026-12-02")?.status, "achieved");
  assert.equal(targetPace(undefined, 120, "2026-12", "2026-12-02"), null);
});

test("needs attention lists overdue invoices, quiet deals, waiting quotes, low stock and overdue tasks", () => {
  const data = emptyData();
  data.invoices = [invoice({ id: "late", invoiceDate: "2026-10-01" }), invoice({ id: "new", invoiceDate: "2026-12-10" })];
  data.deals = [
    {
      id: "quiet",
      name: "Quiet deal",
      account: "Acme",
      status: "On Track",
      value: 9000,
      closeDate: "2027-01-01",
      createdAt: "2026-10-01",
      updatedAt: "2026-11-01",
      lastActivityAt: "2026-11-20",
      ownerName: "Mike",
    },
  ];
  data.quotes = [
    { id: "q", organizationName: "Acme", status: "Sent", quoteDate: "2026-12-01", totalZar: 500 },
    { id: "fresh", organizationName: "Acme", status: "Sent", quoteDate: "2026-12-14", totalZar: 500 },
  ];
  data.products = [
    { id: "p", name: "Widget", sku: "W", status: "Active", stockMode: "Tracked", stockQuantity: 2, lowStockThreshold: 5, priceZar: 10 },
    { id: "ok", name: "Gadget", sku: "G", status: "Active", stockMode: "Tracked", stockQuantity: 50, lowStockThreshold: 5, priceZar: 10 },
  ];
  data.tasks = [{ id: "t", title: "Call back", status: "To Do", dueDate: "2026-12-01", ownerName: "Mike" }];
  const events = cashEvents(data.invoices, data.payments);
  const groups = attentionGroups(data, openInvoicesAt(data.invoices, events, "2026-12-15"), "2026-12-15");
  assert.deepEqual(
    groups.map((g) => [g.kind, g.total]),
    [
      ["overdue_invoice", 1],
      ["stale_deal", 1],
      ["quote_waiting", 1],
      ["low_stock", 1],
      ["overdue_task", 1],
    ],
  );
  assert.equal(groups[0].items[0].id, "late");
});

test("the overview fills every section and the AI facts hold no contact details", () => {
  const data = emptyData();
  data.invoices = [invoice({ id: "a", invoiceDate: "2026-12-02", organizationName: "Secret Co" })];
  data.leads = [
    { createdAt: "2026-12-02", status: "New", score: 80, ownerName: "Mike", source: "Website" },
  ];
  const overview = buildOwnerOverview({
    data,
    preset: "this_month",
    todayKey: "2026-12-15",
    targets: { revenueZar: 2000 },
  });
  assert.equal(overview.kpis.revenue.value, 1000);
  assert.equal(overview.kpis.outstanding.value, 1000);
  assert.equal(overview.trend.length, 12);
  assert.equal(overview.trend.at(-1)?.revenue, 1000);
  assert.equal(overview.targets.revenue?.target, 2000);
  assert.equal(overview.receivables.topDebtors[0].name, "Secret Co");
  const facts = summaryFacts(overview);
  assert.match(facts, /Revenue invoiced/);
  assert.doesNotMatch(facts, /Secret Co/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

const bundle = await build({
  stdin: {
    contents: `export { getOverview } from './convex/reports';
export * from './src/features/quotes/application/quote-salesperson-filter';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: "node", format: "esm", packages: "external", logLevel: "silent",
});
const artifact = new URL(`./.salesperson-filter-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let h;
try { h = await import(artifact.href); } finally { await unlink(artifact); }

test("the Quotes salesperson filter keeps one owner's documents and lists every owner once", () => {
  const rows = [{ owner: "Thandi" }, { owner: "Sipho" }, { owner: "thandi " }, { owner: "" }];
  assert.equal(h.filterBySalesperson(rows, h.ALL_SALESPEOPLE).length, 4);
  assert.deepEqual(h.filterBySalesperson(rows, "Thandi"), [{ owner: "Thandi" }, { owner: "thandi " }]);
  assert.deepEqual(h.salespersonOptions([rows, [{ owner: "Anna" }]]), ["Anna", "Sipho", "Thandi"]);
  const summary = h.salespersonSummary(
    [{ total: 100, status: "Sent", opportunityLinked: true }, { total: 50, status: "Draft" }],
    [{ total: 70 }],
    [{}],
  );
  assert.deepEqual(summary, {
    totalQuotes: 2, totalValue: 150, linkedValue: 100, unlinkedQuotes: 1, liveValue: 100,
    totalInvoices: 1, invoiceValue: 70, totalDeliveryNotes: 1,
  });
});

function fixture(userId) {
  const tables = {
    users: [
      { _id: "admin", fullName: "Admin", username: "admin", profileKey: "admin", status: "active" },
      { _id: "thandi", fullName: "Thandi M", username: "thandi", profileKey: "sales_only", status: "active" },
      { _id: "sipho", fullName: "Sipho D", username: "sipho", profileKey: "sales_only", status: "active" },
      { _id: "stock", fullName: "Stock", username: "stock", profileKey: "product_stock_manager", status: "active" },
    ],
    crm_leads: [
      { _id: "l1", ownerUserId: "thandi", ownerName: "Thandi M", status: "New", createdAt: "2026-10-01" },
      { _id: "l2", ownerUserId: "sipho", ownerName: "Sipho D", status: "New", createdAt: "2026-10-01" },
    ],
    crm_deals: [
      { _id: "d1", createdByUserId: "thandi", ownerName: "Thandi M", status: "Closed Won", stage: "Closed Won", value: 100, closeDate: "2026-10-02" },
      { _id: "d2", createdByUserId: "sipho", ownerName: "Sipho D", status: "On Track", stage: "Quote Sent", value: 50, closeDate: "2026-10-02" },
    ],
    crm_invoices: [
      { _id: "i1", createdByUserId: "thandi", ownerName: "Thandi M", status: "Paid", invoiceDate: "2026-10-03", totalZar: 115 },
      { _id: "i2", createdByUserId: "sipho", ownerName: "Sipho D", status: "Approved", invoiceDate: "2026-10-03", totalZar: 57 },
    ],
    crm_invoice_items: [],
    workspace_settings: [{ _id: "settings", timeZone: "Africa/Johannesburg" }],
  };
  const db = {
    normalizeId(_t, id) { return id; },
    async get(id) { return structuredClone(Object.values(tables).flat().find((row) => row._id === id) ?? null); },
    query(table) {
      return {
        withIndex() { return this; }, order() { return this; },
        async collect() { return structuredClone(tables[table] ?? []); },
        async first() { return structuredClone((tables[table] ?? [])[0] ?? null); },
        async take(n) { return structuredClone((tables[table] ?? []).slice(0, n)); },
        async unique() { return structuredClone((tables[table] ?? [])[0] ?? null); },
      };
    },
  };
  return { db, auth: { async getUserIdentity() { return { subject: userId }; } } };
}

const range = { dateRange: { preset: "custom", startDate: "2026-10-01", endDate: "2026-10-31" } };

test("an Admin can narrow the Reports dashboard to one salesperson", async () => {
  const all = await h.getOverview._handler(fixture("admin"), range);
  assert.equal(all.summary.leadCount, 2);
  assert.deepEqual(all.salespeople.map((person) => person.name), ["Admin", "Sipho D", "Thandi M"]);
  const thandi = await h.getOverview._handler(fixture("admin"), { ...range, salespersonUserId: "thandi" });
  assert.equal(thandi.summary.leadCount, 1);
  assert.equal(thandi.summary.invoiceRevenue, 115);
  assert.equal(thandi.salespersonUserId, "thandi");
});

test("a salesperson can't use the filter to see someone else's work", async () => {
  const result = await h.getOverview._handler(fixture("sipho"), { ...range, salespersonUserId: "thandi" });
  assert.equal(result.summary.leadCount, 1);
  assert.equal(result.summary.invoiceRevenue, 57);
  assert.deepEqual(result.salespeople, []);
  assert.equal(result.salespersonUserId, null);
});

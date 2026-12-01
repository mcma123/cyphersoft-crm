import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

const bundle = await build({ stdin: { contents: `
  export * from './convex/quoteOpportunity.lib';
  export { syncQuoteOpportunity } from './convex/quoteOpportunitySync';
  export { ensurePrimaryLeadOpportunity } from './convex/leadOpportunity.lib';
`, resolveDir: process.cwd() }, bundle: true, write: false, platform: "node", format: "esm", packages: "external", logLevel: "silent" });
const artifact = new URL(`./.quote-opportunity-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let helpers;
try { helpers = await import(artifact.href); } finally { await unlink(artifact); }
const { quotedProducts, latestOpportunityQuote, syncQuoteOpportunity, ensurePrimaryLeadOpportunity } = helpers;

function fixture() {
  const deal = { _id: "deal", value: 0, productId: "", quantity: 1, probability: 80, stage: "Approved", status: "At Risk", sourceLeadId: "lead" };
  const lead = { _id: "lead", value: 0, primaryOpportunityId: "deal" };
  const quote = { _id: "quote", sourceDealId: "deal", createdAt: "2026-10-01", lastSentAt: "2026-10-02", totalZar: 900, taxRatePercent: 15, shippingZar: 50, adjustments: [{ id: "d", label: "Discount", kind: "discount", amountZar: 100 }] };
  const tables = { crm_deals: [deal], crm_leads: [lead], crm_quotes: [quote], crm_quote_items: [
    { _id: "i1", quoteId: "quote", productId: "p1", productName: "Book", quantity: 2, lineTotalZar: 400 },
    { _id: "i2", quoteId: "quote", productId: "p2", productName: "Software", quantity: 1, lineTotalZar: 600 },
    { _id: "i3", quoteId: "quote", productId: "p1", productName: "Book", quantity: 1, lineTotalZar: 200 },
  ] };
  const db = {
    async get(id) { return Object.values(tables).flat().find(row => row._id === id) ?? null; },
    async patch(id, data) { Object.assign(await db.get(id), data); },
    query(table) { let filter = () => true; return {
      withIndex(_name, fn) { fn({ eq(key, value) { filter = row => row[key] === value; return this; } }); return this; },
      async collect() { return tables[table].filter(filter); },
    }; },
  };
  return { ctx: { db }, tables, deal, lead, quote };
}

test("all distinct products aggregate repeated lines and retain names without catalog records", () => {
  const { tables } = fixture();
  assert.deepEqual(quotedProducts(tables.crm_quote_items), [
    { productId: "p1", name: "Book", quantity: 3, lineTotalZar: 600 },
    { productId: "p2", name: "Software", quantity: 1, lineTotalZar: 600 },
  ]);
});
test("latest successful delivery wins over recently edited older quotes or unsent drafts", () => {
  const quotes = [
    { _id: "old", createdAt: "2026-01-01", lastSentAt: "2026-02-01", updatedAt: "2026-12-01" },
    { _id: "new", createdAt: "2026-01-01", lastSentAt: "2026-03-01" },
    { _id: "draft", createdAt: "2026-12-02", status: "Sent" },
  ];
  assert.equal(latestOpportunityQuote(quotes)._id, "new");
  assert.equal(latestOpportunityQuote([quotes[2]]), null);
  assert.equal(latestOpportunityQuote([{ _id: "legacy", createdAt: "2026-01-01", importSource: "legacy_pdf" }])._id, "legacy");
});
test("sync persists final VAT and shipping total, every product and primary Lead value without changing classification", async () => {
  const { ctx, deal, lead } = fixture();
  await syncQuoteOpportunity(ctx, "deal", "actor");
  assert.equal(deal.value, 1085);
  assert.equal(lead.value, 1085);
  assert.equal(lead.annualRevenue, 1085);
  assert.equal(deal.quoteProducts.length, 2);
  assert.equal(deal.sourceQuoteId, "quote");
  assert.equal(deal.productId, "p1");
  assert.equal(deal.quantity, 3);
  assert.deepEqual([deal.probability, deal.stage, deal.status], [80, "Approved", "At Risk"]);
});
test("current edits to a sent quote refresh immediately while unsent alternatives cannot replace it", async () => {
  const { ctx, tables, quote, deal } = fixture();
  await syncQuoteOpportunity(ctx, "deal");
  quote.totalZar = 1800;
  quote.reviewStatus = "pending_review";
  tables.crm_quotes.push({ _id: "draft", sourceDealId: "deal", createdAt: "2026-12-01", totalZar: 99999 });
  tables.crm_quote_items[0].productName = "Revised book";
  tables.crm_quote_items[2].productName = "Revised book";
  await syncQuoteOpportunity(ctx, "deal");
  assert.equal(deal.value, 2120);
  assert.equal(deal.quoteProducts[0].name, "Revised book");
  assert.equal(deal.sourceQuoteId, "quote");
});
test("removal falls back to another sent quote and clears quote authority when none remain", async () => {
  const { ctx, tables, deal } = fixture();
  tables.crm_quotes.push({ _id: "previous", sourceDealId: "deal", createdAt: "2026-01-01", lastSentAt: "2026-01-02", totalZar: 100, shippingZar: 0 });
  await syncQuoteOpportunity(ctx, "deal");
  tables.crm_quotes.splice(0, 1);
  await syncQuoteOpportunity(ctx, "deal");
  assert.equal(deal.sourceQuoteId, "previous");
  assert.equal(deal.value, 115);
  tables.crm_quotes.length = 0;
  await syncQuoteOpportunity(ctx, "deal");
  assert.equal(deal.sourceQuoteId, undefined);
  assert.equal(deal.quoteProducts, undefined);
  assert.equal(deal.value, 115);
});
test("secondary opportunities cannot change the primary Lead amount", async () => {
  const { ctx, lead, deal } = fixture();
  lead.primaryOpportunityId = "other";
  const other = { ...deal, _id: "other" };
  const originalGet = ctx.db.get;
  ctx.db.get = async id => id === "other" ? other : originalGet(id);
  await syncQuoteOpportunity(ctx, deal._id);
  assert.equal(lead.value, 0);
});
test("Lead lifecycle ensures preserve quote-backed amounts", async () => {
  const { ctx, deal, lead } = fixture();
  await syncQuoteOpportunity(ctx, deal._id);
  lead.value = 999;
  await ensurePrimaryLeadOpportunity(ctx, lead, { _id: "actor", fullName: "Actor" });
  assert.equal(deal.value, 1085);
});

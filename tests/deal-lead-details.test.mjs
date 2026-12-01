import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { readFile, writeFile, unlink } from "node:fs/promises";

const bundle = await build({ stdin: { contents: `
  export { saveDealLead } from './convex/dealLeadDetails';
  export { sharedDealProjection, syncLeadDealDetails, leadDetailsForDeal } from './convex/dealLeadProjection.lib';
  export { dealLeadFields } from './src/features/deals/domain/deal-lead-fields';
  export { toDealsQuoteSearch } from './src/features/deals/application/deal-workspace-navigation';
`, resolveDir: process.cwd() }, bundle: true, write: false, platform: "node", format: "esm", packages: "external", logLevel: "silent" });
const artifact = new URL(`./.deal-lead-test-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let helpers;
try { helpers = await import(artifact.href); } finally { await unlink(artifact); }
const { saveDealLead, sharedDealProjection, syncLeadDealDetails, leadDetailsForDeal, dealLeadFields, toDealsQuoteSearch } = helpers;

const actor = { _id: "user-1", fullName: "Creator", username: "creator", status: "active", profileKey: "sales_only" };
function fixture() {
  const tables = { users: [{ ...actor }, { ...actor, _id: "user-2", fullName: "Other owner", username: "other" }], crm_leads: [], crm_deals: [], crm_organizations: [], audit_events: [], crm_dropdown_options: [], crm_products: [] };
  const writes = [];
  const db = {
    query(table) { let filter = () => true; return {
      withIndex(_index, fn) { fn({ eq(key, value) { filter = row => row[key] === value; return this; } }); return this; },
      async collect() { return tables[table].filter(filter); },
    }; },
    async get(id) { return Object.values(tables).flat().find(row => row._id === id) ?? null; },
    async insert(table, data) { const id = `${table}-${tables[table].length + 1}`; tables[table].push({ ...data, _id: id }); writes.push([table, id]); return id; },
    async patch(id, data) { Object.assign(await db.get(id), data); },
  };
  return { ctx: { db }, tables, writes };
}
function input(overrides = {}) {
  return { account: "Test Organization", contactName: "Jane Smith", contactEmail: "jane@example.com", ownerUserId: "user-2", value: 1450.75,
    description: "Organization prospect", leadSource: "Website",
    leadDetails: { firstName: "Jane", lastName: "Smith", leadStatus: "Working", rating: "Warm", streetAddress: "12 Organization Road", state: "Gauteng", terms: "Third term", numberOfTimesContacted: "2" }, ...overrides };
}

test("deal capture saves canonical lead information and selected durable owner without another opportunity", async () => {
  const { ctx, tables } = fixture();
  const lead = await saveDealLead(ctx, actor, input());
  assert.equal(tables.crm_leads.length, 1);
  assert.equal(tables.crm_deals.length, 0);
  assert.equal(lead.ownerUserId, "user-2");
  assert.equal(lead.ownerName, "Other owner");
  assert.equal(lead.leadOwner, "Other owner");
  assert.equal(lead.value, 1450.75);
  assert.equal(lead.annualRevenue, 1450.75);
  assert.equal(lead.streetAddress, "12 Organization Road");
  assert.equal(leadDetailsForDeal(lead).numberOfTimesContacted, "2");
});

test("legacy deal attaches one lead and repeats update without replacing history or inserting deals", async () => {
  const { ctx, tables } = fixture();
  const deal = { _id: "deal-1", account: "Test Organization", value: 1450.75, stage: "Approved", probability: 80 };
  tables.crm_deals.push(deal);
  const first = await saveDealLead(ctx, actor, input(), deal);
  assert.equal(deal.sourceLeadId, first._id);
  assert.equal(first.primaryOpportunityId, deal._id);
  first.notes.push({ text: "Keep history" });
  first.dataSource = "Import";
  await saveDealLead(ctx, actor, input({ leadDetails: { streetAddress: "Updated address" } }), deal);
  assert.equal(tables.crm_leads.length, 1);
  assert.equal(tables.crm_deals.length, 1);
  assert.equal(first.streetAddress, "Updated address");
  assert.equal(first.notes[0].text, "Keep history");
  assert.equal(first.dataSource, "Import");
  assert.equal(deal.stage, "Approved");
  assert.equal(deal.value, 1450.75);
});

test("lead changes synchronize shared fields across linked deals without changing classification or value", async () => {
  const { ctx, tables } = fixture();
  const lead = await saveDealLead(ctx, actor, input());
  const deal = { _id: "deal-1", sourceLeadId: lead._id, stage: "Approved", probability: 80, value: 9000 };
  tables.crm_deals.push(deal);
  lead.email = "updated@example.com";
  lead.company = "Updated Organization";
  await syncLeadDealDetails(ctx, lead);
  assert.equal(deal.contactEmail, "updated@example.com");
  assert.equal(deal.account, "Updated Organization");
  assert.equal(deal.value, 9000);
  assert.equal(deal.probability, 80);
  assert.equal("followUpDate" in sharedDealProjection(lead), false);
});

test("new deals require the same identity details as new leads and validate emails server-side", async () => {
  for (const override of [{ leadDetails: {} }, { contactEmail: "" }, { contactEmail: "invalid" }]) {
    const { ctx, tables } = fixture();
    await assert.rejects(saveDealLead(ctx, actor, input(override)));
    assert.equal(tables.crm_leads.length, 0);
  }
});

test("editing a secondary opportunity preserves the primary lead amount and link", async () => {
  const { ctx, tables } = fixture();
  const lead = await saveDealLead(ctx, actor, input());
  const primary = { _id: "primary", sourceLeadId: lead._id, value: lead.value, probability: 80, updatedAt: "2026-10-06" };
  const secondary = { _id: "secondary", sourceLeadId: lead._id, value: 9000, probability: 20, updatedAt: "2026-10-06" };
  tables.crm_deals.push(primary, secondary);
  lead.primaryOpportunityId = primary._id;
  await saveDealLead(ctx, actor, input({ value: 9000, leadDetails: { state: "Western Cape" } }), secondary);
  assert.equal(lead.value, 1450.75);
  assert.equal(lead.primaryOpportunityId, primary._id);
  assert.equal(primary.value, 1450.75);
  assert.equal(secondary.value, 9000);
  assert.equal(lead.state, "Western Cape");
});

test("shared writes reject read-only actors, invalid owners, missing links, and negative counts", async () => {
  for (const [user, change, deal] of [
    [{ ...actor, profileKey: "product_stock_manager" }, {}, undefined],
    [actor, { ownerUserId: "missing" }, undefined],
    [actor, {}, { sourceLeadId: "missing" }],
    [actor, { leadDetails: { firstName: "Jane", lastName: "Smith", numberOfTimesContacted: "-1" } }, undefined],
  ]) {
    const { ctx, tables } = fixture();
    await assert.rejects(saveDealLead(ctx, user, input(change), deal));
    assert.equal(tables.crm_leads.length, 0);
  }
});

test("every new lead field has one deal equivalent, and removed capture fields stay absent", async () => {
  const route = await readFile("src/routes/leads.tsx", "utf8");
  const leadFields = [...route.slice(route.indexOf("const leadFormFields"), route.indexOf("type LeadRow")).matchAll(/name: "([^"]+)"/g)].map(match => match[1]);
  // Deal-native fields; `tag` is deliberately independent of the linked Lead's tag.
  const equivalents = ["leadOwner", "contactName", "company", "email", "leadSource", "tag", ...dealLeadFields.map(field => field.name)];
  assert.equal(new Set(equivalents).size, equivalents.length);
  for (const name of leadFields) assert.ok(equivalents.includes(name), name);
  for (const removed of ["industry", "dataSource", "lossReason"]) assert.ok(!dealLeadFields.some(field => field.name === removed));
});

test("create quote navigation stays in Deals and preserves the opportunity link", () => {
  const search = toDealsQuoteSearch({ section: "quotes", opportunity: "deal-1", organization: "Test Organization" });
  assert.equal(search.section, "quotes");
  assert.equal(search.opportunity, "deal-1");
  assert.equal(search.organization, "Test Organization");
  assert.equal(search.quote, undefined);
});

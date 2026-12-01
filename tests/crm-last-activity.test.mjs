import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

const bundle = await build({ stdin: { contents: `
  export * from './convex/crmActivity.lib';
  export { backfillActivityBatch, backfill } from './convex/crmActivityBackfill';
  export { recordLeadEmailSent, addLeadNote, updateLeadStatus } from './convex/leads';
  export { updateOpportunity, updateLossReasons, addNote, listOpportunitiesPage } from './convex/forecast';
  export { ensurePrimaryLeadOpportunity, upgradeLinkedDealOpportunity } from './convex/leadOpportunity.lib';
  export { markImmediateEmailSent, markImmediateEmailFailed } from './convex/forecastEmails';
  export { syncQuoteOpportunity } from './convex/quoteOpportunitySync';
  export { markDocumentEmailSent } from './convex/quotes';
  export { formatLastActivity } from './src/features/forecast/domain/last-activity';
`, resolveDir: process.cwd() }, bundle: true, write: false, platform: "node", format: "esm", packages: "external", logLevel: "silent" });
const artifact = new URL(`./.crm-last-activity-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let h;
try { h = await import(artifact.href); } finally { await unlink(artifact); }
const earlier = "2026-10-01T08:00:00.000Z", later = "2026-10-07T06:23:38.240Z";

function fixture() {
  const lead = { _id: "lead", name: "Prospect", company: "Organization", email: "person@example.com", notes: [], status: "New", value: 0, primaryOpportunityId: "deal", updatedAt: "2026-12-01T00:00:00.000Z" };
  const deal = { _id: "deal", name: "Organization", account: "Organization", contactName: "Prospect", contactEmail: lead.email, ownerName: "Actor", followUpDate: "", nextAction: "", sourceLeadId: "lead", probability: 50, stage: "Quote Sent", status: "On Track", value: 0, productId: "", quantity: 1, updatedAt: lead.updatedAt };
  const tables = { users: [{ _id: "actor", fullName: "Actor", profileKey: "admin", status: "active" }], crm_leads: [lead], crm_deals: [deal, { ...deal, _id: "secondary", probability: 20 }],
    audit_events: [], workspace_settings: [{ _id: "settings", timeZone: "Africa/Johannesburg" }], crm_quotes: [], crm_invoices: [], crm_quote_items: [], crm_forecast_notes: [], crm_lead_activity_entries: [], crm_deal_activity_entries: [], crm_forecast_email_activities: [], crm_demos: [], crm_dropdown_options: [] };
  const writes = [];
  const db = {
    normalizeId(_table, id) { return id; },
    async get(id) { const row = Object.values(tables).flat().find(r => r._id === id); return row ? structuredClone(row) : null; },
    async patch(id, data) { const row = Object.values(tables).flat().find(r => r._id === id); assert.ok(row, id); Object.assign(row, data); writes.push({ id, data }); },
    async insert(table, data) { const id = `${table}-${tables[table].length}`; tables[table].push({ _id: id, ...data }); return id; },
    query(table) { const conditions = []; const rows = () => structuredClone(tables[table].filter(r => conditions.every(([k, v]) => r[k] === v))); return {
      withIndex(_name, fn) { const index = { eq(key, value) { conditions.push([key, value]); return index; } }; fn(index); return this; },
      order() { return this; }, async collect() { return rows(); }, async take(n) { return rows().slice(0, n); }, async first() { return rows()[0] ?? null; }, async unique() { return rows()[0] ?? null; },
      async paginate({ cursor, numItems }) { const start = Number(cursor ?? 0), all = rows(); return { page: all.slice(start, start + numItems), continueCursor: String(start + numItems), isDone: start + numItems >= all.length }; },
    }; },
  };
  return { ctx: { db, auth: { async getUserIdentity() { return { subject: "actor" }; } } }, tables, writes, lead, deal };
}
test("timestamps compare instants, reject date-only/invalid values, and format workspace time with seconds", () => {
  assert.equal(h.latestActivityTimestamp("bad", "2026-12-01", earlier, "2026-10-07T08:23:38.240+02:00"), later);
  assert.equal(h.latestActivityTimestamp("2026-10-07"), null);
  assert.match(h.formatLastActivity(later, "Africa/Johannesburg"), /07 Oct 2026.*08:23:38/);
  assert.match(h.formatLastActivity(later, "UTC"), /06:23:38/);
  assert.equal(h.formatLastActivity(null), "Not recorded");
});
test("lead edits reach every linked opportunity without changing real contact or business classification", async () => {
  const { ctx, tables, deal } = fixture();
  await h.recordLeadActivity(ctx, "lead", later);
  assert.ok(tables.crm_deals.every(d => d.lastActivityAt === later));
  assert.ok(tables.crm_deals.every(d => !d.lastContactedAt));
  assert.deepEqual([deal.stage, deal.value, deal.probability], ["Quote Sent", 0, 50]);
});
test("deal-only activity stays on its own opportunity and stale events never replace newer activity", async () => {
  const { ctx, tables, lead, deal } = fixture();
  await h.recordDealActivity(ctx, "deal", later);
  await h.recordDealActivity(ctx, "deal", earlier, true);
  assert.equal(deal.lastActivityAt, later);
  assert.equal(deal.lastContactedAt, earlier);
  assert.equal(lead.lastActivityAt, undefined);
  assert.equal(tables.crm_deals[1].lastActivityAt, undefined);
});
test("repeat accepted Lead email updates an already 50% opportunity and replay preserves the original instant", async () => {
  const { ctx, deal, lead } = fixture();
  deal.lastContactedAt = earlier;
  const args = { actorUserId: "actor", leadId: "lead", recipientEmail: lead.email, subject: "Hello", providerEmailId: "send-1", senderEmail: "actor@cyphersoft.co.za" };
  await h.recordLeadEmailSent._handler(ctx, args);
  assert.ok(deal.lastContactedAt > earlier);
  assert.equal(deal.lastActivityAt, lead.lastActivityAt);
  assert.equal(deal.probability, 50);
  const first = deal.lastActivityAt;
  await h.recordLeadEmailSent._handler(ctx, args);
  assert.equal(deal.lastActivityAt, first);
  assert.equal(lead.numberOfTimesContacted, 1);
});
test("information changes and notes record activity; unauthorized edits leave timestamps untouched", async () => {
  const { ctx, tables, lead, deal } = fixture();
  await h.updateLeadStatus._handler(ctx, { leadId: "lead", status: "Working" });
  assert.ok(lead.lastActivityAt);
  await h.addLeadNote._handler(ctx, { leadId: "lead", note: "Spoke to organization" });
  assert.equal(lead.notes.length, 1);
  await h.updateOpportunity._handler(ctx, { dealId: "deal", probability: 50 });
  assert.equal(deal.probability, 50);
  await h.addNote._handler(ctx, { dealId: "deal", body: "Deal note" });
  assert.equal(tables.crm_forecast_notes.length, 1);
  const before = deal.lastActivityAt;
  tables.users[0].profileKey = "product_stock_manager";
  await assert.rejects(() => h.updateOpportunity._handler(ctx, { dealId: "deal", probability: 80 }), /permission/);
  assert.equal(deal.lastActivityAt, before);
});
test("only real contact fills the Lead's Last Contact Date, in the workspace day, never moving it back", async () => {
  const { ctx, lead } = fixture();
  // Edits and deal-only updates are activity, not contact.
  await h.recordLeadActivity(ctx, "lead", earlier);
  await h.recordDealActivity(ctx, "deal", later);
  assert.equal(lead.lastContactDate, undefined);
  assert.equal(lead.lastActivityAt, earlier);

  lead.lastContactDate = "19 Oct, 14:30";
  await h.recordLeadActivity(ctx, "lead", earlier, true);
  assert.equal(lead.lastContactDate, "2026-10-01");
  await h.recordDealActivity(ctx, "deal", later, true);
  assert.equal(lead.lastContactDate, "2026-10-07");
  await h.recordLeadActivity(ctx, "lead", earlier, true);
  assert.equal(lead.lastContactDate, "2026-10-07");
  // Just before midnight UTC is already the next day in Johannesburg.
  await h.recordLeadActivity(ctx, "lead", "2026-10-07T22:30:00.000Z", true);
  assert.equal(lead.lastContactDate, "2026-10-08");
});

test("a plain note leaves Last Contact Date alone; a WhatsApp note is contact and moves 0% to 10%", async () => {
  const { ctx, tables, lead, deal } = fixture();
  tables.crm_deals.splice(1, 1);
  Object.assign(deal, { probability: 0, stage: "Uncontacted" });
  await h.addLeadNote._handler(ctx, { leadId: "lead", note: "Left a message with reception" });
  assert.equal(lead.lastContactDate, undefined);
  assert.equal(deal.probability, 0);
  await h.addLeadNote._handler(ctx, { leadId: "lead", note: "WhatsApped the operations manager the brochure" });
  assert.match(lead.lastContactDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(deal.probability, 10);
  assert.equal(lead.numberOfTimesContacted, 1);
});

test("a WhatsApp deal note is contact: Last Contact Date on the lead and 0% to 10%", async () => {
  const { ctx, tables, lead, deal } = fixture();
  tables.crm_deals.splice(1, 1);
  Object.assign(deal, { probability: 0, stage: "Uncontacted" });
  await h.addNote._handler(ctx, { dealId: "deal", body: "Sent a whats app to the bursar" });
  assert.equal(deal.probability, 10);
  assert.ok(deal.lastContactedAt);
  assert.match(lead.lastContactDate, /^\d{4}-\d{2}-\d{2}$/);
});
test("failed campaign sends do not create activity and accepted delivery is replay-safe", async () => {
  const { ctx, tables, deal } = fixture();
  tables.crm_forecast_email_activities.push({ _id: "attempt", providerEmailId: "send-1", dealId: "deal", status: "queued", sentByUserId: "actor" });
  await h.markImmediateEmailFailed._handler(ctx, { providerEmailId: "send-1", errorMessage: "Provider failed" });
  assert.equal(deal.lastActivityAt, undefined);
  await h.markImmediateEmailSent._handler(ctx, { providerEmailId: "send-1" });
  assert.equal(deal.lastActivityAt, undefined);
  tables.crm_forecast_email_activities[0].status = "queued";
  await h.markImmediateEmailSent._handler(ctx, { providerEmailId: "send-1" });
  const accepted = deal.lastActivityAt;
  assert.ok(accepted);
  await h.markImmediateEmailSent._handler(ctx, { providerEmailId: "send-1" });
  assert.equal(deal.lastActivityAt, accepted);
  assert.equal(tables.crm_forecast_email_activities[0].acceptedAt, accepted);
});
test("historical backfill uses linked sends and user history, ignores maintenance/date-only data, and is idempotent", async () => {
  const { ctx, tables, lead, deal } = fixture();
  tables.audit_events.push({ aggregateType: "lead", aggregateId: "lead", eventType: "lead.updated", occurredAt: earlier },
    { aggregateType: "lead", aggregateId: "lead", eventType: "lead.updated", occurredAt: "2026-12-01T00:00:00Z", metadata: { source: "migration" } },
    { aggregateType: "invoice", aggregateId: "invoice", eventType: "invoice.email_sent", occurredAt: later });
  tables.crm_quotes.push({ _id: "quote", sourceDealId: "deal" });
  tables.crm_invoices.push({ _id: "invoice", sourceQuoteId: "quote" });
  lead.notes.push({ date: "2026-12-31", text: "Date only" });
  const leads = await h.backfillActivityBatch(ctx, { phase: "leads", cursor: null });
  assert.equal(leads.updated, 1);
  assert.equal(lead.lastActivityAt, earlier);
  const deals = await h.backfillActivityBatch(ctx, { phase: "deals", cursor: null });
  assert.equal(deals.updated, 1);
  assert.equal(deal.lastActivityAt, later);
  assert.equal(deal.updatedAt, "2026-12-01T00:00:00.000Z");
  assert.equal((await h.backfillActivityBatch(ctx, { phase: "deals", cursor: null })).updated, 0);
  assert.equal((await h.backfillActivityBatch(ctx, { phase: "leads", cursor: null })).updated, 0);
});
test("newer records survive backfill, unknown history stays empty, and admin authorization is required", async () => {
  const { ctx, tables, deal, lead } = fixture();
  deal.lastActivityAt = later;
  await h.backfillActivityBatch(ctx, { phase: "leads", cursor: null });
  await h.backfillActivityBatch(ctx, { phase: "deals", cursor: null });
  assert.equal(lead.lastActivityAt, undefined);
  assert.equal(deal.lastActivityAt, later);
  tables.users[0].profileKey = "sales_only";
  await assert.rejects(() => h.backfill._handler(ctx, { actorUserId: "actor", phase: "deals", cursor: null }), /Administrator/);
});
test("quote value synchronization changes financial data without refreshing user activity", async () => {
  const { ctx, tables, deal } = fixture();
  deal.lastActivityAt = earlier;
  tables.crm_quotes.push({ _id: "quote", sourceDealId: "deal", createdAt: earlier, lastSentAt: earlier, totalZar: 100, shippingZar: 0 });
  await h.syncQuoteOpportunity(ctx, "deal", "actor");
  assert.equal(deal.value, 115);
  assert.equal(deal.lastActivityAt, earlier);
});
test("automatic classification and opportunity creation never fabricate contact/activity", async () => {
  const { ctx, deal, lead, tables } = fixture();
  await h.upgradeLinkedDealOpportunity(ctx, "deal", tables.users[0], 80, "quote-approved");
  assert.equal(deal.lastActivityAt, undefined);
  assert.equal(deal.lastContactedAt, undefined);
  tables.crm_deals.length = 0;
  lead.firstContactDate = "2026-01-01";
  lead.primaryOpportunityId = undefined;
  await h.ensurePrimaryLeadOpportunity(ctx, lead, tables.users[0]);
  assert.equal(tables.crm_deals[0].lastActivityAt, undefined);
  assert.equal(tables.crm_deals[0].lastContactedAt, undefined);
});
test("Campaigns age filtering uses the latest activity while preserving the actual contact field", async () => {
  const { ctx, tables, deal } = fixture();
  tables.crm_products = [];
  tables.crm_forecast_email_suppressions = [];
  // 50% opportunities only appear in Campaigns with a linked quote.
  tables.crm_quotes.push({ _id: "quote", sourceDealId: "deal", status: "Draft", createdAt: "2026-01-01", updatedAt: "2026-01-01", totalZar: 100, shippingZar: 0 });
  deal.lastContactedAt = new Date(Date.now() - 30 * 86400000).toISOString();
  deal.lastActivityAt = new Date().toISOString();
  const args = { cursor: null, stage: "all", productId: "all", owner: "all", search: "", contactAge: "7", emailFilter: "all" };
  assert.equal((await h.listOpportunitiesPage._handler(ctx, args)).totalCount, 0);
  const results = await h.listOpportunitiesPage._handler(ctx, { ...args, contactAge: "all" });
  assert.equal(results.totalCount, 1);
  assert.equal(results.opportunities[0].lastActivityAt, deal.lastActivityAt);
  assert.equal(results.opportunities[0].lastContactedAt, deal.lastContactedAt);
});
test("quote and invoice accepted sends refresh their explicitly linked deal and reject unapproved quotes", async () => {
  const { ctx, tables, deal, lead } = fixture();
  tables.user_email_settings = [{ _id: "sender", userId: "actor", emailAddress: "actor@cyphersoft.co.za" }];
  const quote = { _id: "quote", quoteNumber: "QT0001", createdByUserId: "actor", sourceDealId: "deal", createdAt: earlier, status: "Draft", reviewStatus: "draft", revision: 1, totalZar: 100, shippingZar: 0 };
  tables.crm_quotes.push(quote);
  const args = { actorUserId: "actor", kind: "quote", documentId: "quote", recipient: lead.email, subject: "Document", emailId: "send-quote", senderEmail: "actor@cyphersoft.co.za" };
  await assert.rejects(() => h.markDocumentEmailSent._handler(ctx, args), /approved/);
  assert.equal(deal.lastActivityAt, undefined);
  quote.reviewStatus = "approved";
  quote.approvedRevision = 1;
  await h.markDocumentEmailSent._handler(ctx, args);
  assert.equal(deal.lastActivityAt, quote.lastSentAt);
  assert.equal(deal.lastContactedAt, quote.lastSentAt);
  const first = deal.lastActivityAt;
  await h.markDocumentEmailSent._handler(ctx, args);
  assert.equal(deal.lastActivityAt, first);
  tables.crm_invoices.push({ _id: "invoice", invoiceNumber: "IN0001", sourceQuoteId: "quote", status: "Draft", createdByUserId: "actor" });
  await h.markDocumentEmailSent._handler(ctx, { ...args, kind: "invoice", documentId: "invoice", emailId: "send-invoice" });
  assert.equal(deal.lastActivityAt, tables.crm_invoices[0].updatedAt);
  assert.equal(tables.crm_deals[1].lastActivityAt, undefined);
});
test("loss reasons update only Closed Lost deals, keep legacy text, and never change stage", async () => {
  const { ctx, tables, deal } = fixture();
  Object.assign(deal, { status: "Closed Lost", probability: 0, stage: "Uncontacted", lossReason: "Old free text" });
  const lostBefore = { probability: deal.probability, stage: deal.stage, status: deal.status };
  tables.crm_deals.push({ ...deal, _id: "archived-lost", archivedAt: earlier });
  const reason = "Lost to competitor";
  assert.deepEqual(
    await h.updateLossReasons._handler(ctx, { dealIds: ["deal", "secondary", "archived-lost"], lossReason: reason }),
    { changed: 1, unchanged: 0, skipped: 2 },
  );
  assert.equal(deal.lossReason, reason);
  assert.ok(deal.lastActivityAt);
  assert.equal(tables.crm_deals[1].lossReason, undefined);
  assert.deepEqual({ probability: deal.probability, stage: deal.stage, status: deal.status }, lostBefore);
  const audit = tables.audit_events.at(-1);
  assert.equal(audit.eventType, "deal.updated");
  assert.deepEqual([audit.data.previousValue, audit.data.nextValue], ["Old free text", reason]);
  await assert.rejects(() => h.updateLossReasons._handler(ctx, { dealIds: ["deal"], lossReason: "Made up" }), /from the list/);
  assert.deepEqual(await h.updateLossReasons._handler(ctx, { dealIds: ["deal"], lossReason: reason }), { changed: 0, unchanged: 1, skipped: 0 });
  deal.lossReason = "Legacy reason";
  assert.deepEqual(await h.updateLossReasons._handler(ctx, { dealIds: ["deal"], lossReason: "Legacy reason" }), { changed: 0, unchanged: 1, skipped: 0 });
  await h.updateLossReasons._handler(ctx, { dealIds: ["deal"], lossReason: "" });
  assert.equal(deal.lossReason, "");
  tables.users[0].profileKey = "product_stock_manager";
  await assert.rejects(() => h.updateLossReasons._handler(ctx, { dealIds: ["deal"], lossReason: reason }), /permission/);
});

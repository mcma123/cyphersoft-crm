import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

const bundle = await build({
  stdin: {
    contents: `
  export { completeDemo, completeDemos, recordCompletedDemo, scheduleDemo } from './convex/demos';
  export { bulkLogLeadActivity } from './convex/leads';
  export { bulkLogDealActivity, logDealActivity, recordDealWhatsAppContact } from './convex/deals';
  export { saveMyDailyLog } from './convex/activity';
`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  packages: "external",
  logLevel: "silent",
});
const artifact = new URL(`./.demo-completion-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let h;
try {
  h = await import(artifact.href);
} finally {
  await unlink(artifact);
}

const now = "2026-10-01T08:00:00.000Z";
const iso = (date) => date.toISOString().slice(0, 10);
const daysFromToday = (days) => iso(new Date(Date.now() + days * 86_400_000));

function fixture() {
  const organization = { _id: "organization", name: "Organization", status: "Prospect", createdAt: now, updatedAt: now };
  const lead = {
    _id: "lead", name: "Prospect", company: "Organization", firstName: "Pat", lastName: "Lee",
    email: "pat@example.com", notes: [], status: "New", leadStatus: "New", value: 0, organizationId: "organization",
    ownerName: "Seller", ownerUserId: "seller", primaryOpportunityId: "deal", updatedAt: now,
  };
  const deal = {
    _id: "deal", name: "Organization", account: "Organization", contactName: "Pat", contactEmail: lead.email,
    ownerName: "Seller", followUpDate: "", nextAction: "", sourceLeadId: "lead", probability: 0,
    stage: "Uncontacted", status: "On Track", value: 0, productId: "", quantity: 1, updatedAt: now,
  };
  const tables = {
    users: [{ _id: "seller", fullName: "Seller", name: "Seller", profileKey: "sales_only", status: "active" }],
    workspace_settings: [{ _id: "settings", timeZone: "Africa/Johannesburg" }],
    crm_organizations: [organization],
    crm_leads: [lead, { ...lead, _id: "archived", archivedAt: now, primaryOpportunityId: undefined }],
    crm_deals: [deal],
    crm_demos: [],
    crm_activity_logs: [],
    crm_lead_activity_entries: [],
    crm_deal_activity_entries: [],
    crm_quotes: [],
    crm_invoices: [],
    crm_tasks: [],
    audit_events: [],
  };
  const all = () => Object.values(tables).flat();
  const db = {
    normalizeId(_table, id) { return id; },
    async get(id) { const row = all().find((r) => r._id === id); return row ? structuredClone(row) : null; },
    async patch(id, data) { const row = all().find((r) => r._id === id); assert.ok(row, id); Object.assign(row, data); },
    async insert(table, data) { tables[table] ??= []; const id = `${table}-${tables[table].length}`; tables[table].push({ _id: id, ...data }); return id; },
    query(table) {
      const conditions = [];
      const rows = () => structuredClone((tables[table] ?? []).filter((r) => conditions.every(([k, v]) => r[k] === v)));
      const builder = {
        withIndex(_name, fn) { const index = { eq(key, value) { conditions.push([key, value]); return index; }, gte() { return index; }, lte() { return index; } }; if (fn) fn(index); return builder; },
        filter() { return builder; },
        order() { return builder; },
        async collect() { return rows(); },
        async take(n) { return rows().slice(0, n); },
        async first() { return rows()[0] ?? null; },
        async unique() { return rows()[0] ?? null; },
      };
      return builder;
    },
  };
  const ctx = { db, auth: { async getUserIdentity() { return { subject: "seller" }; } }, scheduler: { async runAfter() {} } };
  return { ctx, tables, lead, deal };
}

function addScheduledDemo(tables, overrides = {}) {
  const demo = {
    _id: `demo-${tables.crm_demos.length}`, organizationId: "organization", sourceLeadId: "lead", salespersonUserId: "seller",
    salespersonName: "Seller", scheduledDate: daysFromToday(-3), scheduledTime: "10:00", type: "Online",
    productLabel: "Workbook", attendees: [], status: "Scheduled", outcome: "", notes: "", nextAction: "",
    followUpDate: "", createdAt: now, updatedAt: now, createdByUserId: "seller", updatedByUserId: "seller",
    ...overrides,
  };
  tables.crm_demos.push(demo);
  return demo;
}

const demosGivenOn = (tables, date) =>
  tables.crm_activity_logs.filter((log) => log.activityDate === date).reduce((sum, log) => sum + log.demosGiven, 0);

test("completing a demo counts it once in Demos completed on the (backdated) demo date", async () => {
  const { ctx, tables, deal } = fixture();
  const demo = addScheduledDemo(tables);
  const backdated = daysFromToday(-5);
  await h.completeDemo._handler(ctx, { demoId: demo._id, outcome: "Interested", completedDate: backdated });
  assert.equal(demo.status, "Completed");
  assert.equal(demo.completedDate, backdated);
  assert.equal(demosGivenOn(tables, backdated), 1);
  assert.equal(deal.probability, 20);
  await assert.rejects(
    () => h.completeDemo._handler(ctx, { demoId: demo._id, outcome: "Interested" }),
    /completed and cannot be completed/,
  );
  assert.equal(demosGivenOn(tables, backdated), 1);
});

test("completing a demo for a lead without an opportunity creates one at 20%", async () => {
  const { ctx, tables, lead } = fixture();
  tables.crm_deals.length = 0;
  delete lead.primaryOpportunityId;
  const demo = addScheduledDemo(tables);
  await h.completeDemo._handler(ctx, { demoId: demo._id, outcome: "Interested", completedDate: daysFromToday(-1) });
  const opportunities = tables.crm_deals.filter((row) => row.sourceLeadId === "lead");
  assert.equal(opportunities.length, 1);
  assert.equal(opportunities[0].probability, 20);
  assert.equal(lead.primaryOpportunityId, opportunities[0]._id);
});

test("a completion date in the future is refused and nothing is counted", async () => {
  const { ctx, tables } = fixture();
  const demo = addScheduledDemo(tables);
  await assert.rejects(
    () => h.completeDemo._handler(ctx, { demoId: demo._id, outcome: "Interested", completedDate: daysFromToday(3) }),
    /cannot be in the future/,
  );
  assert.equal(demo.status, "Scheduled");
  assert.equal(tables.crm_activity_logs.length, 0);
});

test("bulk Demo completed counts every eligible demo and skips cancelled or completed ones", async () => {
  const { ctx, tables } = fixture();
  const first = addScheduledDemo(tables);
  const second = addScheduledDemo(tables, { status: "Rescheduled" });
  const cancelled = addScheduledDemo(tables, { status: "Cancelled" });
  const date = daysFromToday(-1);
  const result = await h.completeDemos._handler(ctx, {
    demoIds: [first._id, second._id, cancelled._id],
    outcome: "Decision pending",
    completedDate: date,
  });
  assert.deepEqual(result, { completed: 2, skipped: 1 });
  assert.equal(demosGivenOn(tables, date), 2);
  assert.equal(cancelled.status, "Cancelled");
});

test("an impromptu demo is recorded as Completed and counted without a booking", async () => {
  const { ctx, tables, deal } = fixture();
  const date = daysFromToday(-2);
  const { demoId } = await h.recordCompletedDemo._handler(ctx, {
    organizationId: "organization", sourceLeadId: "lead", completedDate: date, productLabel: "Workbook",
    type: "Onsite", outcome: "Interested",
  });
  const demo = tables.crm_demos.find((row) => row._id === demoId);
  assert.equal(demo.status, "Completed");
  assert.equal(demo.completedDate, date);
  assert.equal(demo.scheduledTime, "09:00");
  assert.equal(demosGivenOn(tables, date), 1);
  assert.equal(tables.crm_activity_logs.reduce((sum, log) => sum + log.demosBooked, 0), 0);
  assert.equal(deal.probability, 20);
});

test("scheduling a demo counts a demo booked for the salesperson", async () => {
  const { ctx, tables } = fixture();
  await h.scheduleDemo._handler(ctx, {
    organizationId: "organization", sourceLeadId: "lead", scheduledDate: daysFromToday(4), scheduledTime: "10:00",
    productLabel: "Workbook",
  });
  assert.equal(tables.crm_demos[0].status, "Scheduled");
  assert.equal(tables.crm_activity_logs.reduce((sum, log) => sum + log.demosBooked, 0), 1);
});

test("Leads bulk Log activity adds a call and a completed demo per lead and skips archived leads", async () => {
  const { ctx, tables, deal } = fixture();
  const date = daysFromToday(-1);
  const result = await h.bulkLogLeadActivity._handler(ctx, {
    leadIds: ["lead", "archived"],
    activityDate: date,
    callMade: true,
    demoCompleted: { type: "Online", productLabel: "Workbook", outcome: "Interested" },
  });
  assert.deepEqual(result, { calls: 1, demos: 1, skipped: 1, skippedArchived: 1, skippedDisqualified: 0 });
  const log = tables.crm_activity_logs.find((row) => row.activityDate === date);
  assert.equal(log.callsMade, 1);
  assert.equal(log.demosGiven, 1);
  assert.equal(tables.crm_demos[0].status, "Completed");
  assert.equal(tables.crm_lead_activity_entries[0].demosGiven, 0);
  assert.equal(deal.probability, 20);
  await assert.rejects(
    () => h.bulkLogLeadActivity._handler(ctx, { leadIds: ["lead"], activityDate: daysFromToday(2), callMade: true }),
    /cannot be in the future/,
  );
});

test("a logged call moves a lead reset to 0% to 10%, even if it had a completed demo before", async () => {
  const { ctx, tables, deal } = fixture();
  // A completed demo once put the lead at 20%; then someone reset it to 0% (Bulk update > Probability).
  addScheduledDemo(tables, { status: "Completed", completedDate: daysFromToday(-3) });
  deal.probability = 0;
  deal.stage = "Uncontacted";
  await h.bulkLogLeadActivity._handler(ctx, { leadIds: ["lead"], activityDate: daysFromToday(0), callMade: true });
  assert.equal(deal.probability, 10);
  // Another call leaves it at 10%.
  await h.bulkLogLeadActivity._handler(ctx, { leadIds: ["lead"], activityDate: daysFromToday(0), callMade: true });
  assert.equal(deal.probability, 10);
});

test("bulk Demo completed records a demo for Converted leads too, and skips only disqualified ones", async () => {
  const { ctx, tables, lead, deal } = fixture();
  lead.status = "Converted";
  lead.leadStatus = "Converted";
  deal.probability = 10;
  tables.crm_leads.push({ ...lead, _id: "disqualified", status: "Disqualified", leadStatus: "Disqualified", primaryOpportunityId: undefined });
  const result = await h.bulkLogLeadActivity._handler(ctx, {
    leadIds: ["lead", "disqualified"],
    activityDate: daysFromToday(0),
    callMade: false,
    demoCompleted: { type: "Online", productLabel: "Workbook", outcome: "Interested" },
  });
  assert.equal(result.demos, 1);
  assert.equal(result.skippedDisqualified, 1);
  assert.equal(result.skipped, 1);
  // The demo is in the Demos module as Completed, and the Converted lead moved 10% -> 20%.
  const demo = tables.crm_demos.find((row) => row.sourceLeadId === "lead");
  assert.equal(demo.status, "Completed");
  assert.equal(deal.probability, 20);
  assert.equal(tables.crm_demos.some((row) => row.sourceLeadId === "disqualified"), false);
});

test("the daily log edits calls only and keeps the automatic demo counts", async () => {
  const { ctx, tables } = fixture();
  const date = daysFromToday(-1);
  tables.crm_activity_logs.push({
    _id: "log", userId: "seller", activityDate: date, callsMade: 2, demosBooked: 3, demosGiven: 4, notes: "",
    createdAt: now, updatedAt: now, createdByUserId: "seller", updatedByUserId: "seller",
  });
  await h.saveMyDailyLog._handler(ctx, { activityDate: date, callsMade: 5, demosBooked: 0, demosGiven: 0, notes: "" });
  const log = tables.crm_activity_logs[0];
  assert.deepEqual([log.callsMade, log.demosBooked, log.demosGiven], [5, 3, 4]);
});

test("booking a demo from a Deal works without a configured sender, like Leads", async () => {
  const { ctx, tables } = fixture();
  const result = await h.logDealActivity._handler(ctx, {
    dealId: "deal", callsMade: 0, demosGiven: 0, note: "", submissionKey: "book-1",
    demoBooking: { scheduledDate: daysFromToday(5), scheduledTime: "10:00", type: "Online", productLabel: "Workbook" },
  });
  assert.ok(result.scheduledDemoId);
  assert.match(result.confirmationSkippedReason, /email/i);
  assert.equal(tables.crm_demos[0].status, "Scheduled");
  assert.equal(tables.crm_demos[0].confirmationEmail, undefined);
});

test("Deals bulk Log activity and WhatsApp clicks work like Leads", async () => {
  const { ctx, tables, deal } = fixture();
  const date = daysFromToday(-1);
  const result = await h.bulkLogDealActivity._handler(ctx, {
    dealIds: ["deal"], activityDate: date, callMade: true,
    demoCompleted: { type: "Onsite", productLabel: "Workbook", outcome: "Interested" },
  });
  assert.deepEqual(result, { calls: 1, demos: 1, skipped: 0 });
  assert.equal(tables.crm_deal_activity_entries[0].callsMade, 1);
  assert.equal(tables.crm_demos[0].sourceDealId, "deal");
  assert.equal(demosGivenOn(tables, date), 1);
  assert.equal(deal.probability, 20);
  deal.probability = 0;
  deal.stage = "Uncontacted";
  tables.crm_demos.length = 0;
  tables.crm_deal_activity_entries.length = 0;
  tables.crm_lead_activity_entries.length = 0;
  await h.recordDealWhatsAppContact._handler(ctx, { dealId: "deal" });
  assert.equal(deal.probability, 10);
  assert.ok(tables.audit_events.some((event) => event.eventType === "deal.whatsapp_opened"));
});

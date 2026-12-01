import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

const bundle = await build({
  stdin: {
    contents: `export { bulkUpdateLeadFields } from './convex/leads';`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  packages: "external",
  logLevel: "silent",
});
const artifact = new URL(`./.lead-bulk-probability-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let h;
try {
  h = await import(artifact.href);
} finally {
  await unlink(artifact);
}

const now = "2026-10-22T08:00:00.000Z";

function fixture() {
  const lead = (id, dealId, overrides = {}) => ({
    _id: id, name: `Person ${id}`, company: "Rosebank High", firstName: "Pat", lastName: id, email: `${id}@example.com`,
    status: "New", leadStatus: "New", ownerName: "Seller", ownerUserId: "seller", value: 0, notes: [],
    primaryOpportunityId: dealId, createdAt: now, updatedAt: now, ...overrides,
  });
  const deal = (id, leadId, probability, overrides = {}) => ({
    _id: id, name: "Rosebank High", account: "Rosebank High", contactName: "Pat", contactEmail: "pat@example.com",
    ownerName: "Seller", sourceLeadId: leadId, probability, stage: "Contacted", status: "On Track", value: 0,
    productId: "", quantity: 1, createdAt: now, updatedAt: now, ...overrides,
  });
  const tables = {
    users: [{ _id: "seller", fullName: "Seller", name: "Seller", username: "seller", profileKey: "sales_only", status: "active" }],
    workspace_settings: [{ _id: "settings", timeZone: "Africa/Johannesburg" }],
    crm_leads: [
      lead("contacted", "deal-contacted"),
      lead("paid", "deal-paid"),
      lead("disqualified", "deal-disqualified", { status: "Disqualified", leadStatus: "Disqualified" }),
    ],
    crm_deals: [
      deal("deal-contacted", "contacted", 10),
      deal("deal-paid", "paid", 0, { stage: "Uncontacted" }),
      deal("deal-disqualified", "disqualified", 10),
    ],
    crm_dropdown_options: [],
    crm_quotes: [],
    crm_invoices: [],
    crm_demos: [],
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
  const probabilityOf = (dealId) => tables.crm_deals.find((row) => row._id === dealId).probability;
  return { ctx, tables, probabilityOf };
}

test("bulk update moves a contacted lead back to 0% and a paid lead up to 50%", async () => {
  const { ctx, probabilityOf, tables } = fixture();
  const down = await h.bulkUpdateLeadFields._handler(ctx, {
    leadIds: ["contacted"],
    updates: [{ field: "probability", value: "0" }],
  });
  assert.equal(down.changed, 1);
  assert.equal(probabilityOf("deal-contacted"), 0);
  assert.equal(tables.crm_deals.find((row) => row._id === "deal-contacted").stage, "Uncontacted");

  const up = await h.bulkUpdateLeadFields._handler(ctx, {
    leadIds: ["paid"],
    updates: [{ field: "probability", value: "50" }],
  });
  assert.equal(up.changed, 1);
  assert.equal(probabilityOf("deal-paid"), 50);
  assert.ok(
    tables.audit_events.some((event) => event.eventType === "forecast.probability_changed" && event.data?.after === 50),
  );
});

test("disqualified leads keep their probability and setting the same value changes nothing", async () => {
  const { ctx, probabilityOf } = fixture();
  const result = await h.bulkUpdateLeadFields._handler(ctx, {
    leadIds: ["disqualified", "contacted"],
    updates: [{ field: "probability", value: "10" }],
  });
  assert.equal(result.skipped, 1);
  assert.equal(result.unchanged, 1);
  assert.equal(result.changed, 0);
  assert.equal(probabilityOf("deal-disqualified"), 10);
});

test("a value off the ladder is refused before anything changes", async () => {
  const { ctx, probabilityOf } = fixture();
  await assert.rejects(
    () => h.bulkUpdateLeadFields._handler(ctx, { leadIds: ["contacted"], updates: [{ field: "probability", value: "30" }] }),
    /Choose a probability/,
  );
  assert.equal(probabilityOf("deal-contacted"), 10);
});

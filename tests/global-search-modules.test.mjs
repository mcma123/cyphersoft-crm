import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

const bundle = await build({
  stdin: { contents: `export { search } from './convex/globalSearch';`, resolveDir: process.cwd() },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  packages: "external",
  logLevel: "silent",
});
const artifact = new URL(`./.global-search-modules-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let h;
try {
  h = await import(artifact.href);
} finally {
  await unlink(artifact);
}

const now = "2026-10-22T08:00:00.000Z";

function fixture(userId) {
  const tables = {
    users: [
      { _id: "seller", fullName: "Seller", profileKey: "sales_only", status: "active" },
      { _id: "other", fullName: "Other Seller", profileKey: "sales_only", status: "active" },
      { _id: "manager", fullName: "Manager", profileKey: "sales_manager", status: "active" },
      { _id: "stock", fullName: "Stock", profileKey: "product_stock_manager", status: "active" },
    ],
    crm_accounts: [],
    crm_contacts: [],
    crm_organizations: [
      { _id: "organization-1", name: "Rosebank High", status: "Prospect", updatedAt: now },
      { _id: "organization-2", name: "Parkview Hall", status: "Prospect", updatedAt: now },
      { _id: "organization-old", name: "Rosebank Old", status: "Prospect", archivedAt: now, updatedAt: now },
    ],
    crm_leads: [
      { _id: "lead-archived", company: "Greenside Primary", firstName: "Thandi", lastName: "Mokoena",
        email: "thandi@greenside.example", phone: "011 555 0101", status: "Disqualified", archivedAt: now, updatedAt: now },
    ],
    crm_deals: [],
    crm_quotes: [
      { _id: "q-mine", quoteNumber: "QT0091", organizationName: "Rosebank High", ownerName: "Seller", status: "Draft",
        totalZar: 12500, createdByUserId: "seller", updatedAt: now },
      { _id: "q-other", quoteNumber: "QT0092", organizationName: "Rosebank High", ownerName: "Other Seller", status: "Draft",
        totalZar: 900, createdByUserId: "other", updatedAt: now },
      { _id: "q-archived", quoteNumber: "QT0093", organizationName: "Rosebank High", ownerName: "Seller", status: "Draft",
        totalZar: 100, createdByUserId: "seller", archivedAt: now, updatedAt: now },
    ],
    crm_invoices: [
      { _id: "in-mine", invoiceNumber: "IN0012", organizationName: "Rosebank High", ownerName: "Seller", status: "Approved",
        totalZar: 12500, sourceQuoteId: "q-mine", createdByUserId: "seller", updatedAt: now },
      { _id: "in-other", invoiceNumber: "IN0013", organizationName: "Rosebank High", ownerName: "Other Seller", status: "Paid",
        totalZar: 900, sourceQuoteId: "q-other", createdByUserId: "other", updatedAt: now },
    ],
    crm_delivery_notes: [
      { _id: "dn-mine", deliveryNoteNumber: "DN0004", invoiceNumber: "IN0012", organizationName: "Rosebank High",
        ownerName: "Seller", deliveryDate: "2026-10-20", sourceQuoteId: "q-mine", updatedAt: now },
    ],
    crm_tasks: [
      { _id: "task-other", title: "Follow up with Rosebank High", ownerName: "Other Seller", status: "To Do",
        dueDate: "2026-10-27", linkedEntityLabel: "Rosebank High", tag: "Week 43", updatedAt: now },
      { _id: "task-archived", title: "Rosebank old task", ownerName: "Seller", status: "Done", dueDate: "",
        linkedEntityLabel: "Rosebank High", archivedAt: now, updatedAt: now },
    ],
    crm_demos: [
      { _id: "demo-1", organizationId: "organization-1", productLabel: "Workbook", salespersonName: "Seller", status: "Scheduled",
        scheduledDate: "2026-10-28", scheduledTime: "10:00", attendees: [], updatedAt: now },
      { _id: "demo-archived-lead", organizationId: "organization-2", productLabel: "App", salespersonName: "Seller",
        status: "Scheduled", scheduledDate: "2026-10-29", scheduledTime: "09:00", attendees: [],
        sourceLeadId: "lead-archived", updatedAt: now },
      { _id: "demo-cancelled", organizationId: "organization-1", productLabel: "Workbook", salespersonName: "Seller",
        status: "Cancelled", scheduledDate: "2026-10-21", scheduledTime: "10:00", attendees: [], updatedAt: now },
    ],
    crm_products: [
      { _id: "p-1", name: "Rosebank Workbook", sku: "RB-001", category: "Books", priceZar: 250, status: "Active", updatedAt: now },
      { _id: "p-old", name: "Rosebank Atlas", sku: "RB-002", category: "Books", priceZar: 100, status: "Archived", updatedAt: now },
    ],
  };
  const all = () => Object.values(tables).flat();
  const db = {
    normalizeId(_table, id) { return id; },
    async get(id) { const row = all().find((r) => r._id === id); return row ? structuredClone(row) : null; },
    query(table) {
      return { async collect() { return structuredClone(tables[table] ?? []); } };
    },
  };
  return { db, auth: { async getUserIdentity() { return { subject: userId }; } } };
}

const ids = (items) => items.map((item) => item.id).sort();

test("a salesperson finds organizations, their own quote documents, every task, demos, and products", async () => {
  const results = await h.search._handler(fixture("seller"), { query: "rosebank" });
  assert.deepEqual(ids(results.organizations), ["organization-1"]);
  assert.deepEqual(ids(results.quotes), ["q-mine"]);
  assert.deepEqual(ids(results.invoices), ["in-mine"]);
  assert.deepEqual(ids(results.deliveryNotes), ["dn-mine"]);
  // Tasks are visible to every task viewer, including a teammate's.
  assert.deepEqual(ids(results.tasks), ["task-other"]);
  assert.deepEqual(ids(results.demos), ["demo-1"]);
  assert.deepEqual(ids(results.products), ["p-1"]);
  assert.equal(results.quotes[0].type, "quote");
  assert.match(results.quotes[0].title, /QT0091/);
});

test("document numbers find quotes, invoices, and delivery notes", async () => {
  const seller = fixture("seller");
  assert.deepEqual(ids((await h.search._handler(seller, { query: "qt0091" })).quotes), ["q-mine"]);
  assert.deepEqual(ids((await h.search._handler(seller, { query: "IN0012" })).invoices), ["in-mine"]);
  assert.deepEqual(ids((await h.search._handler(seller, { query: "DN0004" })).deliveryNotes), ["dn-mine"]);
  // Another seller's invoice number finds nothing for this seller.
  assert.deepEqual((await h.search._handler(seller, { query: "IN0013" })).invoices, []);
});

test("managers see every active quote document", async () => {
  const results = await h.search._handler(fixture("manager"), { query: "rosebank" });
  assert.deepEqual(ids(results.quotes), ["q-mine", "q-other"]);
  assert.deepEqual(ids(results.invoices), ["in-mine", "in-other"]);
});

test("a product/stock manager sees organizations, products, and only their own quotes, never tasks or demos", async () => {
  const results = await h.search._handler(fixture("stock"), { query: "rosebank" });
  assert.deepEqual(ids(results.organizations), ["organization-1"]);
  assert.deepEqual(ids(results.products), ["p-1"]);
  assert.deepEqual(results.quotes, []);
  assert.deepEqual(results.tasks, []);
  assert.deepEqual(results.demos, []);
  assert.deepEqual(results.leads, []);
});

test("short queries return nothing", async () => {
  const results = await h.search._handler(fixture("seller"), { query: "r" });
  assert.deepEqual(results.quotes, []);
  assert.deepEqual(results.tasks, []);
});

test("archived leads are found by name and number, labelled, and bring their demos", async () => {
  const seller = fixture("seller");
  const byName = await h.search._handler(seller, { query: "greenside" });
  assert.deepEqual(ids(byName.leads), ["lead-archived"]);
  assert.match(byName.leads[0].subtitle, /Archived/);
  assert.deepEqual(ids(byName.demos), ["demo-archived-lead"]);
  assert.match(byName.demos[0].subtitle, /Linked to Greenside Primary/);
  const byPhone = await h.search._handler(seller, { query: "0115550101" });
  assert.deepEqual(ids(byPhone.leads), ["lead-archived"]);
});

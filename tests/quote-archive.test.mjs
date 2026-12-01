import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

const bundle = await build({
  stdin: {
    contents: `
  export * from './convex/quotes';
  export * from './src/features/quotes/application/quote-selection';
  export * from './src/features/quotes/application/quote-workspace-navigation';
  export * from './src/features/deals/application/deal-workspace-navigation';
  export { StaticPermissionService } from './src/features/admin/infrastructure/static-permission-service';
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
const artifact = new URL(`./.quote-archive-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let h;
try {
  h = await import(artifact.href);
} finally {
  await unlink(artifact);
}
function fixture() {
  const lead = {
    _id: "lead",
    name: "Prospect",
    company: "Organization",
    email: "person@example.com",
    notes: [],
    status: "New",
    value: 0,
    primaryOpportunityId: "deal",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const deal = {
    _id: "deal",
    name: "Organization",
    account: "Organization",
    contactName: "Prospect",
    contactEmail: lead.email,
    ownerName: "Actor",
    followUpDate: "",
    nextAction: "",
    sourceLeadId: "lead",
    probability: 50,
    stage: "Quote Sent",
    status: "On Track",
    value: 0,
    productId: "",
    quantity: 1,
    updatedAt: lead.updatedAt,
  };
  const tables = {
    users: [{ _id: "actor", fullName: "Actor", profileKey: "admin", status: "active" }],
    crm_leads: [lead],
    crm_deals: [deal, { ...deal, _id: "secondary", probability: 20 }],
    audit_events: [],
    workspace_settings: [{ _id: "settings", timeZone: "Africa/Johannesburg" }],
    crm_quotes: [],
    crm_invoices: [],
    crm_quote_items: [],
    crm_forecast_notes: [],
    crm_lead_activity_entries: [],
    crm_deal_activity_entries: [],
    crm_forecast_email_activities: [],
    crm_delivery_notes: [],
    crm_demos: [],
  };
  const writes = [];
  const db = {
    normalizeId(_table, id) {
      return id;
    },
    async get(id) {
      const row = Object.values(tables)
        .flat()
        .find((r) => r._id === id);
      return row ? structuredClone(row) : null;
    },
    async patch(id, data) {
      const row = Object.values(tables)
        .flat()
        .find((r) => r._id === id);
      assert.ok(row, id);
      Object.assign(row, data);
      writes.push({ id, data });
    },
    async delete(id) {
      for (const rows of Object.values(tables)) {
        const index = rows.findIndex((r) => r._id === id);
        if (index >= 0) rows.splice(index, 1);
      }
    },
    async insert(table, data) {
      const id = `${table}-${tables[table].length}`;
      tables[table].push({ _id: id, ...data });
      return id;
    },
    query(table) {
      const conditions = [];
      const rows = () =>
        structuredClone(tables[table].filter((r) => conditions.every(([k, v]) => r[k] === v)));
      return {
        withIndex(_name, fn) {
          const index = {
            eq(key, value) {
              conditions.push([key, value]);
              return index;
            },
          };
          fn(index);
          return this;
        },
        order() {
          return this;
        },
        async collect() {
          return rows();
        },
        async take(n) {
          return rows().slice(0, n);
        },
        async first() {
          return rows()[0] ?? null;
        },
        async unique() {
          return rows()[0] ?? null;
        },
        async paginate({ cursor, numItems }) {
          const start = Number(cursor ?? 0),
            all = rows();
          return {
            page: all.slice(start, start + numItems),
            continueCursor: String(start + numItems),
            isDone: start + numItems >= all.length,
          };
        },
      };
    },
  };
  return {
    ctx: {
      db,
      auth: {
        async getUserIdentity() {
          return { subject: "actor" };
        },
      },
    },
    tables,
    writes,
    lead,
    deal,
  };
}
function quoteFixture() {
  const f = fixture();
  f.tables.users[0].profileKey = "sales_only";
  const quote = {
    _id: "quote",
    quoteNumber: "QT0001",
    organizationName: "Organization",
    status: "Sent",
    quoteDate: "2026-10-07",
    totalZar: 100,
    lineCount: 1,
    taxRatePercent: 15,
    ownerName: "Actor",
    createdByUserId: "actor",
    updatedByUserId: "actor",
    updatedAt: "2026-10-07T08:00:00Z",
    createdAt: "2026-10-07T08:00:00Z",
    reviewStatus: "pending_review",
    reviewSubmittedAt: "2026-10-07T08:00:00Z",
    revision: 2,
  };
  f.tables.crm_quotes.push(quote);
  f.tables.crm_quote_items.push({
    _id: "item",
    quoteId: quote._id,
    productId: "product",
    productName: "Workbook",
    quantity: 1,
    unitPriceZar: 100,
    lineTotalZar: 100,
  });
  return { ...f, quote };
}

test("selection supports multiple rows, select all, clear, and pruning inaccessible rows", () => {
  let selected = h.toggleQuoteSelection(new Set(), "a", true);
  selected = h.toggleQuoteSelection(selected, "b", true);
  assert.deepEqual([...selected], ["a", "b"]);
  assert.deepEqual([...h.toggleQuoteSelection(selected, "a", false)], ["b"]);
  assert.equal(h.retainVisibleQuoteSelection(selected, ["a", "b"]), selected);
  assert.deepEqual([...h.retainVisibleQuoteSelection(selected, ["b"])], ["b"]);
  assert.deepEqual([...h.selectAllQuotes(["a", "b"], true)], ["a", "b"]);
  assert.equal(h.selectAllQuotes(["a", "b"], false).size, 0);
});
test("Archive URLs round-trip through standalone and Deals hosts", () => {
  const search = { section: "archive", quote: "quote", opportunity: undefined, organization: undefined };
  assert.deepEqual(
    h.getDealsQuoteSearch(h.parseDealsWorkspaceSearch(h.toDealsQuoteSearch(search))),
    search,
  );
  assert.equal(h.parseQuoteWorkspaceSearch(search).section, "archive");
});
test("sales profiles have delete capability and read-only profiles do not", () => {
  const permissions = new h.StaticPermissionService();
  for (const profile of ["sales_only", "sales_plus_development", "sales_manager", "admin"])
    assert.equal(permissions.canAccess(profile, "quotes", "delete"), true);
  assert.equal(permissions.canAccess("product_stock_manager", "quotes", "delete"), false);
});
test("archiving and restoration preserve quote state, invoices, delivery notes, and Forecast values", async () => {
  const { ctx, tables, quote, deal } = quoteFixture();
  quote.sourceDealId = deal._id;
  deal.sourceQuoteId = quote._id;
  deal.value = 115;
  deal.quoteProducts = [
    { productId: "product", productName: "Workbook", quantity: 1, lineTotalZar: 100 },
  ];
  tables.crm_invoices.push({
    _id: "invoice",
    sourceQuoteId: quote._id,
    invoiceNumber: "IN0001",
    organizationName: "Organization",
    status: "Paid",
    totalZar: 100,
    lineCount: 1,
    updatedAt: quote.updatedAt,
  });
  tables.crm_delivery_notes.push({ _id: "note", sourceQuoteId: quote._id, invoiceId: "invoice" });
  const financialState = structuredClone(deal);
  const before = await h.getWorkspace._handler(ctx, {});
  // Paid/converted quotes leave the Quotes list; they stay reachable for deep links.
  assert.equal(before.quotes.length, 0);
  assert.equal(before.summary.totalQuotes, 0);
  assert.equal(before.invoicedQuotes.length, 1);
  assert.equal(before.invoicedQuotes[0].hasInvoice, true);
  assert.equal(
    (await h.setQuotesArchived._handler(ctx, { quoteIds: ["quote", "quote"], archived: true }))
      .affected,
    1,
  );
  const archived = await h.getWorkspace._handler(ctx, {});
  assert.equal(archived.quotes.length, 0);
  assert.equal(archived.archivedQuotes.length, 1);
  assert.equal(archived.summary.totalQuotes, 0);
  assert.equal(archived.summary.totalValue, 0);
  assert.equal(archived.invoices.length, 1);
  assert.equal(archived.deliveryNotes.length, 1);
  assert.deepEqual(deal, financialState);
  assert.equal(quote.reviewStatus, "pending_review");
  assert.equal(
    (await h.setQuotesArchived._handler(ctx, { quoteIds: ["quote"], archived: true })).affected,
    0,
  );
  await h.setQuotesArchived._handler(ctx, { quoteIds: ["quote"], archived: false });
  assert.equal((await h.getWorkspace._handler(ctx, {})).invoicedQuotes.length, 1);
  assert.equal(quote.archivedAt, undefined);
  assert.equal(quote.archivedByUserId, undefined);
  assert.deepEqual(deal, financialState);
  assert.deepEqual(
    tables.audit_events.map((a) => a.eventType),
    ["quote.archived", "quote.restored"],
  );
});
test("review queue and notifications pause while archived and return on restoration", async () => {
  const { ctx, tables, quote } = quoteFixture();
  tables.users[0].profileKey = "sales_manager";
  assert.equal((await h.getReviewQueue._handler(ctx, {})).length, 1);
  assert.equal((await h.listQuoteNotifications._handler(ctx, {})).length, 1);
  await h.setQuotesArchived._handler(ctx, { quoteIds: [quote._id], archived: true });
  assert.equal((await h.getReviewQueue._handler(ctx, {})).length, 0);
  assert.equal((await h.listQuoteNotifications._handler(ctx, {})).length, 0);
  await h.setQuotesArchived._handler(ctx, { quoteIds: [quote._id], archived: false });
  assert.equal((await h.getReviewQueue._handler(ctx, {})).length, 1);
  assert.equal((await h.listQuoteNotifications._handler(ctx, {})).length, 1);
});
test("ordinary users cannot archive, restore or delete another owner's quotes; managers can", async () => {
  const { ctx, tables, quote } = quoteFixture();
  quote.createdByUserId = "other";
  for (const archived of [true, false])
    await assert.rejects(
      () => h.setQuotesArchived._handler(ctx, { quoteIds: ["quote"], archived }),
      /accessible/,
    );
  await assert.rejects(() => h.deleteQuote._handler(ctx, { quoteId: "quote" }), /accessible/);
  await assert.rejects(() => h.deleteQuotes._handler(ctx, { quoteIds: ["quote"] }), /accessible/);
  assert.equal(quote.archivedAt, undefined);
  tables.users[0].profileKey = "sales_manager";
  assert.equal(
    (await h.setQuotesArchived._handler(ctx, { quoteIds: ["quote"], archived: true })).affected,
    1,
  );
  assert.equal((await h.deleteQuotes._handler(ctx, { quoteIds: ["quote"] })).affected, 1);
});
test("bulk deletion protects invoices even when convertedInvoiceId is missing", async () => {
  const { ctx, tables, quote } = quoteFixture();
  tables.crm_quotes.push(
    { ...quote, _id: "protected", quoteNumber: "QT0002" },
    { ...quote, _id: "converted", quoteNumber: "QT0003", convertedInvoiceId: "legacy-invoice" },
  );
  tables.crm_invoices.push({ _id: "invoice", sourceQuoteId: "protected" });
  await assert.rejects(() => h.deleteQuote._handler(ctx, { quoteId: "protected" }), /invoice/);
  const result = await h.deleteQuotes._handler(ctx, {
    quoteIds: ["quote", "protected", "converted", "quote"],
  });
  assert.deepEqual(result.removedIds, ["quote"]);
  assert.equal(result.affected, 1);
  assert.deepEqual(
    result.protectedQuotes.map((q) => q.quoteNumber),
    ["QT0002", "QT0003"],
  );
  assert.equal(tables.crm_quotes.length, 2);
  assert.equal(tables.crm_quote_items.length, 0);
  assert.equal(tables.crm_invoices.length, 1);
  assert.equal(tables.audit_events[0].eventType, "quote.deleted");
});
test("bulk operations validate all IDs before mutation, enforce bounds and active editor roles", async () => {
  const { ctx, tables, quote } = quoteFixture();
  await assert.rejects(
    () => h.setQuotesArchived._handler(ctx, { quoteIds: ["quote", "missing"], archived: true }),
    /accessible/,
  );
  assert.equal(quote.archivedAt, undefined);
  for (const ids of [[], Array.from({ length: 101 }, (_, i) => `q${i}`)]) {
    await assert.rejects(
      () => h.deleteQuotes._handler(ctx, { quoteIds: ids }),
      /between 1 and 100/,
    );
  }
  tables.users[0].profileKey = "product_stock_manager";
  await assert.rejects(
    () => h.setQuotesArchived._handler(ctx, { quoteIds: ["quote"], archived: true }),
    /permission/,
  );
  await assert.rejects(() => h.deleteQuotes._handler(ctx, { quoteIds: ["quote"] }), /permission/);
  tables.users[0].status = "inactive";
  await assert.rejects(() => h.deleteQuotes._handler(ctx, { quoteIds: ["quote"] }), /not active/);
});
test("archived quotes reject edit, submit, review, conversion and email-link changes", async () => {
  const { ctx, tables, quote } = quoteFixture();
  quote.archivedAt = "2026-10-07T09:00:00Z";
  quote.reviewStatus = "draft";
  await assert.rejects(() => h.submitQuoteForReview._handler(ctx, { quoteId: "quote" }), /Restore/);
  await assert.rejects(
    () => h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" }),
    /Restore/,
  );
  await assert.rejects(
    () => h.updateQuote._handler(ctx, { quoteId: "quote", organizationName: "Organization", items: [] }),
    /Restore/,
  );
  quote.reviewStatus = "approved";
  quote.approvedRevision = quote.revision;
  await assert.rejects(
    () =>
      h.linkEmailOpportunity._handler(ctx, {
        actorUserId: "actor",
        quoteId: "quote",
        sourceDealId: "deal",
      }),
    /Restore/,
  );
  tables.users[0].profileKey = "sales_manager";
  quote.reviewStatus = "pending_review";
  await assert.rejects(() => h.approveQuoteReview._handler(ctx, { quoteId: "quote" }), /Restore/);
  await assert.rejects(
    () => h.returnQuoteForChanges._handler(ctx, { quoteId: "quote", note: "Change pricing" }),
    /Restore/,
  );
});

test("archived quotes cannot produce an email payload even when the revision is approved", async () => {
  const { ctx, quote } = quoteFixture();
  quote.archivedAt = "2026-10-07T09:00:00Z";
  quote.reviewStatus = "approved";
  quote.approvedRevision = quote.revision;
  await assert.rejects(
    () =>
      h.getDocumentEmailPayload._handler(ctx, {
        actorUserId: "actor",
        kind: "quote",
        documentId: "quote",
      }),
    /Restore/,
  );
});
test("bulk deletion reconciles Forecast to the remaining sent quote, including archived quotes", async () => {
  const { ctx, tables, quote, deal } = quoteFixture();
  quote.sourceDealId = deal._id;
  quote.lastSentAt = "2026-10-07T12:00:00Z";
  tables.crm_quotes.push({
    ...quote,
    _id: "older",
    quoteNumber: "QT0002",
    totalZar: 200,
    lastSentAt: "2026-10-07T11:00:00Z",
    archivedAt: "2026-10-07T13:00:00Z",
  });
  tables.crm_quote_items.push({
    _id: "older-item",
    quoteId: "older",
    productId: "product",
    productName: "Workbook",
    quantity: 2,
    unitPriceZar: 100,
    lineTotalZar: 200,
  });
  const before = [deal.stage, deal.probability, deal.status];
  await h.deleteQuotes._handler(ctx, { quoteIds: ["quote"] });
  assert.equal(deal.sourceQuoteId, "older");
  assert.equal(deal.value, 230);
  assert.equal(deal.quoteProducts[0].quantity, 2);
  assert.deepEqual([deal.stage, deal.probability, deal.status], before);
});
test("Create Deal for Quote creates a linked deal; a quote on a deleted deal reads as unlinked", async () => {
  const { ctx, tables, quote } = quoteFixture();
  quote.sourceDealId = "deleted-deal";
  const before = await h.getWorkspace._handler(ctx, {});
  assert.equal(before.quotes[0].opportunityLinked, false);
  assert.equal(before.quotes[0].sourceDealId, null);
  assert.equal(before.summary.unlinkedQuotes, 1);
  const result = await h.linkQuoteOpportunity._handler(ctx, { quoteId: "quote", createNew: true });
  const created = tables.crm_deals.find((deal) => deal._id === result.sourceDealId);
  assert.ok(created);
  assert.equal(created.account, "Organization");
  assert.equal(created.name, "Organization - QT0001");
  assert.equal(quote.sourceDealId, created._id);
  const after = await h.getWorkspace._handler(ctx, {});
  assert.equal(after.quotes[0].opportunityLinked, true);
  assert.equal(after.summary.unlinkedQuotes, 0);
  assert.equal(after.summary.linkedValue, after.summary.totalValue);
});

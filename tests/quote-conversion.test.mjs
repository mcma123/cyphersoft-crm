import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";
import { getFunctionName } from "convex/server";

const bundle = await build({
  stdin: { contents: "export * from './convex/quotes';", resolveDir: process.cwd() },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  packages: "external",
  logLevel: "silent",
});
const artifact = new URL(`./.quote-conversion-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let h;
try {
  h = await import(artifact.href);
} finally {
  await unlink(artifact);
}

// In-memory Convex db. Tables are created on first insert; the signed-in user is switchable.
function fixture({ stockQuantity = 10, twoItems = false } = {}) {
  const now = "2026-10-07T08:00:00.000Z";
  const deal = {
    _id: "deal", name: "Organization", account: "Organization", contactName: "", contactEmail: "",
    ownerName: "Seller", followUpDate: "", nextAction: "", probability: 50, stage: "Quote Sent",
    status: "On Track", value: 0, productId: "", quantity: 1, updatedAt: now,
  };
  const quote = {
    _id: "quote", quoteNumber: "QT0001", organizationName: "Organization", status: "Draft", quoteDate: "2026-10-07",
    totalZar: 100, lineCount: 1, taxRatePercent: 15, ownerName: "Seller", createdByUserId: "seller",
    updatedByUserId: "seller", createdAt: now, updatedAt: now, reviewStatus: "approved",
    revision: 1, approvedRevision: 1, sourceDealId: "deal",
  };
  const tables = {
    users: [
      { _id: "seller", fullName: "Seller", profileKey: "sales_only", status: "active" },
      { _id: "manager", fullName: "Manager", profileKey: "sales_manager", status: "active" },
      { _id: "admin", fullName: "Admin", profileKey: "admin", status: "active" },
    ],
    crm_deals: [deal],
    crm_leads: [],
    crm_quotes: [quote],
    crm_quote_items: [
      { _id: "item", quoteId: "quote", productId: "product", productName: "Workbook", quantity: 2, unitPriceZar: 50, lineTotalZar: 100 },
      ...(twoItems
        ? [{ _id: "item-2", quoteId: "quote", productId: "atlas", productName: "Atlas", quantity: 3, unitPriceZar: 10, lineTotalZar: 30 }]
        : []),
    ],
    crm_products: [
      { _id: "product", name: "Workbook", priceZar: 50, stockMode: "Tracked", stockQuantity },
      { _id: "atlas", name: "Atlas", priceZar: 10, stockMode: "Tracked", stockQuantity: 5 },
    ],
    crm_invoices: [],
    crm_invoice_items: [],
    crm_delivery_notes: [],
    crm_delivery_note_items: [],
    document_number_sequences: [],
    audit_events: [],
    workspace_settings: [{ _id: "settings", timeZone: "Africa/Johannesburg" }],
    crm_demos: [],
    crm_deal_activity_entries: [],
    crm_lead_activity_entries: [],
    crm_forecast_email_activities: [],
  };
  const all = () => Object.values(tables).flat();
  const db = {
    normalizeId(_table, id) { return id; },
    async get(id) { const row = all().find((r) => r._id === id); return row ? structuredClone(row) : null; },
    async patch(id, data) { const row = all().find((r) => r._id === id); assert.ok(row, id); Object.assign(row, data); },
    async delete(id) { for (const rows of Object.values(tables)) { const i = rows.findIndex((r) => r._id === id); if (i >= 0) rows.splice(i, 1); } },
    async insert(table, data) { tables[table] ??= []; const id = `${table}-${tables[table].length}`; tables[table].push({ _id: id, ...data }); return id; },
    query(table) {
      const conditions = [];
      const rows = () => structuredClone((tables[table] ?? []).filter((r) => conditions.every(([k, v]) => r[k] === v)));
      return {
        withIndex(_name, fn) { const index = { eq(key, value) { conditions.push([key, value]); return index; } }; if (fn) fn(index); return this; },
        order() { return this; },
        async collect() { return rows(); },
        async take(n) { return rows().slice(0, n); },
        async first() { return rows()[0] ?? null; },
        async unique() { return rows()[0] ?? null; },
      };
    },
  };
  const session = { userId: "seller" };
  // Scheduled jobs (approval emails) are recorded instead of run.
  const jobs = [];
  const scheduler = {
    async runAfter(delay, reference, args) {
      jobs.push({ delay, name: getFunctionName(reference), args });
      return `job-${jobs.length}`;
    },
  };
  const ctx = { db, scheduler, auth: { async getUserIdentity() { return { subject: session.userId }; } } };
  return {
    ctx, tables, session, jobs, quote: tables.crm_quotes[0], deal,
    product: tables.crm_products[0], atlas: tables.crm_products[1],
  };
}

const approvalEmails = (jobs) =>
  jobs.filter((job) => job.name === "approvalEmailActions:send").map((job) => job.args);

test("a salesperson's Convert to invoice is only a request; nothing is invoiced or deducted", async () => {
  const { ctx, tables, quote, deal, product, jobs } = fixture();
  assert.deepEqual(await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" }), { status: "requested", invoiceId: null });
  // The managers are emailed about the request, from the salesperson.
  const [requestEmail] = approvalEmails(jobs);
  assert.equal(requestEmail.event, "conversion_requested");
  assert.deepEqual(requestEmail.quoteIds, ["quote"]);
  assert.equal(requestEmail.actorUserId, "seller");
  assert.equal(requestEmail.recipientUserId, undefined);
  assert.equal(quote.conversionStatus, "pending");
  assert.equal(quote.conversionRequestedByUserId, "seller");
  assert.equal(tables.crm_invoices.length, 0);
  assert.equal(product.stockQuantity, 10);
  assert.equal(deal.probability, 50);
  // A pending request locks edits, archive and deletion.
  await assert.rejects(() => h.setQuotesArchived._handler(ctx, { quoteIds: ["quote"], archived: true }), /waiting for invoice approval/);
  // Salespeople cannot approve their own request.
  await assert.rejects(() => h.approveQuoteConversions._handler(ctx, { quoteIds: ["quote"] }), /Sales Manager/);
});

test("manager approval creates an unpaid Approved invoice for the salesperson and moves the deal to 80%", async () => {
  const { ctx, tables, session, quote, deal, product, jobs } = fixture();
  await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  session.userId = "manager";
  const result = await h.approveQuoteConversions._handler(ctx, { quoteIds: ["quote", "quote"] });
  assert.equal(result.approved, 1);
  const invoice = tables.crm_invoices[0];
  assert.equal(invoice.status, "Approved");
  assert.equal(invoice.paidAt, undefined);
  assert.equal(invoice.createdByUserId, "seller");
  assert.equal(quote.convertedInvoiceId, invoice._id);
  assert.equal(quote.conversionStatus, undefined);
  assert.equal(deal.probability, 80);
  assert.equal(product.stockQuantity, 10);
  assert.equal(tables.crm_delivery_notes.length, 0);
  // Re-approving is skipped, not duplicated.
  assert.deepEqual((await h.approveQuoteConversions._handler(ctx, { quoteIds: ["quote"] })).approved, 0);
  assert.equal(tables.crm_invoices.length, 1);
  // The requester is emailed once about the approval.
  const approved = approvalEmails(jobs).filter((email) => email.event === "conversion_approved");
  assert.equal(approved.length, 1);
  assert.equal(approved[0].recipientUserId, "seller");
  assert.equal(approved[0].actorUserId, "manager");
  // The requester is notified and sees the invoice in their workspace.
  session.userId = "seller";
  const notifications = await h.listQuoteNotifications._handler(ctx, {});
  assert.ok(notifications.some((n) => n.kind === "conversion_approved"));
  const workspace = await h.getWorkspace._handler(ctx, {});
  assert.equal(workspace.invoices[0].status, "Approved");
});

test("returning a request keeps the quote and tells the salesperson why", async () => {
  const { ctx, tables, session, quote, jobs } = fixture();
  await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  session.userId = "manager";
  assert.ok((await h.listQuoteNotifications._handler(ctx, {})).some((n) => n.kind === "conversion_requested"));
  assert.equal((await h.getConversionQueue._handler(ctx, {})).length, 1);
  await assert.rejects(() => h.returnQuoteConversion._handler(ctx, { quoteId: "quote", note: " " }), /required|Return note/);
  await h.returnQuoteConversion._handler(ctx, { quoteId: "quote", note: "Waiting for the PO" });
  assert.equal(quote.conversionStatus, "returned");
  assert.equal(quote.conversionNote, "Waiting for the PO");
  assert.equal(tables.crm_invoices.length, 0);
  // The salesperson is emailed the note.
  const returned = approvalEmails(jobs).find((email) => email.event === "conversion_returned");
  assert.equal(returned.recipientUserId, "seller");
  assert.equal(returned.note, "Waiting for the PO");
  session.userId = "seller";
  assert.ok((await h.listQuoteNotifications._handler(ctx, {})).some((n) => n.kind === "conversion_returned"));
  // The salesperson can ask again.
  await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  assert.equal(quote.conversionStatus, "pending");
});

test("only managers mark paid; paying records payment only, without a delivery note or stock change", async () => {
  const { ctx, tables, session, deal, product } = fixture();
  session.userId = "manager";
  const converted = await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  assert.equal(converted.status, "approved");
  assert.equal(deal.probability, 80);
  session.userId = "seller";
  await assert.rejects(() => h.markInvoicePaid._handler(ctx, { invoiceId: converted.invoiceId }), /Sales Manager/);
  await assert.rejects(() => h.markInvoicesPaid._handler(ctx, { invoiceIds: [converted.invoiceId] }), /Sales Manager/);
  session.userId = "manager";
  const paid = await h.markInvoicePaid._handler(ctx, { invoiceId: converted.invoiceId });
  assert.equal(paid.alreadyPaid, false);
  assert.equal(tables.crm_invoices[0].status, "Paid");
  assert.equal(tables.crm_delivery_notes.length, 0);
  assert.equal(product.stockQuantity, 10);
  assert.equal(deal.probability, 100);
  assert.equal(deal.status, "Closed Won");
  assert.deepEqual(await h.markInvoicesPaid._handler(ctx, { invoiceIds: [converted.invoiceId] }), { paid: 0, skipped: 1 });
});

async function paidInvoice(options) {
  const fx = fixture(options);
  fx.session.userId = "manager";
  const { invoiceId } = await h.convertQuoteToInvoice._handler(fx.ctx, { quoteId: "quote" });
  await h.markInvoicePaid._handler(fx.ctx, { invoiceId });
  return { ...fx, invoiceId };
}

test("unpaid invoices are proforma invoices; paid ones are invoices with shipping details", async () => {
  const fx = fixture();
  fx.session.userId = "manager";
  const { invoiceId } = await h.convertQuoteToInvoice._handler(fx.ctx, { quoteId: "quote" });
  assert.equal((await h.getInvoiceDocumentPreview._handler(fx.ctx, { invoiceId })).title, "Proforma Invoice");
  await assert.rejects(
    () => h.updateInvoiceShipping._handler(fx.ctx, { invoiceId, shipVia: "Courier", trackingNumber: "T1" }),
    /once a payment is recorded/,
  );
  await h.markInvoicePaid._handler(fx.ctx, { invoiceId });
  await assert.rejects(
    () => h.updateInvoiceShipping._handler(fx.ctx, { invoiceId, shipDate: "2026-02-30", shipVia: "", trackingNumber: "" }),
    /valid date/,
  );
  await h.updateInvoiceShipping._handler(fx.ctx, {
    invoiceId,
    shipDate: "2026-08-05",
    shipVia: " Courier ",
    trackingNumber: "ABC123",
  });
  const preview = await h.getInvoiceDocumentPreview._handler(fx.ctx, { invoiceId });
  assert.equal(preview.title, "Invoice");
  assert.equal(preview.invoiceDetails.shipDate, "2026-08-05");
  assert.equal(preview.invoiceDetails.shipVia, "Courier");
  assert.equal(preview.invoiceDetails.trackingNumber, "ABC123");
});

test("only a Sales Manager (not an Admin) generates and edits delivery notes or reverts and deletes invoices", async () => {
  const { ctx, session, invoiceId } = await paidInvoice();
  session.userId = "admin";
  await assert.rejects(() => h.generateDeliveryNote._handler(ctx, { invoiceId }), /Only a Sales Manager/);
  await assert.rejects(() => h.revertInvoice._handler(ctx, { invoiceId }), /Only a Sales Manager/);
  await assert.rejects(() => h.deleteInvoice._handler(ctx, { invoiceId }), /Only a Sales Manager/);
  await assert.rejects(() => h.revertInvoiceToQuote._handler(ctx, { invoiceId }), /Only a Sales Manager/);
  await assert.rejects(
    () => h.updateInvoiceShipping._handler(ctx, { invoiceId, shipVia: "x", trackingNumber: "" }),
    /Only a Sales Manager/,
  );
});

test("a delivery note deducts stock; unticking items returns it and re-ticking deducts it again", async () => {
  const { ctx, tables, invoiceId, product, atlas } = await paidInvoice({ twoItems: true });
  const note = await h.generateDeliveryNote._handler(ctx, { invoiceId });
  assert.equal(note.deductedUnits, 5);
  assert.equal(product.stockQuantity, 8);
  assert.equal(atlas.stockQuantity, 2);
  const [workbookLine, atlasLine] = tables.crm_invoice_items;
  // Partial delivery: only the workbook goes out.
  const partial = await h.updateDeliveryNoteItems._handler(ctx, {
    deliveryNoteId: note.id,
    items: [{ invoiceItemId: workbookLine._id, quantity: 2 }],
  });
  assert.deepEqual(partial, { lineCount: 1, removed: 1, added: 0, changed: 0, restoredUnits: 3, deductedUnits: 0 });
  assert.equal(atlas.stockQuantity, 5);
  assert.equal(tables.crm_delivery_note_items.length, 1);
  await assert.rejects(
    () => h.updateDeliveryNoteItems._handler(ctx, { deliveryNoteId: note.id, items: [] }),
    /at least one item/,
  );
  const editor = await h.getDeliveryNoteEditor._handler(ctx, { deliveryNoteId: note.id });
  assert.deepEqual(editor.lines.map((line) => line.onNote), [true, false]);
  // The rest is delivered later.
  await h.updateDeliveryNoteItems._handler(ctx, {
    deliveryNoteId: note.id,
    items: [
      { invoiceItemId: workbookLine._id, quantity: 2 },
      { invoiceItemId: atlasLine._id, quantity: 3 },
    ],
  });
  assert.equal(atlas.stockQuantity, 2);
  assert.equal(tables.crm_delivery_notes[0].lineCount, 2);
  // Partial quantity: only 1 of 3 atlases shipped now -> 2 back to stock; invoice untouched.
  const fewer = await h.updateDeliveryNoteItems._handler(ctx, {
    deliveryNoteId: note.id,
    items: [
      { invoiceItemId: workbookLine._id, quantity: 2 },
      { invoiceItemId: atlasLine._id, quantity: 1 },
    ],
  });
  assert.equal(fewer.restoredUnits, 2);
  assert.equal(atlas.stockQuantity, 4);
  assert.equal(tables.crm_delivery_note_items.find((item) => item.invoiceItemId === atlasLine._id).quantity, 1);
  assert.equal(tables.crm_invoice_items.find((item) => item._id === atlasLine._id).quantity, 3);
  // Back up to 3 deducts the difference; above invoiced or 0 is refused.
  const more = await h.updateDeliveryNoteItems._handler(ctx, {
    deliveryNoteId: note.id,
    items: [
      { invoiceItemId: workbookLine._id, quantity: 2 },
      { invoiceItemId: atlasLine._id, quantity: 3 },
    ],
  });
  assert.equal(more.deductedUnits, 2);
  assert.equal(atlas.stockQuantity, 2);
  for (const quantity of [4, 0, 1.5]) {
    await assert.rejects(
      () => h.updateDeliveryNoteItems._handler(ctx, {
        deliveryNoteId: note.id,
        items: [{ invoiceItemId: atlasLine._id, quantity }],
      }),
      /whole number from 1 to 3/,
    );
  }
});

test("generating a delivery note with too little stock changes nothing", async () => {
  const { ctx, tables, invoiceId, product } = await paidInvoice({ stockQuantity: 1 });
  await assert.rejects(() => h.generateDeliveryNote._handler(ctx, { invoiceId }), /Insufficient stock/);
  assert.equal(tables.crm_delivery_notes.length, 0);
  assert.equal(product.stockQuantity, 1);
});

test("reverting a paid invoice makes it proforma again, returns delivered stock, and puts the deal at 80%", async () => {
  const { ctx, tables, invoiceId, deal, product } = await paidInvoice();
  await h.updateInvoiceShipping._handler(ctx, { invoiceId, shipVia: "Courier", trackingNumber: "T1" });
  await h.generateDeliveryNote._handler(ctx, { invoiceId });
  assert.equal(product.stockQuantity, 8);
  const reverted = await h.revertInvoice._handler(ctx, { invoiceId });
  assert.equal(reverted.restoredUnits, 2);
  const invoice = tables.crm_invoices[0];
  assert.equal(invoice.status, "Approved");
  assert.equal(invoice.paidAt, undefined);
  assert.equal(invoice.shipVia, undefined);
  assert.equal(invoice.deliveryNoteId, undefined);
  assert.equal(tables.crm_delivery_notes.length, 0);
  assert.equal(tables.crm_delivery_note_items.length, 0);
  assert.equal(product.stockQuantity, 10);
  assert.equal(deal.probability, 80);
  assert.notEqual(deal.status, "Closed Won");
  await assert.rejects(() => h.revertInvoice._handler(ctx, { invoiceId }), /no payments to revert/);
});

test("deleting an invoice removes it, returns stock, re-opens the quote for conversion, and puts the deal at 50%", async () => {
  const { ctx, tables, invoiceId, deal, product, quote } = await paidInvoice();
  await h.generateDeliveryNote._handler(ctx, { invoiceId });
  const deleted = await h.deleteInvoice._handler(ctx, { invoiceId });
  assert.equal(deleted.restoredUnits, 2);
  assert.equal(tables.crm_invoices.length, 0);
  assert.equal(tables.crm_invoice_items.length, 0);
  assert.equal(tables.crm_delivery_notes.length, 0);
  assert.equal(product.stockQuantity, 10);
  assert.equal(quote.convertedInvoiceId, undefined);
  assert.equal(deal.probability, 50);
  // The approved quote can be converted again.
  const again = await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  assert.equal(again.status, "approved");
  assert.equal(deal.probability, 80);
});

test("reverting a proforma invoice to a quote re-opens the approved quote and puts the deal back at 50%", async () => {
  const { ctx, session, tables, deal, quote } = fixture();
  session.userId = "manager";
  const { invoiceId } = await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  assert.equal(deal.probability, 80);
  await h.revertInvoiceToQuote._handler(ctx, { invoiceId });
  assert.equal(tables.crm_invoices.length, 0);
  assert.equal(tables.crm_invoice_items.length, 0);
  assert.equal(quote.convertedInvoiceId, undefined);
  assert.equal(deal.probability, 50);
  assert.ok(tables.audit_events.some((event) => event.eventType === "invoice.reverted_to_quote"));
  const again = await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  assert.equal(again.status, "approved");
  assert.equal(deal.probability, 80);
});

test("a paid invoice cannot be reverted straight to a quote", async () => {
  const { ctx, tables, invoiceId } = await paidInvoice();
  await assert.rejects(() => h.revertInvoiceToQuote._handler(ctx, { invoiceId }), /Only an unpaid proforma/);
  assert.equal(tables.crm_invoices.length, 1);
});

test("quote review emails: submit tells managers, return and approve tell the salesperson with the note", async () => {
  const { ctx, session, quote, jobs } = fixture();
  Object.assign(quote, { reviewStatus: "draft", approvedRevision: undefined });
  await h.submitQuoteForReview._handler(ctx, { quoteId: "quote" });
  let emails = approvalEmails(jobs);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].event, "review_requested");
  assert.equal(emails[0].actorUserId, "seller");

  session.userId = "manager";
  await h.returnQuoteForChanges._handler(ctx, { quoteId: "quote", note: "Add the delivery fee" });
  emails = approvalEmails(jobs);
  assert.equal(emails[1].event, "changes_requested");
  assert.equal(emails[1].recipientUserId, "seller");
  assert.equal(emails[1].note, "Add the delivery fee");

  session.userId = "seller";
  await h.submitQuoteForReview._handler(ctx, { quoteId: "quote" });
  session.userId = "manager";
  await h.approveQuoteReview._handler(ctx, { quoteId: "quote", note: "Good to send" });
  emails = approvalEmails(jobs);
  assert.deepEqual(emails.map((email) => email.event), [
    "review_requested",
    "changes_requested",
    "review_requested",
    "review_approved",
  ]);
  assert.equal(emails[3].recipientUserId, "seller");
  assert.equal(emails[3].note, "Good to send");
  // Every event has its own key, so retries never send twice but new events always send.
  assert.equal(new Set(emails.map((email) => `${email.event}:${email.eventKey}`)).size, 4);
});

test("a manager converting their own quote directly sends no approval email", async () => {
  const { ctx, session, jobs } = fixture();
  session.userId = "manager";
  const result = await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  assert.equal(result.status, "approved");
  assert.equal(approvalEmails(jobs).length, 0);
});

test("part payments keep a proforma invoice at 80% until the balance is paid", async () => {
  const fx = fixture();
  const { ctx, tables, session, deal } = fx;
  session.userId = "manager";
  const { invoiceId } = await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  const total = (await h.getInvoicePaymentSummary._handler(ctx, { invoiceId })).grandTotalZar;
  assert.equal(total, 115); // R 100 + 15% VAT
  session.userId = "seller";
  await assert.rejects(
    () => h.recordInvoicePayment._handler(ctx, { invoiceId, amountZar: 10, paymentDate: "2026-10-01" }),
    /Sales Manager/,
  );
  session.userId = "manager";
  await assert.rejects(
    () => h.recordInvoicePayment._handler(ctx, { invoiceId, amountZar: 200, paymentDate: "2026-10-01" }),
    /more than the balance/,
  );
  const part = await h.recordInvoicePayment._handler(ctx, { invoiceId, amountZar: 30, paymentDate: "2026-10-01", note: "Deposit" });
  assert.deepEqual(part, { status: "Partially Paid", paidZar: 30, balanceZar: 85 });
  assert.equal(tables.crm_invoices[0].status, "Partially Paid");
  assert.equal(deal.probability, 80);
  let preview = await h.getInvoiceDocumentPreview._handler(ctx, { invoiceId });
  assert.equal(preview.title, "Proforma Invoice");
  assert.equal(preview.invoiceDetails.paymentZar, 30);
  assert.equal(preview.invoiceDetails.balanceDueZar, 85);
  // Delivery notes and shipping already work on a partially paid invoice.
  const note = await h.generateDeliveryNote._handler(ctx, { invoiceId });
  assert.equal(note.alreadyGenerated, false);
  // Mark paid settles the remaining balance.
  await h.markInvoicePaid._handler(ctx, { invoiceId });
  const summary = await h.getInvoicePaymentSummary._handler(ctx, { invoiceId });
  assert.equal(summary.paidZar, 115);
  assert.equal(summary.balanceZar, 0);
  assert.deepEqual(summary.payments.map((payment) => payment.amountZar), [30, 85]);
  assert.equal(tables.crm_invoices[0].status, "Paid");
  assert.equal(deal.probability, 100);
  preview = await h.getInvoiceDocumentPreview._handler(ctx, { invoiceId });
  assert.equal(preview.title, "Invoice");
  assert.equal(preview.invoiceDetails.balanceDueZar, 0);
  // Reverting removes the payments: a clean proforma at 80%.
  await h.revertInvoice._handler(ctx, { invoiceId });
  assert.equal(tables.crm_invoice_payments.length, 0);
  assert.equal(tables.crm_invoices[0].status, "Approved");
  assert.equal(tables.crm_invoices[0].amountPaidZar, undefined);
  assert.equal(deal.probability, 80);
});

test("a payment equal to the balance pays the invoice in full", async () => {
  const { ctx, tables, session, deal } = fixture();
  session.userId = "manager";
  const { invoiceId } = await h.convertQuoteToInvoice._handler(ctx, { quoteId: "quote" });
  const result = await h.recordInvoicePayment._handler(ctx, { invoiceId, amountZar: 115, paymentDate: "2026-10-01" });
  assert.equal(result.status, "Paid");
  assert.equal(tables.crm_invoices[0].status, "Paid");
  assert.equal(deal.probability, 100);
  await assert.rejects(
    () => h.recordInvoicePayment._handler(ctx, { invoiceId, amountZar: 1, paymentDate: "2026-10-01" }),
    /already paid in full/,
  );
});

test("a manager can create a quote for a salesperson, who then owns and sees it", async () => {
  const { ctx, tables, session } = fixture();
  session.userId = "manager";
  const { id } = await h.createQuote._handler(ctx, {
    organizationName: "Other Organization",
    allocation: { kind: "user", userId: "seller" },
    items: [{ productId: "product", quantity: 1 }],
  });
  const created = tables.crm_quotes.find((row) => row._id === id);
  assert.equal(created.ownerName, "Seller");
  assert.equal(created.createdByUserId, "seller");
  assert.equal(created.salesChannel, undefined);
  assert.equal(created.reviewStatus, "approved");
  // A salesperson's allocation request is ignored: they always own their own quote.
  session.userId = "seller";
  const own = await h.createQuote._handler(ctx, {
    organizationName: "Own Organization",
    allocation: { kind: "webshop" },
    items: [{ productId: "product", quantity: 1 }],
  });
  const ownQuote = tables.crm_quotes.find((row) => row._id === own.id);
  assert.equal(ownQuote.ownerName, "Seller");
  assert.equal(ownQuote.salesChannel, undefined);
});

test("a Web Shop quote converts to a Web Shop invoice", async () => {
  const { ctx, tables, session } = fixture();
  session.userId = "admin";
  const { id } = await h.createQuote._handler(ctx, {
    organizationName: "Webshop Customer",
    allocation: { kind: "webshop" },
    items: [{ productId: "product", quantity: 1 }],
  });
  const created = tables.crm_quotes.find((row) => row._id === id);
  assert.equal(created.ownerName, "Web Shop");
  assert.equal(created.salesChannel, "webshop");
  assert.equal(created.createdByUserId, "admin");
  session.userId = "manager";
  await h.convertQuoteToInvoice._handler(ctx, { quoteId: id });
  const invoice = tables.crm_invoices.find((row) => row.sourceQuoteId === id);
  assert.ok(invoice);
  assert.equal(invoice.ownerName, "Web Shop");
  assert.equal(invoice.salesChannel, "webshop");
});

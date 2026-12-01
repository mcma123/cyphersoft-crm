import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// Exercise the actual React preview and both production PDF generators.
const bundle = await build({
  stdin: {
    contents: `
      export { createQuoteDocumentPdf } from './src/features/quotes/ui/quote-document-pdf';
      export { QuoteDocumentPreview } from './src/features/quotes/ui/quote-document-preview';
      export { createEmailDocumentPdf } from './convex/quoteDocumentPdf';
      export { getQuoteShipTo } from './convex/quoteShipping.lib';
      export { applyQuoteDocumentPolicy } from './convex/quoteDocumentPolicy.lib';
      export { createElement } from 'react';
      export { renderToStaticMarkup } from 'react-dom/server';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  packages: "external",
  loader: { ".png": "dataurl" },
  logLevel: "silent",
});
const loaded = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url), loaded, loaded.exports,
);
const { createQuoteDocumentPdf, createEmailDocumentPdf, QuoteDocumentPreview,
  applyQuoteDocumentPolicy, getQuoteShipTo, createElement, renderToStaticMarkup } = loaded.exports;

// Identity and banking come from the document payload (filled from the live Company Profile when
// the server builds it); the blank branch is left out.
const bankingLines = ["Name: Acme Learning", "Bank: First Bank", "Account Number: 123456789", "Terms: 7 Days from Invoice"];
// 1x1 PNG standing in for an uploaded company logo.
const LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function fixture(kind, count = 1) {
  return {
    kind, title: kind === "quote" ? "Quote" : "Invoice",
    number: kind === "quote" ? "QT0001" : "IN0001",
    status: kind === "quote" ? "Draft" : "Paid", date: "2026-10-06",
    organizationName: "Test Organization", ownerName: "Test User", website: "https://example.com",
    billTo: { name: "Test Organization", contactName: null, website: null, city: null },
    from: { companyName: "Acme Learning", representative: "Test User", website: "https://example.com" },
    payment: { accountName: "Acme Learning", bankName: "First Bank", branchName: "", accountNumber: "123456789", reference: "Reference" },
    items: Array.from({ length: count }, (_, i) => ({ id: String(i), productName: `Product ${i + 1}`, quantity: 1, unitPriceZar: 100, lineTotalZar: 100 })),
    adjustments: [], totalZar: count * 115,
    invoiceDetails: {
      terms: "Before delivery", dueDate: "2026-10-06", taxRate: 0.15,
      lineSubtotalZar: count * 100, discountTotalZar: 0, subtotalZar: count * 100,
      taxZar: count * 15, shippingZar: 0, grandTotalZar: count * 115,
      paymentZar: 0, balanceDueZar: count * 115,
      companyAddressLines: ["1 Example Street", "Sandton, Johannesburg", "Gauteng 2196"],
      companyPhone: "011 000 0000", companyEmail: "accounts@acme.example",
      vatNumber: "4000000000", bankingTerms: "7 Days from Invoice",
    },
  };
}

for (const kind of ["quote", "invoice"]) {
  test(`${kind} preview prints the document's company identity and retains its final banking section`, () => {
    const html = renderToStaticMarkup(createElement(QuoteDocumentPreview, { document: fixture(kind, 60) }));
    assert.ok(html.includes("ACME LEARNING"));
    assert.ok(html.includes("VAT Registration No. 4000000000"));
    assert.ok(html.includes("Banking Details"));
    for (const line of bankingLines) assert.ok(html.includes(line), line);
    for (const absent of ["Branch:", "Cyphersoft", "CYPHERSOFT", "<img"]) assert.ok(!html.includes(absent), absent);
    assert.ok(html.includes("Product 60"));
    assert.ok(html.includes("min-h-[1056px]"));
  });

  for (const count of [1, 60]) {
    test(`${kind} browser and email PDFs agree with ${count} items`, async () => {
      const document = fixture(kind, count);
      const outputs = [
        new Uint8Array(createQuoteDocumentPdf(document).output("arraybuffer")),
        createEmailDocumentPdf(document),
      ];
      const extracted = [];
      for (const bytes of outputs) {
        const pdf = await getDocument({ data: bytes, useSystemFonts: true }).promise;
        if (count > 1) assert.ok(pdf.numPages > 1);
        const pages = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          const strings = content.items.filter(item => "str" in item);
          const text = strings.map(item => item.str).join("\n");
          assert.ok(text.includes("ACME LEARNING"), `heading on page ${i}`);
          pages.push(text);
          if (i === pdf.numPages) {
            for (const line of ["Banking Details", ...bankingLines]) {
              const item = strings.findLast(item => item.str === line);
              assert.ok(item, `final page: ${line}`);
              assert.ok(item.transform[5] > 0 && item.transform[5] < page.view[3], `visible: ${line}`);
            }
          }
        }
        const text = pages.join("\n");
        for (const absent of ["Branch:", "Cyphersoft", "CYPHERSOFT"]) assert.ok(!text.includes(absent), absent);
        extracted.push(text);
        await pdf.destroy();
      }
      assert.equal(extracted[0], extracted[1]);
    });
  }
}

test("the policy keeps the document's own identity and falls back only for a blank name, without mutating source data", () => {
  const document = fixture("quote");
  document.from.companyName = "";
  document.payment = { bankName: "", branchName: "", accountNumber: "", reference: "QT0001" };
  const normalized = applyQuoteDocumentPolicy(document);
  assert.equal(normalized.from.companyName, "CYPHERSOFT");
  assert.equal(normalized.payment.accountName, undefined);
  assert.equal(normalized.payment.accountNumber, "");
  assert.equal(normalized.invoiceDetails.bankingTerms, "7 Days from Invoice");
  assert.equal(document.from.companyName, "");
  assert.equal(normalized.from.representative, document.from.representative);
  assert.equal(normalized.invoiceDetails.terms, "Before delivery");
  const deliveryNote = { ...document, kind: "deliveryNote" };
  assert.equal(applyQuoteDocumentPolicy(deliveryNote), deliveryNote);
});


test("shipping follows the opportunity's specific lead and reads its current address", async () => {
  const records = {
    deal: { sourceLeadId: "lead" },
    lead: { streetAddress: " 12 Organization Road \r\n Rosebank \n ", state: " Gauteng " },
  };
  const reads = [];
  const ctx = { db: { get: async id => { reads.push(id); return records[id] ?? null; }, query: () => ({ collect: async () => [] }) } };
  assert.deepEqual(await getQuoteShipTo(ctx, "deal", "Test Organization"), {
    name: "Test Organization", addressLines: ["12 Organization Road", "Rosebank", "Gauteng"],
  });
  assert.deepEqual(reads, ["deal", "lead"]);
  records.lead.streetAddress = "44 Updated Road";
  assert.deepEqual((await getQuoteShipTo(ctx, "deal", "Test Organization")).addressLines, ["44 Updated Road", "Gauteng"]);
  records.lead = {};
  assert.deepEqual((await getQuoteShipTo(ctx, "deal", "Test Organization")).addressLines, []);
  delete records.lead;
  assert.equal(await getQuoteShipTo(ctx, "deal", "Test Organization"), undefined);
  assert.equal(await getQuoteShipTo(ctx, "missing-deal", "Test Organization"), undefined);
  assert.equal(await getQuoteShipTo(ctx, undefined, "Test Organization"), undefined);
});

for (const kind of ["quote", "invoice"]) {
  test(`${kind} shipping is separate from billing in previews and both PDFs`, async () => {
    const document = fixture(kind);
    document.billTo.addressLines = ["Billing Address Only"];
    document.shipTo = { name: "Test Organization", addressLines: ["12 Organization Road", "Rosebank", "Gauteng", "2196"] };
    const html = renderToStaticMarkup(createElement(QuoteDocumentPreview, { document }));
    const shipSection = html.split("SHIP TO")[1].split("QUOTE")[0].split("INVOICE")[0];
    assert.ok(shipSection.includes("12 Organization Road"));
    assert.ok(!shipSection.includes("Billing Address Only"));
    for (const bytes of [new Uint8Array(createQuoteDocumentPdf(document).output("arraybuffer")), createEmailDocumentPdf(document)]) {
      const pdf = await getDocument({ data: bytes, useSystemFonts: true }).promise;
      const page = await pdf.getPage(1);
      const items = (await page.getTextContent()).items.filter(item => "str" in item);
      assert.ok(items.some(item => item.str === "Billing Address Only" && item.transform[4] === 18));
      for (const line of document.shipTo.addressLines) {
        assert.ok(items.some(item => item.str === line && item.transform[4] === 234), line);
        assert.ok(!items.some(item => item.str === line && item.transform[4] === 18), line);
      }
      const tableDate = items.find(item => item.str === "DATE" && item.transform[4] === 22);
      const lastAddress = items.find(item => item.str === "2196");
      assert.ok(tableDate.transform[5] < lastAddress.transform[5], "table follows complete shipping address");
      await pdf.destroy();
    }
    document.shipTo.addressLines = [];
    const emptyHtml = renderToStaticMarkup(createElement(QuoteDocumentPreview, { document }));
    assert.ok(!emptyHtml.split("SHIP TO")[1].includes("Billing Address Only"));
    delete document.shipTo;
    const fallbackHtml = renderToStaticMarkup(createElement(QuoteDocumentPreview, { document }));
    assert.ok(fallbackHtml.split("SHIP TO")[1].includes("Billing Address Only"));
  });
}


test("older documents resolve one organization or company lead and track address edits", async () => {
  const leads = [{ _id: "lead-a", company: " Test  Organization ", streetAddress: "12 Organization Road", state: "Gauteng", organizationId: "organization-a" }];
  const ctx = { db: {
    get: async id => id === "standalone-deal" ? {} : null,
    query: () => ({
      collect: async () => leads,
      withIndex: (index, filter) => {
        let organizationId;
        filter({ eq: (field, value) => { organizationId = value; } });
        return { collect: async () => leads.filter(l => l.organizationId === organizationId) };
      },
    }),
  } };
  for (const dealId of [undefined, "standalone-deal"]) {
    assert.deepEqual((await getQuoteShipTo(ctx, dealId, "test organization")).addressLines, ["12 Organization Road", "Gauteng"]);
  }
  assert.ok(await getQuoteShipTo(ctx, undefined, "Different display name", "organization-a"));
  leads[0].streetAddress = "44 New Road";
  assert.deepEqual((await getQuoteShipTo(ctx, undefined, "TEST ORGANIZATION")).addressLines, ["44 New Road", "Gauteng"]);
  leads[0].streetAddress = "";
  leads[0].state = "";
  assert.deepEqual((await getQuoteShipTo(ctx, undefined, "Test Organization")).addressLines, []);
  leads.push({ _id: "lead-b", company: "Test Organization", streetAddress: "Wrong Address", organizationId: "organization-a" });
  assert.equal(await getQuoteShipTo(ctx, undefined, "Test Organization"), undefined);
  assert.equal(await getQuoteShipTo(ctx, undefined, "Test Organization", "organization-a"), undefined);
  assert.equal(await getQuoteShipTo(ctx, undefined, "Unknown Organization"), undefined);
});

test("proforma invoices are titled so, and paid invoices show Ship via and Tracking in every output", async () => {
  const proforma = { ...fixture("invoice"), title: "Proforma Invoice", status: "Approved" };
  const proformaHtml = renderToStaticMarkup(createElement(QuoteDocumentPreview, { document: proforma }));
  assert.ok(proformaHtml.includes("Proforma Invoice"));
  assert.ok(!proformaHtml.includes("SHIP VIA"));

  const paid = fixture("invoice");
  paid.invoiceDetails = {
    ...paid.invoiceDetails,
    shipDate: "2026-08-05",
    shipVia: "Courier Guy",
    trackingNumber: "ABC123",
    paymentZar: 40,
    balanceDueZar: 75,
  };
  const html = renderToStaticMarkup(createElement(QuoteDocumentPreview, { document: paid }));
  for (const text of ["SHIP DATE", "SHIP VIA", "Courier Guy", "TRACKING#", "ABC123"]) assert.ok(html.includes(text), text);

  const extracted = [];
  for (const bytes of [
    new Uint8Array(createQuoteDocumentPdf(paid).output("arraybuffer")),
    createEmailDocumentPdf(paid),
    new Uint8Array(createQuoteDocumentPdf(proforma).output("arraybuffer")),
  ]) {
    const pdf = await getDocument({ data: bytes, useSystemFonts: true }).promise;
    const page = await pdf.getPage(1);
    extracted.push((await page.getTextContent()).items.map((item) => item.str).join("\n"));
    await pdf.destroy();
  }
  for (const text of ["SHIP DATE", "SHIP VIA", "Courier Guy", "TRACKING#", "ABC123"]) assert.ok(extracted[0].includes(text), text);
  assert.equal(extracted[0], extracted[1]);
  assert.ok(extracted[2].includes("Proforma Invoice"));
});

const LONG_ADDRESS = "Unit 5, The Very Long Business Park Name, 1234 Extremely Long Industrial Avenue Extension, Kempton Park East";

for (const kind of ["quote", "invoice", "deliveryNote"]) {
  test(`${kind} long Bill To / Ship To addresses wrap inside their columns in both PDFs`, async () => {
    const document = fixture(kind === "deliveryNote" ? "invoice" : kind);
    document.billTo.addressLines = [LONG_ADDRESS, "Gauteng"];
    document.shipTo = { name: "Test Organization", addressLines: [LONG_ADDRESS, "Gauteng"] };
    if (kind === "deliveryNote") {
      document.kind = "deliveryNote";
      document.title = "Delivery Note";
      document.number = "DN0001";
      const { companyAddressLines, companyPhone, companyEmail, vatNumber } = document.invoiceDetails;
      document.deliveryDetails = { companyAddressLines, companyPhone, companyEmail, vatNumber, invoiceNumber: "IN0001", deliveryDate: "2026-10-06" };
      delete document.invoiceDetails;
    }
    const texts = [];
    for (const bytes of [new Uint8Array(createQuoteDocumentPdf(document).output("arraybuffer")), createEmailDocumentPdf(document)]) {
      const pdf = await getDocument({ data: bytes, useSystemFonts: true }).promise;
      const page = await pdf.getPage(1);
      const items = (await page.getTextContent()).items.filter(item => "str" in item && item.str.trim());
      const header = items.filter(item => item.transform[5] < 792 - 205 && item.transform[5] > 792 - 300);
      for (const item of header.filter(item => item.transform[4] === 18)) {
        assert.ok(item.transform[4] + item.width < 234, `Bill To overflows: "${item.str}"`);
      }
      for (const item of header.filter(item => item.transform[4] === 234)) {
        assert.ok(item.transform[4] + item.width < 450, `Ship To overflows: "${item.str}"`);
      }
      const lastAddress = items.findLast(item => item.str === "Gauteng" && item.transform[4] === 18);
      const tableDate = items.find(item => item.str === "DATE" && item.transform[4] === 22);
      assert.ok(lastAddress && tableDate && tableDate.transform[5] < lastAddress.transform[5], "table starts below the address");
      texts.push(items.map(item => item.str).join("\n"));
      await pdf.destroy();
    }
    assert.equal(texts[0], texts[1]);
  });
}

/** Whether the PDF embeds an image (the company logo). */
function hasImage(bytes) {
  return Buffer.from(bytes).toString("latin1").includes("/Subtype /Image");
}

for (const kind of ["quote", "invoice", "deliveryNote"]) {
  test(`${kind} prints the uploaded logo in the preview and both PDFs, and no image without one`, () => {
    const document = fixture(kind === "deliveryNote" ? "invoice" : kind);
    if (kind === "deliveryNote") {
      document.kind = "deliveryNote";
      document.title = "Delivery Note";
      const { companyAddressLines, companyPhone, companyEmail, vatNumber } = document.invoiceDetails;
      document.deliveryDetails = { companyAddressLines, companyPhone, companyEmail, vatNumber, invoiceNumber: "IN0001", deliveryDate: "2026-10-06" };
      delete document.invoiceDetails;
    }
    document.logoUrl = "https://files.example/logo.png";
    const html = renderToStaticMarkup(createElement(QuoteDocumentPreview, { document }));
    assert.ok(html.includes('src="https://files.example/logo.png"'), "preview shows the logo");
    assert.ok(hasImage(createQuoteDocumentPdf(document, { logoDataUri: LOGO }).output("arraybuffer")));
    assert.ok(hasImage(createEmailDocumentPdf(document, { logoDataUri: LOGO })));
    assert.equal(hasImage(createQuoteDocumentPdf(document).output("arraybuffer")), false);
    assert.equal(hasImage(createEmailDocumentPdf(document, { logoDataUri: null })), false);
  });
}

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// The real statement maths and the shared (download + email) PDF renderer.
const bundle = await build({
  stdin: {
    contents: `
      export { buildCustomerStatement, statementFilename } from './convex/customerStatement.lib';
      export { createCustomerStatementPdfBytes } from './convex/customerStatementPdf';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  packages: "external",
  logLevel: "silent",
});
const loaded = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url), loaded, loaded.exports,
);
const { buildCustomerStatement, statementFilename, createCustomerStatementPdfBytes } = loaded.exports;

function invoice(id, invoiceNumber, invoiceDate, status, grandTotalZar, paidAt = null) {
  return { id, invoiceNumber, invoiceDate, status, grandTotalZar, paidAt };
}

// November 2026 for one organization: older proforma partly paid, a legacy QuickBooks invoice paid in full
// without payment rows, a new invoice part-paid in the month, a cancelled one, and one after the range.
function november() {
  return buildCustomerStatement({
    invoices: [
      invoice("a", "IN0001", "2026-09-15", "Approved", 1000),
      invoice("b", "QB0900", "2026-08-01", "Paid", 500, "2026-08-10T10:00:00.000Z"),
      invoice("c", "IN0002", "2026-11-10", "Partially Paid", 2500),
      invoice("d", "IN0003", "2026-11-12", "Cancelled", 999),
      invoice("e", "IN0004", "2026-12-05", "Approved", 700),
      invoice("f", "IN0005", "2026-11-14", "Draft", 300),
    ],
    paymentsByInvoice: new Map([
      ["a", [{ amountZar: 400, paymentDate: "2026-10-05" }, { amountZar: 100, paymentDate: "2026-12-02" }]],
      ["c", [{ amountZar: 2000, paymentDate: "2026-11-20", note: "EFT" }]],
    ]),
    fromDate: "2026-11-01",
    toDate: "2026-11-30",
  });
}

test("statement starts from the balance owed before the range and runs a balance through it", () => {
  const statement = november();
  assert.equal(statement.balanceForwardDate, "2026-10-31");
  // 500 - 500 (legacy paid) + 1000 - 400 = 600 owed on 1 November.
  assert.equal(statement.openingBalanceZar, 600);
  assert.deepEqual(
    statement.rows.map((row) => [row.date, row.description, row.amountZar, row.balanceZar]),
    [
      ["2026-11-10", "Invoice No.IN0002", 2500, 3100],
      ["2026-11-20", "Payment - IN0002 (EFT)", -2000, 1100],
    ],
  );
  assert.equal(statement.closingBalanceZar, 1100);
});

test("cancelled, draft and later invoices and payments after the end date are left out", () => {
  const text = JSON.stringify(november().rows);
  for (const excluded of ["IN0003", "IN0004", "IN0005"]) assert.ok(!text.includes(excluded), excluded);
  assert.ok(!november().rows.some((row) => row.date > "2026-11-30"));
});

test("ageing puts each invoice's unpaid amount in its bucket and adds up to the amount due", () => {
  const { ageing, closingBalanceZar } = november();
  // IN0001: 600 unpaid, 76 days old at 30 Nov. IN0002: 500 unpaid, 20 days old.
  assert.deepEqual(ageing, { currentZar: 0, days1To30Zar: 500, days31To60Zar: 0, days61To90Zar: 600, days90PlusZar: 0 });
  const sum = Object.values(ageing).reduce((total, value) => total + value, 0);
  assert.equal(Math.round(sum * 100) / 100, closingBalanceZar);
});

test("an invoice and its payment on the same day list the invoice first", () => {
  const statement = buildCustomerStatement({
    invoices: [invoice("a", "IN0010", "2026-11-05", "Paid", 250.5)],
    paymentsByInvoice: new Map([["a", [{ amountZar: 250.5, paymentDate: "2026-11-05" }]]]),
    fromDate: "2026-11-01",
    toDate: "2026-11-30",
  });
  assert.deepEqual(statement.rows.map((row) => row.balanceZar), [250.5, 0]);
  assert.equal(statement.rows[0].description, "Invoice No.IN0010");
  assert.equal(statement.closingBalanceZar, 0);
  assert.equal(statement.ageing.currentZar + statement.ageing.days1To30Zar, 0);
});

function document(statement, overrides = {}) {
  return {
    ...statement,
    statementNumber: "ST0001",
    statementDate: statement.toDate,
    // The company block comes from the live Company Profile (statementCompany in quotes.ts).
    company: {
      name: "Acme Learning",
      legalName: "Acme Learning (Pty) Ltd",
      addressLines: ["1 Main Road", "Durban"],
      phone: "031 000 0000",
      email: "accounts@acme.example",
      vatNumber: "",
      registrationNumber: "",
      logoUrl: null,
    },
    customer: { name: "Cliffview Primary Organization", contactName: "Miss L Pieterse", addressLines: ["12 Organization Road", "Gauteng"] },
    ...overrides,
  };
}

async function pdfPages(bytes) {
  const pdf = await getDocument({ data: bytes, useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    pages.push((await page.getTextContent()).items.filter((item) => "str" in item && item.str.trim()));
  }
  await pdf.destroy();
  return pages;
}

test("statement PDF follows the company statement layout", async () => {
  const [page] = await pdfPages(createCustomerStatementPdfBytes(document(november())));
  const text = page.map((item) => item.str);
  for (const expected of [
    "Acme Learning", "Acme Learning (Pty) Ltd", "1 Main Road", "Durban", "031 000 0000", "accounts@acme.example",
    "Statement", "TO", "Miss L Pieterse", "Cliffview Primary Organization",
    "STATEMENT NO.", "ST0001", "DATE", "30/11/2026", "TOTAL DUE", "ZAR 1,100.00", "ENCLOSED",
    "DESCRIPTION", "AMOUNT", "BALANCE", "31/10/2026", "Balance Forward", "600.00",
    "Invoice No.IN0002", "2,500.00", "3,100.00", "-2,000.00", "1,100.00",
    "Current", "1-30 Days", "31-60 Days", "61-90 Days", "90+ Days", "Past Due", "Amount",
  ]) {
    assert.ok(text.includes(expected), expected);
  }
  // Balance Forward sits above the month's rows, which sit above the ageing footer.
  const y = (str) => page.find((item) => item.str === str).transform[5];
  assert.ok(y("Balance Forward") > y("Invoice No.IN0002"));
  assert.ok(y("Invoice No.IN0002") > y("90+ Days"));
  // A blank VAT number prints no VAT line, and no other company's name appears.
  assert.ok(!text.some((str) => /VAT Registration|Cyphersoft/.test(str)));
  assert.equal(statementFilename(document(november())), "statement-st0001-cliffview-primary-organization.pdf");
});

test("a long customer name or address wraps inside the TO block", async () => {
  const long = "Reddam House Bedfordview a Division of Inspired Organizations (Pty) Ltd Extremely Long Campus Name";
  const [page] = await pdfPages(
    createCustomerStatementPdfBytes(document(november(), {
      customer: { name: long, contactName: null, addressLines: [`Unit 5, ${long}, Kempton Park East`] },
    })),
  );
  const toBlock = page.filter((item) => item.transform[4] === 46 && item.transform[5] < 792 - 205 && item.transform[5] > 792 - 330);
  assert.ok(toBlock.length >= 3, "wrapped onto several lines");
  for (const item of toBlock) assert.ok(item.transform[4] + item.width < 330, `TO overflows: ${item.str}`);
});

test("a long statement continues on more pages with the ageing footer once, on the last page", async () => {
  const invoices = Array.from({ length: 60 }, (_, i) =>
    invoice(String(i), `IN${String(i + 1).padStart(4, "0")}`, `2026-11-${String((i % 28) + 1).padStart(2, "0")}`, "Approved", 100),
  );
  const statement = buildCustomerStatement({ invoices, paymentsByInvoice: new Map(), fromDate: "2026-11-01", toDate: "2026-11-30" });
  assert.equal(statement.closingBalanceZar, 6000);
  const pages = await pdfPages(createCustomerStatementPdfBytes(document(statement)));
  assert.ok(pages.length > 1);
  const footerPages = pages.map((page) => page.some((item) => item.str === "90+ Days"));
  assert.deepEqual(footerPages, pages.map((_, i) => i === pages.length - 1));
  const rows = pages.flat().filter((item) => /^Invoice No\.IN\d{4}$/.test(item.str));
  assert.equal(rows.length, 60);
});

test("the statement PDF prints the uploaded logo only when one is given", () => {
  const LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const hasImage = (bytes) => Buffer.from(bytes).toString("latin1").includes("/Subtype /Image");
  assert.ok(hasImage(createCustomerStatementPdfBytes(document(november()), { logoDataUri: LOGO })));
  assert.equal(hasImage(createCustomerStatementPdfBytes(document(november()))), false);
});

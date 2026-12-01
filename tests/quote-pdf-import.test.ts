import assert from "node:assert/strict";
import test from "node:test";
import {
  parseLegacyQuotePdfTokens,
  type PdfTextToken,
} from "../src/features/quotes/application/legacy-quote-pdf.ts";
import {
  legacyProductAliasSku,
  legacyProductSkuSeed,
  legacyOrganizationNameScore,
  normalizeLegacyImportKey,
} from "../convex/quoteImport.lib.ts";

function token(text: string, x: number, y: number, page = 1): PdfTextToken {
  return { text, x, y, page };
}

function quoteTokens(options?: { includesTax?: boolean; title?: string }) {
  const includesTax = options?.includesTax ?? false;
  const title = options?.title ?? "Quote";
  return [
    token(title, 440, 700),
    token(`${title} 1895`, 440, 680),
    token("DATE", 440, 660),
    token("17/09/2026", 510, 660),
    token("ADDRESS", 20, 600),
    token("Kloof Senior Primary Organization", 20, 570),
    token("42 Old Main Road", 20, 550),
    token("DESCRIPTION", 90, 500),
    token("QTY", 415, 500),
    token("RATE", 470, 500),
    token("AMOUNT", 535, 500),
    token("Cubroid coding kit", 100, 460),
    token("2", 420, 460),
    token(includesTax ? "115.00" : "100.00", 470, 460),
    token(includesTax ? "230.00" : "200.00", 540, 460),
    token("SUBTOTAL", 300, 420),
    token("200.00", 540, 420),
    token(includesTax ? "INCLUDES TAX" : "TAX", 300, 400),
    token("30.00", 540, 400),
    token("VAT @ 15%", 200, 380),
    token("ZAR 230.00", 500, 350),
  ];
}

test("parses an approved quote and preserves its legacy identity", () => {
  const result = parseLegacyQuotePdfTokens(quoteTokens(), "Kloof Quote 1895.pdf");

  assert.equal(result.legacyQuoteNumber, "1895");
  assert.equal(result.quoteDate, "2026-09-17");
  assert.equal(result.suggestedOrganizationName, "Kloof Senior Primary Organization");
  assert.equal(result.contactName, "");
  assert.equal(result.taxZar, 30);
  assert.equal(result.grandTotalZar, 230);
  assert.deepEqual(result.items, [
    {
      sourceDescription: "Cubroid coding kit",
      quantity: 2,
      unitPriceZar: 100,
      lineTotalZar: 200,
    },
  ]);
});

test("normalizes tax-inclusive PDF rates to tax-exclusive catalog prices", () => {
  const result = parseLegacyQuotePdfTokens(
    quoteTokens({ includesTax: true }),
    "Inclusive Quote 1895.pdf",
  );

  assert.equal(result.pricesIncludeTax, true);
  assert.equal(result.subtotalZar, 200);
  assert.equal(result.items[0]?.unitPriceZar, 100);
  assert.equal(result.items[0]?.lineTotalZar, 200);
});

test("rejects invoice documents even when they contain a quote reference", () => {
  assert.throws(
    () => parseLegacyQuotePdfTokens(quoteTokens({ title: "Invoice" }), "Invoice 1895.pdf"),
    /invoices and pro-formas are excluded/i,
  );
});

test("detects an organization when a contact appears first in the address block", () => {
  const tokens = quoteTokens().filter(
    (entry) => entry.text !== "Kloof Senior Primary Organization" && entry.text !== "42 Old Main Road",
  );
  tokens.push(token("Robynne Thornton", 20, 570));
  tokens.push(token("Kloof Junior Primary Organization", 20, 550));

  const result = parseLegacyQuotePdfTokens(tokens, "Kloof Quote 1895.pdf");

  assert.equal(result.suggestedOrganizationName, "Kloof Junior Primary Organization");
  assert.equal(result.contactName, "Robynne Thornton");
});

test("automatic import matching normalizes organization names and known product aliases", () => {
  assert.equal(normalizeLegacyImportKey("St. John's Pre-prep"), "stjohnspreprep");
  assert.equal(legacyOrganizationNameScore("St Johns Pre-prep", "St. John's Pre-prep"), 1);
  assert.ok(
    legacyOrganizationNameScore("Kloof Senior Primary", "Kloof Junior Primary") < 0.8,
    "different organizations must not be merged by a weak partial match",
  );
  assert.equal(legacyProductAliasSku("Payroll Suite – Annual Licence"), "PAY-SUITE-ANL");
  assert.equal(legacyProductAliasSku("Cloud Backup 1TB"), "BKP-CLOUD-1TB");
  assert.equal(legacyProductAliasSku("Premium Support Plan"), "SUP-PREM-12M");
  assert.equal(legacyProductAliasSku("Onboarding Workshop"), "SVC-ONB-HALF");
  assert.equal(
    legacyProductSkuSeed("Mission Guide ages 4-7"),
    legacyProductSkuSeed("Mission Guide ages 4-7"),
  );
});

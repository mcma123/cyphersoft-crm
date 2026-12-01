import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { parseSpreadsheetRows } from "../src/components/spreadsheet-import.ts";
import { leadImportAcceptedHeaders } from "../src/features/leads/application/lead-spreadsheet.ts";

test("detects a lead header row below workbook title rows", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ["Cyphersoft — Organization CRM"],
      ["Pipeline tracker | Updated weekly"],
      ["Organization Name", "Contact ", "Role", "Phone", "Email", "Status", "Deal Value (R)"],
      [
        "La Salle College",
        "Martin Jooste",
        "Deputy",
        "011 472 3524",
        "m@example.org",
        "Hot",
        71299.14,
      ],
    ]),
    "Pipeline",
  );

  const parsed = parseSpreadsheetRows(workbook, {
    acceptedHeaders: leadImportAcceptedHeaders,
    minimumHeaderMatches: 2,
  });

  assert.equal(parsed.sheetName, "Pipeline");
  assert.equal(parsed.headerRowNumber, 3);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0]["Organization Name"], "La Salle College");
});

test("selects one strongest matching worksheet and preserves row-one templates", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ["Next Action", "Status"],
      ["Call", "Warm"],
    ]),
    "Dashboard",
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ["Organization Name", "Contact", "Phone", "Email", "Status"],
      ["Example Organization", "Sam Nkosi", "0123456789", "sam@example.org", "Cold"],
    ]),
    "Pipeline",
  );

  const parsed = parseSpreadsheetRows(workbook, {
    acceptedHeaders: leadImportAcceptedHeaders,
    minimumHeaderMatches: 2,
  });

  assert.equal(parsed.sheetName, "Pipeline");
  assert.equal(parsed.headerRowNumber, 1);
  assert.equal(parsed.rows.length, 1);
});

test("rejects workbooks without enough recognizable headers", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([["Report title"], ["Unrelated value"]]),
    "Sheet1",
  );

  assert.throws(
    () =>
      parseSpreadsheetRows(workbook, {
        acceptedHeaders: leadImportAcceptedHeaders,
        minimumHeaderMatches: 2,
      }),
    /Could not find a recognizable header row/,
  );
});

test("supports the legacy first-sheet parser fallback for generic imports", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([["Legacy Alias"], ["Example value"]]),
    "Sheet1",
  );

  const parsed = parseSpreadsheetRows(workbook, {
    acceptedHeaders: ["Expected Header"],
    fallbackToFirstSheet: true,
  });

  assert.equal(parsed.headerRowNumber, 1);
  assert.equal(parsed.rows[0]["Legacy Alias"], "Example value");
});

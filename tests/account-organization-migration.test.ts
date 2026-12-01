import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import {
  accountExportColumns,
  buildAccountExportRows,
} from "../src/features/accounts/application/account-spreadsheet.ts";
import {
  deduplicateOrganizationImportRows,
  mapOrganizationImportRow,
  organizationImportAcceptedHeaders,
} from "../src/features/organizations/application/organization-spreadsheet.ts";
import { parseSpreadsheetRows } from "../src/components/spreadsheet-import.ts";

const account = {
  id: "account-1",
  name: "Greenwood Organization",
  contactName: "Jane Doe",
  dealsCount: 4,
  openDeals: 2,
  touchpoints: 8,
  lastContactAt: "2026-09-20",
  totalValueZar: 125000,
  ownerName: "Mike",
  industry: "Education",
  city: "Johannesburg",
  website: "https://greenwood.example",
  employeeBand: "50-200",
  notes: "Migration note",
};

test("account export rows map losslessly into the organization import contract", () => {
  const [exported] = buildAccountExportRows([account]);
  const mapped = mapOrganizationImportRow(exported);

  assert.equal(mapped.name, account.name);
  assert.equal(mapped.contactName, account.contactName);
  assert.equal(mapped.dealsCount, account.dealsCount);
  assert.equal(mapped.openDeals, account.openDeals);
  assert.equal(mapped.touchpoints, account.touchpoints);
  assert.equal(mapped.lastContactAt, account.lastContactAt);
  assert.equal(mapped.totalValueZar, account.totalValueZar);
  assert.equal(mapped.ownerName, account.ownerName);
  assert.equal(mapped.industry, account.industry);
  assert.equal(mapped.city, account.city);
  assert.equal(mapped.location, account.city);
  assert.equal(mapped.website, account.website);
  assert.equal(mapped.employeeBand, account.employeeBand);
  assert.equal(mapped.notes, account.notes);
});

test("CSV and Excel header detection accepts the account migration shape", () => {
  const worksheet = XLSX.utils.json_to_sheet(buildAccountExportRows([account]), {
    header: [...accountExportColumns],
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Accounts");

  const parsed = parseSpreadsheetRows(workbook, {
    acceptedHeaders: organizationImportAcceptedHeaders,
    minimumHeaderMatches: 2,
  });

  assert.equal(parsed.sheetName, "Accounts");
  assert.equal(parsed.matchedHeaderCount, accountExportColumns.length);
  assert.equal(mapOrganizationImportRow(parsed.rows[0]).name, account.name);
});

test("plain organization headings are supported", () => {
  const mapped = mapOrganizationImportRow({
    name: "Legacy Holdings",
    type: "Private company",
    status: "Engaged",
    location: "Sandton",
    region: "Gauteng",
    employeeCount: 850,
    owner: "Julie",
  });

  assert.equal(mapped.name, "Legacy Holdings");
  assert.equal(mapped.type, "Private company");
  assert.equal(mapped.location, "Sandton");
  assert.equal(mapped.region, "Gauteng");
  assert.equal(mapped.employeeCount, 850);
  assert.equal(mapped.ownerName, "Julie");
});

test("duplicate account rows are removed across the complete import file", () => {
  const first = mapOrganizationImportRow(buildAccountExportRows([account])[0]);
  const duplicateByWebsite = { ...first, name: "Greenwood Academy" };
  const unique = { ...first, name: "Second Organization", website: "second.example" };

  const result = deduplicateOrganizationImportRows([first, duplicateByWebsite, unique]);

  assert.equal(result.duplicates, 1);
  assert.deepEqual(
    result.rows.map((row) => row.name),
    ["Greenwood Organization", "Second Organization"],
  );
});

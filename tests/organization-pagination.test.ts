import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_ORGANIZATION_PAGE_SIZE,
  ORGANIZATION_PAGE_SIZE_OPTIONS,
  parseOrganizationPageSize,
} from "../src/features/organizations/application/organization-pagination.ts";

test("defaults organization pagination to 100 records", () => {
  assert.equal(DEFAULT_ORGANIZATION_PAGE_SIZE, 100);
});

test("accepts only the supported organization page sizes", () => {
  assert.deepEqual(ORGANIZATION_PAGE_SIZE_OPTIONS, [30, 50, 100]);
  assert.equal(parseOrganizationPageSize("30"), 30);
  assert.equal(parseOrganizationPageSize("50"), 50);
  assert.equal(parseOrganizationPageSize("100"), 100);
  assert.equal(parseOrganizationPageSize("75"), 100);
  assert.equal(parseOrganizationPageSize("invalid"), 100);
});

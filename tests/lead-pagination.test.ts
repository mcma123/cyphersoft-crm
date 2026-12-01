import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_LEAD_PAGE_SIZE,
  LEAD_PAGE_SIZE_OPTIONS,
  parseLeadPageSize,
} from "../src/features/leads/application/lead-pagination.ts";

test("defaults lead pagination to 100 records", () => {
  assert.equal(DEFAULT_LEAD_PAGE_SIZE, 100);
});

test("accepts only the supported lead page sizes", () => {
  assert.deepEqual(LEAD_PAGE_SIZE_OPTIONS, [30, 50, 100]);
  assert.equal(parseLeadPageSize("30"), 30);
  assert.equal(parseLeadPageSize("50"), 50);
  assert.equal(parseLeadPageSize("100"), 100);
  assert.equal(parseLeadPageSize("75"), 100);
  assert.equal(parseLeadPageSize("invalid"), 100);
});

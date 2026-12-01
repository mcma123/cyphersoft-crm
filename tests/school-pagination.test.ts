import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SCHOOL_PAGE_SIZE,
  SCHOOL_PAGE_SIZE_OPTIONS,
  parseSchoolPageSize,
} from "../src/features/schools/application/school-pagination.ts";

test("defaults school pagination to 100 records", () => {
  assert.equal(DEFAULT_SCHOOL_PAGE_SIZE, 100);
});

test("accepts only the supported school page sizes", () => {
  assert.deepEqual(SCHOOL_PAGE_SIZE_OPTIONS, [30, 50, 100]);
  assert.equal(parseSchoolPageSize("30"), 30);
  assert.equal(parseSchoolPageSize("50"), 50);
  assert.equal(parseSchoolPageSize("100"), 100);
  assert.equal(parseSchoolPageSize("75"), 100);
  assert.equal(parseSchoolPageSize("invalid"), 100);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  createDefaultSchoolViewConfiguration,
  normalizeSchoolViewConfiguration,
  schoolViewArchiveScope,
  schoolViewFilter,
  withSchoolViewArchiveScope,
  withSchoolViewFilter,
} from "../src/features/schools/application/school-views.ts";

test("default School view is the active, unfiltered 100-row workspace", () => {
  const defaults = createDefaultSchoolViewConfiguration();
  assert.deepEqual(defaults.filters, []);
  assert.equal(defaults.searchText, "");
  assert.equal(defaults.pageSize, 100);
  assert.equal(schoolViewArchiveScope(defaults), "active");
  assert.equal(schoolViewFilter(defaults, "region"), "all");
});

test("normalize keeps known School filters once (Region may repeat) and drops unknown, blank, or 'all' values", () => {
  const normalized = normalizeSchoolViewConfiguration({
    filters: [
      { column: "region", value: " Gauteng " },
      { column: "region", value: "Western Cape" },
      { column: "region", value: "gauteng" },
      { column: "type", value: "Public" },
      { column: "status", value: "all" },
      { column: "ownerName", value: "  " },
      { column: "colour", value: "red" },
      { column: "type", value: "Private" },
    ],
    searchText: "  sunrise ",
    pageSize: 77,
    options: { archiveScope: "archived", other: "x" },
  });
  // Several regions are kept (a school in any matches); the same region twice and a second Type are dropped.
  assert.deepEqual(normalized.filters, [
    { column: "region", value: "Gauteng" },
    { column: "region", value: "Western Cape" },
    { column: "type", value: "Public" },
  ]);
  assert.equal(normalized.searchText, "  sunrise ", "search is kept as typed");
  assert.equal(normalized.pageSize, 100, "invalid page sizes fall back to the default");
  assert.deepEqual(normalized.options, { archiveScope: "archived" });
  assert.equal(normalizeSchoolViewConfiguration({ pageSize: 30 }).pageSize, 30);
  assert.equal(normalizeSchoolViewConfiguration(null).pageSize, 100);
});

test("filter and scope helpers set, replace, and clear values without mutating input", () => {
  const base = createDefaultSchoolViewConfiguration();
  const withRegion = withSchoolViewFilter(base, "region", "Gauteng");
  assert.equal(schoolViewFilter(withRegion, "region"), "Gauteng");
  assert.deepEqual(base.filters, []);
  const replaced = withSchoolViewFilter(withRegion, "region", "Limpopo");
  assert.deepEqual(replaced.filters, [{ column: "region", value: "Limpopo" }]);
  assert.deepEqual(withSchoolViewFilter(replaced, "region", "all").filters, []);
  const archived = withSchoolViewArchiveScope(base, "archived");
  assert.equal(schoolViewArchiveScope(archived), "archived");
  assert.equal(schoolViewArchiveScope(base), "active");
});

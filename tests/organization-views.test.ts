import assert from "node:assert/strict";
import test from "node:test";
import {
  createDefaultOrganizationViewConfiguration,
  normalizeOrganizationViewConfiguration,
  organizationViewArchiveScope,
  organizationViewFilter,
  withOrganizationViewArchiveScope,
  withOrganizationViewFilter,
} from "../src/features/organizations/application/organization-views.ts";

test("default Organization view is the active, unfiltered 100-row workspace", () => {
  const defaults = createDefaultOrganizationViewConfiguration();
  assert.deepEqual(defaults.filters, []);
  assert.equal(defaults.searchText, "");
  assert.equal(defaults.pageSize, 100);
  assert.equal(organizationViewArchiveScope(defaults), "active");
  assert.equal(organizationViewFilter(defaults, "region"), "all");
});

test("normalize keeps known Organization filters once (Region may repeat) and drops unknown, blank, or 'all' values", () => {
  const normalized = normalizeOrganizationViewConfiguration({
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
  // Several regions are kept (an organization in any matches); the same region twice and a second Type are dropped.
  assert.deepEqual(normalized.filters, [
    { column: "region", value: "Gauteng" },
    { column: "region", value: "Western Cape" },
    { column: "type", value: "Public" },
  ]);
  assert.equal(normalized.searchText, "  sunrise ", "search is kept as typed");
  assert.equal(normalized.pageSize, 100, "invalid page sizes fall back to the default");
  assert.deepEqual(normalized.options, { archiveScope: "archived" });
  assert.equal(normalizeOrganizationViewConfiguration({ pageSize: 30 }).pageSize, 30);
  assert.equal(normalizeOrganizationViewConfiguration(null).pageSize, 100);
});

test("filter and scope helpers set, replace, and clear values without mutating input", () => {
  const base = createDefaultOrganizationViewConfiguration();
  const withRegion = withOrganizationViewFilter(base, "region", "Gauteng");
  assert.equal(organizationViewFilter(withRegion, "region"), "Gauteng");
  assert.deepEqual(base.filters, []);
  const replaced = withOrganizationViewFilter(withRegion, "region", "Limpopo");
  assert.deepEqual(replaced.filters, [{ column: "region", value: "Limpopo" }]);
  assert.deepEqual(withOrganizationViewFilter(replaced, "region", "all").filters, []);
  const archived = withOrganizationViewArchiveScope(base, "archived");
  assert.equal(organizationViewArchiveScope(archived), "archived");
  assert.equal(organizationViewArchiveScope(base), "active");
});

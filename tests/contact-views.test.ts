import assert from "node:assert/strict";
import test from "node:test";
import {
  contactViewCriteria,
  createDefaultContactViewConfiguration,
  normalizeContactViewConfiguration,
  withContactFilter,
} from "../src/features/contacts/application/contact-views.ts";

test("default contacts view is active, unfiltered, and unsearched", () => {
  const configuration = createDefaultContactViewConfiguration();
  assert.deepEqual(contactViewCriteria(configuration), {
    search: "",
    accountId: undefined,
    organizationId: undefined,
    contactRole: undefined,
    ownerName: undefined,
    region: undefined,
    archiveScope: "active",
  });
});

test("normalization keeps known filters once, drops 'all'/unknown/blank, and fixes the scope", () => {
  const configuration = normalizeContactViewConfiguration({
    filters: [
      { column: "organizationId", value: " s1 " },
      { column: "organizationId", value: "s2" },
      { column: "accountId", value: "all" },
      { column: "status", value: "x" },
      { column: "contactRole", value: "  " },
      { column: "ownerName", value: "Tubs" },
    ],
    searchText: "price",
    displayMode: "kanban",
    options: { archiveScope: "archived", other: "x" },
  });
  assert.deepEqual(configuration.filters, [
    { column: "organizationId", value: "s1" },
    { column: "ownerName", value: "Tubs" },
  ]);
  assert.equal(configuration.displayMode, "table");
  assert.deepEqual(configuration.options, { archiveScope: "archived" });
  assert.deepEqual(contactViewCriteria(configuration), {
    search: "price",
    accountId: undefined,
    organizationId: "s1",
    contactRole: undefined,
    ownerName: "Tubs",
    region: undefined,
    archiveScope: "archived",
  });
  assert.deepEqual(normalizeContactViewConfiguration({ options: { archiveScope: "bogus" } }).options, {
    archiveScope: "active",
  });
});

test("setting a filter replaces it and 'all' clears it", () => {
  let configuration = createDefaultContactViewConfiguration();
  configuration = withContactFilter(configuration, "accountId", "a1");
  configuration = withContactFilter(configuration, "accountId", "a2");
  assert.deepEqual(configuration.filters, [{ column: "accountId", value: "a2" }]);
  configuration = withContactFilter(configuration, "accountId", "all");
  assert.deepEqual(configuration.filters, []);
});

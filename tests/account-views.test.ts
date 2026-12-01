import assert from "node:assert/strict";
import test from "node:test";
import {
  allAccountViewColumns,
  createDefaultAccountViewConfiguration,
  normalizeAccountViewConfiguration,
} from "../src/features/accounts/application/account-views.ts";
import { sanitizeAccountFilters } from "../convex/accountFilters.lib.ts";
import { validateSavedViewConfiguration } from "../convex/savedViews.lib.ts";

test("default account view shows every column of all active accounts", () => {
  const view = createDefaultAccountViewConfiguration();
  assert.deepEqual(view.filters, []);
  assert.equal(view.searchText, "");
  assert.deepEqual(view.visibleColumns, allAccountViewColumns);
  assert.deepEqual(view.options, { archiveScope: "active" });
  assert.equal(validateSavedViewConfiguration(view).ok, true);
});

test("normalization keeps known unique filters, ordered columns, and archive scope", () => {
  const view = normalizeAccountViewConfiguration({
    filters: [
      { column: "ownerName", value: " Tubs " },
      { column: "ownerName", value: "Michael" },
      { column: "unknown", value: "x" },
      { column: "city", value: "  " },
      { column: "industry", value: "Education" },
    ],
    searchText: "organization",
    displayMode: "kanban",
    visibleColumns: ["city", "name", "notAColumn"],
    pageSize: 30,
    options: { archiveScope: "archived", other: "ignored" },
  });
  assert.deepEqual(view.filters, [
    { column: "ownerName", value: "Tubs" },
    { column: "industry", value: "Education" },
  ]);
  assert.equal(view.searchText, "organization");
  assert.equal(view.displayMode, "table");
  assert.deepEqual(view.visibleColumns, ["name", "city"]);
  assert.equal(view.pageSize, 100);
  assert.deepEqual(view.options, { archiveScope: "archived" });
});

test("empty or invalid input falls back to the defaults", () => {
  assert.deepEqual(normalizeAccountViewConfiguration(null), createDefaultAccountViewConfiguration());
  const view = normalizeAccountViewConfiguration({ visibleColumns: [], options: { archiveScope: "weird" } });
  assert.deepEqual(view.visibleColumns, allAccountViewColumns);
  assert.equal(view.options.archiveScope, "active");
});

test("server counts ignore saved filters that the accounts list would not accept", () => {
  assert.deepEqual(
    sanitizeAccountFilters([
      { column: "ownerName", value: " Tubs " },
      { column: "ownerName", value: "Again" },
      { column: "bogus", value: "x" },
      { column: "city", value: " " },
    ]),
    [{ column: "ownerName", value: "Tubs" }],
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  createDefaultDemoViewConfiguration,
  demoFilterValue,
  demoViewCriteria,
  normalizeDemoViewConfiguration,
  withDemoFilter,
} from "../src/features/demos/application/demo-views.ts";

test("demo views default to Upcoming with no filters", () => {
  const configuration = createDefaultDemoViewConfiguration();
  assert.equal(configuration.displayMode, "upcoming");
  assert.deepEqual(demoViewCriteria(configuration), {});
  assert.equal(demoFilterValue(configuration, "status"), "all");
});

test("normalization keeps only known, non-empty, unique demo filters", () => {
  const configuration = normalizeDemoViewConfiguration({
    filters: [
      { column: "status", value: " Scheduled " },
      { column: "status", value: "Completed" },
      { column: "unknown", value: "x" },
      { column: "type", value: "all" },
      { column: "salespersonName", value: "Tubs" },
    ],
    searchText: "sunrise",
    displayMode: "list",
  });
  assert.deepEqual(configuration.filters, [
    { column: "status", value: "Scheduled" },
    { column: "salespersonName", value: "Tubs" },
  ]);
  assert.equal(configuration.displayMode, "list");
  assert.deepEqual(demoViewCriteria(configuration), {
    search: "sunrise",
    status: "Scheduled",
    salespersonName: "Tubs",
  });
  assert.equal(normalizeDemoViewConfiguration({ displayMode: "kanban" }).displayMode, "upcoming");
  assert.equal(normalizeDemoViewConfiguration({ displayMode: "board" }).displayMode, "board");
});

test("setting a filter replaces it and 'all' clears it", () => {
  let configuration = createDefaultDemoViewConfiguration();
  configuration = withDemoFilter(configuration, "status", "Scheduled");
  configuration = withDemoFilter(configuration, "status", "Completed");
  assert.deepEqual(configuration.filters, [{ column: "status", value: "Completed" }]);
  configuration = withDemoFilter(configuration, "status", "all");
  assert.deepEqual(configuration.filters, []);
});

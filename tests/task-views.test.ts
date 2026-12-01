import assert from "node:assert/strict";
import test from "node:test";
import {
  createDefaultTaskViewConfiguration,
  normalizeTaskViewConfiguration,
  taskViewFilter,
  withTaskViewFilter,
} from "../src/features/tasks/application/task-views.ts";

test("default task view is My active tasks on Kanban with no filters", () => {
  const view = createDefaultTaskViewConfiguration();
  assert.equal(view.displayMode, "kanban");
  assert.deepEqual(view.options, { scope: "mine", archiveScope: "active" });
  assert.deepEqual(view.filters, []);
  assert.equal(taskViewFilter(view, "status"), "all");
});

test("normalization keeps known filters with valid values and drops the rest", () => {
  const view = normalizeTaskViewConfiguration({
    filters: [
      { column: "status", value: "Overdue" },
      { column: "status", value: "Done" },
      { column: "priority", value: "Extreme" },
      { column: "ownerName", value: "  Tubs " },
      { column: "colour", value: "red" },
      { column: "type", value: "Call" },
    ],
    searchText: "price",
    displayMode: "table",
    options: { scope: "everyone", archiveScope: "archived" },
  });
  assert.deepEqual(view.filters, [
    { column: "status", value: "Overdue" },
    { column: "ownerName", value: "Tubs" },
    { column: "type", value: "Call" },
  ]);
  assert.equal(view.displayMode, "kanban");
  assert.deepEqual(view.options, { scope: "mine", archiveScope: "archived" });
  assert.equal(view.searchText, "price");
});

test("filters can be set and cleared", () => {
  let view = withTaskViewFilter(createDefaultTaskViewConfiguration(), "priority", "High");
  assert.equal(taskViewFilter(view, "priority"), "High");
  view = withTaskViewFilter(view, "priority", "Urgent");
  assert.deepEqual(view.filters, [{ column: "priority", value: "Urgent" }]);
  view = withTaskViewFilter(view, "priority", "all");
  assert.deepEqual(view.filters, []);
});

test("a task view keeps a Tag filter as a free value, like the owner", () => {
  const view = withTaskViewFilter(createDefaultTaskViewConfiguration(), "tag", "Week 43");
  assert.equal(taskViewFilter(view, "tag"), "Week 43");
  const normalized = normalizeTaskViewConfiguration({
    ...view,
    filters: [{ column: "tag", value: " Week 43 " }, { column: "status", value: "Not a status" }],
  });
  assert.deepEqual(normalized.filters, [{ column: "tag", value: "Week 43" }]);
  assert.equal(taskViewFilter(withTaskViewFilter(view, "tag", "all"), "tag"), "all");
});

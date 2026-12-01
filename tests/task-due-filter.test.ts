import assert from "node:assert/strict";
import test from "node:test";
import {
  matchesTaskDueFilter,
  taskDueBucket,
  parseTaskDueFilter,
  taskDueFilterLabel,
  taskDueRangeValue,
} from "../convex/taskDueFilter.lib.ts";
import {
  createDefaultTaskViewConfiguration,
  normalizeTaskViewConfiguration,
  withTaskViewFilter,
} from "../src/features/tasks/application/task-views.ts";

// Monday 2 Nov 2026 in the workspace time zone.
const today = "2026-11-02";
const task = (dueDate: string | null, isOverdue = false) => ({ dueDate, isOverdue });
const matches = (value: string, dueDate: string | null, isOverdue = false) =>
  matchesTaskDueFilter(task(dueDate, isOverdue), parseTaskDueFilter(value), today);

test("quick options use workspace-local days", () => {
  assert.equal(matches("today", "2026-11-02"), true);
  assert.equal(matches("today", "2026-11-03"), false);
  assert.equal(matches("tomorrow", "2026-11-03"), true);
  // Next 7 days = tomorrow to a week from today (Due today is its own card and column).
  assert.equal(matches("next_7_days", "2026-11-02"), false);
  assert.equal(matches("next_7_days", "2026-11-03"), true);
  assert.equal(matches("next_7_days", "2026-11-09"), true);
  assert.equal(matches("next_7_days", "2026-11-10"), false);
  assert.equal(matches("none", null), true);
  assert.equal(matches("none", "2026-11-02"), false);
});

test("This week is Monday to Sunday", () => {
  assert.equal(matches("this_week", "2026-11-02"), true);
  assert.equal(matches("this_week", "2026-11-08"), true);
  assert.equal(matches("this_week", "2026-11-09"), false);
  assert.equal(matches("this_week", "2026-11-01"), false);
  // From a Sunday the week still starts on the Monday before.
  assert.equal(
    matchesTaskDueFilter(task("2026-11-02"), parseTaskDueFilter("this_week"), "2026-11-08"),
    true,
  );
});

test("Overdue follows the task's own overdue flag", () => {
  assert.equal(matches("overdue", "2026-10-30", true), true);
  assert.equal(matches("overdue", "2026-10-30", false), false);
});

test("custom ranges are inclusive and may be open on one side", () => {
  assert.equal(matches(taskDueRangeValue("2026-11-01", "2026-11-15"), "2026-11-15"), true);
  assert.equal(matches(taskDueRangeValue("2026-11-01", "2026-11-15"), "2026-11-16"), false);
  assert.equal(matches(taskDueRangeValue("2026-11-10", ""), "2026-12-25"), true);
  assert.equal(matches(taskDueRangeValue("", "2026-11-10"), "2026-11-11"), false);
  assert.equal(matches(taskDueRangeValue("2026-11-01", "2026-11-15"), null), false);
  // Reversed dates are read in order.
  assert.deepEqual(parseTaskDueFilter(taskDueRangeValue("2026-11-15", "2026-11-01")), {
    kind: "range",
    from: "2026-11-01",
    to: "2026-11-15",
  });
});

test("invalid values mean no filter", () => {
  assert.equal(parseTaskDueFilter("all"), null);
  assert.equal(parseTaskDueFilter("next_month"), null);
  assert.equal(parseTaskDueFilter("range::"), null);
  assert.equal(parseTaskDueFilter("range:2026-02-30:"), null);
  assert.equal(taskDueFilterLabel("next_7_days"), "Next 7 days");
  assert.equal(taskDueFilterLabel(taskDueRangeValue("2026-11-01", "")), "From 2026-11-01");
});

test("saved views keep a valid due filter and drop an invalid one", () => {
  const view = withTaskViewFilter(createDefaultTaskViewConfiguration(), "due", "today");
  assert.deepEqual(view.filters, [{ column: "due", value: "today" }]);
  const range = withTaskViewFilter(view, "due", taskDueRangeValue("2026-11-01", "2026-11-15"));
  assert.deepEqual(range.filters, [{ column: "due", value: "range:2026-11-01:2026-11-15" }]);
  assert.deepEqual(
    normalizeTaskViewConfiguration({ ...view, filters: [{ column: "due", value: "someday" }] }).filters,
    [],
  );
});

test("every open task is in exactly one board column", () => {
  assert.equal(taskDueBucket(task("2026-10-30", true), today), "overdue");
  assert.equal(taskDueBucket(task("2026-11-02"), today), "today");
  assert.equal(taskDueBucket(task("2026-11-03"), today), "next_7_days");
  assert.equal(taskDueBucket(task("2026-11-09"), today), "next_7_days");
  assert.equal(taskDueBucket(task("2026-11-10"), today), "later");
  assert.equal(taskDueBucket(task(null), today), "later");
  assert.equal(taskDueBucket({ ...task("2026-11-02"), status: "Done" }, today), "later");
});

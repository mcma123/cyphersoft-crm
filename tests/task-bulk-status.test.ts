import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFollowUpTaskTitle,
  isTaskOverdue,
  isValidTaskDueDate,
  uniqueTaskBatch,
  validateFollowUpDueDate,
} from "../convex/taskFollowUp.lib.ts";
import {
  buildFollowUpTaskTitle as buildClientFollowUpTitle,
  defaultFollowUpDueDate,
} from "../src/features/tasks/application/follow-up-task-defaults.ts";
import { updateTaskStatesInBatches } from "../src/features/tasks/application/bulk-task-state.ts";

test("overdue is derived from the due date and never applies to done tasks", () => {
  const today = "2026-10-08";
  assert.equal(isTaskOverdue({ status: "To Do", dueDate: "2026-10-07" }, today), true);
  assert.equal(isTaskOverdue({ status: "To Do", dueDate: "2026-10-08" }, today), false);
  assert.equal(isTaskOverdue({ status: "Waiting", dueDate: null }, today), false);
  assert.equal(isTaskOverdue({ status: "Done", dueDate: "2026-01-01" }, today), false);
  assert.equal(isTaskOverdue({ status: "Overdue", dueDate: "2026-12-01" }, today), true);
});

test("follow-up titles prefix once and match between client and backend", () => {
  for (const title of [
    "Send price list",
    "Follow up: Send price list",
    "  follow up: Call  ",
    "",
  ]) {
    assert.equal(buildClientFollowUpTitle(title), buildFollowUpTaskTitle(title));
  }
  assert.equal(buildFollowUpTaskTitle("Send price list"), "Follow up: Send price list");
  assert.equal(buildFollowUpTaskTitle("Follow up: Send price list"), "Follow up: Send price list");
  assert.equal(buildFollowUpTaskTitle("   "), "Follow up: task");
});

test("follow-up due dates default three days ahead and must be valid ISO dates", () => {
  assert.equal(defaultFollowUpDueDate(new Date(2026, 9, 30)), "2026-11-02");
  assert.equal(validateFollowUpDueDate(" 2026-11-02 ").error, null);
  assert.equal(validateFollowUpDueDate(" 2026-11-02 ").dueDate, "2026-11-02");
  assert.match(validateFollowUpDueDate("02/11/2026").error ?? "", /valid/);
  assert.match(validateFollowUpDueDate("").error ?? "", /valid/);
});

test("bulk task batches are de-duplicated, non-empty, and capped at 100", () => {
  assert.deepEqual(uniqueTaskBatch(["a", "a", "b"], "empty"), { ids: ["a", "b"], error: null });
  assert.equal(uniqueTaskBatch([], "empty").error, "empty");
  const ids = Array.from({ length: 101 }, (_, index) => `task-${index}`);
  assert.match(uniqueTaskBatch(ids, "empty").error ?? "", /100/);
});

test("client bulk updates send unique ids in batches of 100 and aggregate results", async () => {
  const ids = Array.from({ length: 205 }, (_, index) => `task-${index % 201}`);
  const batches: string[][] = [];
  const result = await updateTaskStatesInBatches(ids, { status: "Done" }, async (batch) => {
    batches.push(batch);
    return { changed: batch.length - 1, unchanged: 1, completedTaskIds: batch.slice(0, 1) };
  });

  assert.deepEqual(
    batches.map((batch) => batch.length),
    [100, 100, 1],
  );
  assert.deepEqual(result, {
    changed: 198,
    unchanged: 3,
    completedTaskIds: ["task-0", "task-100", "task-200"],
  });
});

test("bulk due dates must be ISO calendar dates", () => {
  assert.equal(isValidTaskDueDate("2026-10-15"), true);
  for (const value of ["", "15/10/2026", "2026-13-01", "2026-02-31", "2026-10-15T00:00:00Z", "soon"]) {
    assert.equal(isValidTaskDueDate(value), false, value);
  }
});

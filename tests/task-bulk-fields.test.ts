import assert from "node:assert/strict";
import test from "node:test";
import {
  CANONICAL_TASK_TYPES,
  TASK_BULK_PRIORITIES,
  TASK_BULK_STATUSES,
  TASK_BULK_UPDATE_FIELDS,
  TASK_BULK_UPDATE_LABELS,
  validateTaskBulkUpdate,
} from "../convex/taskBulkUpdate.lib.ts";
import {
  BulkOutcomes,
  combineBulkOutcomes,
  uniqueBulkFieldUpdates,
} from "../convex/bulkUpdate.lib.ts";
import { BULK_TASK_STATUSES, TASK_PRIORITIES, TASK_TYPES } from "../src/features/tasks/domain/task.ts";

test("task bulk updates allow owner, type, due date, status, and priority", () => {
  assert.deepEqual(validateTaskBulkUpdate("owner", " user-1 "), { ok: true, field: "owner", value: "user-1" });
  assert.equal(validateTaskBulkUpdate("owner", "  ").ok, false);
  assert.deepEqual(validateTaskBulkUpdate("type", "Call"), { ok: true, field: "type", value: "Call" });
  assert.equal(validateTaskBulkUpdate("type", "Lunch").ok, false);
  assert.deepEqual(validateTaskBulkUpdate("dueDate", "2026-10-20"), { ok: true, field: "dueDate", value: "2026-10-20" });
  for (const value of ["2026-02-31", "20/10/2026", ""]) assert.equal(validateTaskBulkUpdate("dueDate", value).ok, false);
  for (const field of ["title", "linkedEntityId", "completedAt"]) assert.equal(validateTaskBulkUpdate(field, "x").ok, false);
});

test("bulk status accepts canonical statuses except the derived Overdue", () => {
  assert.deepEqual(validateTaskBulkUpdate("status", " Done "), { ok: true, field: "status", value: "Done" });
  assert.deepEqual(validateTaskBulkUpdate("status", "In Progress"), { ok: true, field: "status", value: "In Progress" });
  for (const value of ["Overdue", "done", "", "Closed"]) assert.equal(validateTaskBulkUpdate("status", value).ok, false);
});

test("bulk priority accepts only canonical priorities", () => {
  assert.deepEqual(validateTaskBulkUpdate("priority", "Urgent"), { ok: true, field: "priority", value: "Urgent" });
  for (const value of ["Critical", "high", ""]) assert.equal(validateTaskBulkUpdate("priority", value).ok, false);
});

test("backend task lists match the client task lists", () => {
  assert.deepEqual([...CANONICAL_TASK_TYPES], [...TASK_TYPES]);
  assert.deepEqual([...TASK_BULK_STATUSES], [...BULK_TASK_STATUSES]);
  assert.deepEqual([...TASK_BULK_PRIORITIES], [...TASK_PRIORITIES]);
  for (const field of TASK_BULK_UPDATE_FIELDS) assert.ok(TASK_BULK_UPDATE_LABELS[field]);
});

test("multi-field task updates: unique fields, every value validated, records counted once", () => {
  const updates = [
    { field: "status", value: "Done" },
    { field: "priority", value: "High" },
    { field: "dueDate", value: "2026-10-20" },
  ];
  const requested = uniqueBulkFieldUpdates(updates);
  assert.equal(requested.error, null);
  assert.ok(requested.updates.every((update) => validateTaskBulkUpdate(update.field, update.value).ok));
  assert.ok(uniqueBulkFieldUpdates([...updates, { field: "status", value: "To Do" }]).error);
  assert.ok(uniqueBulkFieldUpdates([]).error);
  // An invalid value anywhere fails the whole request before anything is applied.
  assert.equal(
    [...updates, { field: "type", value: "Lunch" }].every((update) => validateTaskBulkUpdate(update.field, update.value).ok),
    false,
  );

  const status = new BulkOutcomes();
  status.mark("a", "changed");
  status.mark("b", "unchanged");
  status.mark("c", "skipped");
  const priority = new BulkOutcomes();
  priority.mark("a", "unchanged");
  priority.mark("b", "changed");
  priority.mark("c", "skipped");
  assert.deepEqual(combineBulkOutcomes(["a", "b", "c"], [status, priority]), { changed: 2, unchanged: 0, skipped: 1 });
});

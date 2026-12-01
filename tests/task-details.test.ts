import assert from "node:assert/strict";
import test from "node:test";
import { completionTimestampForStatus, validateTaskNote } from "../convex/taskDetails.lib.ts";
import { buildLeadTaskDefaults } from "../src/features/tasks/application/lead-task-defaults.ts";

test("task notes are trimmed and reject empty or oversized content", () => {
  assert.deepEqual(validateTaskNote("  Called the bursar.  "), {
    body: "Called the bursar.",
    error: null,
  });
  assert.equal(validateTaskNote("   ").error, "Note is required.");
  assert.match(validateTaskNote("x".repeat(10_001)).error ?? "", /10,000/);
});

test("completion timestamps are set for done tasks and cleared when reopened", () => {
  assert.equal(
    completionTimestampForStatus("Done", "", "2026-09-22T10:00:00.000Z"),
    "2026-09-22T10:00:00.000Z",
  );
  assert.equal(
    completionTimestampForStatus("Done", "2026-09-21T09:00:00.000Z", "later"),
    "2026-09-21T09:00:00.000Z",
  );
  assert.equal(completionTimestampForStatus("In Progress", "previous", "later"), "");
});

test("lead task defaults use a follow-up title, durable lead linkage, and creator-owned defaults", () => {
  assert.deepEqual(
    buildLeadTaskDefaults({
      id: "lead-1",
      name: "Nomvula Khoza",
      company: "Bishops",
      contactName: "Nomvula",
    }),
    {
      title: "Follow up with Nomvula Khoza",
      description: "",
      type: "Follow-up",
      status: "To Do",
      priority: "Medium",
      dueDate: "",
      contactName: "Nomvula",
      linkedEntityType: "lead",
      linkedEntityId: "lead-1",
      linkedEntityLabel: "Nomvula Khoza - Bishops",
    },
  );

  assert.equal(
    buildLeadTaskDefaults({ id: "lead-2", name: "", company: "Rosebank Primary" }).title,
    "Follow up with Rosebank Primary",
  );
});

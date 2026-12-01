import assert from "node:assert/strict";
import test from "node:test";
import {
  DEMO_BULK_STATUSES,
  DEMO_BULK_TYPES,
  DEMO_BULK_UPDATE_FIELDS,
  DEMO_BULK_UPDATE_LABELS,
  MAX_DEMO_NEXT_ACTION_LENGTH,
  validateDemoBulkUpdate,
} from "../convex/demoBulkUpdate.lib.ts";
import { BulkOutcomes, combineBulkOutcomes, uniqueBulkFieldUpdates } from "../convex/bulkUpdate.lib.ts";
import { DEMO_TYPES } from "../src/features/demos/domain/demo.ts";

test("demo bulk updates allow salesperson and side-effect-free statuses only", () => {
  assert.deepEqual(validateDemoBulkUpdate("salesperson", "user-1"), { ok: true, field: "salesperson", value: "user-1" });
  assert.equal(validateDemoBulkUpdate("salesperson", "").ok, false);
  for (const status of DEMO_BULK_STATUSES) assert.equal(validateDemoBulkUpdate("status", status).ok, true);
  for (const status of ["Completed", "Scheduled", "Rescheduled", "Bogus"]) {
    assert.equal(validateDemoBulkUpdate("status", status).ok, false, status);
  }
  for (const field of ["notes", "scheduledDate", "outcome"]) assert.equal(validateDemoBulkUpdate(field, "x").ok, false, field);
});

test("demo bulk type accepts only canonical demo types", () => {
  assert.deepEqual([...DEMO_BULK_TYPES], [...DEMO_TYPES]);
  for (const type of DEMO_BULK_TYPES) assert.deepEqual(validateDemoBulkUpdate("type", type), { ok: true, field: "type", value: type });
  for (const type of ["online", "Video", ""]) assert.equal(validateDemoBulkUpdate("type", type).ok, false, type);
});

test("demo bulk next action is single-line, bounded text and empty clears it", () => {
  assert.deepEqual(validateDemoBulkUpdate("nextAction", "  Send\nproposal  "), {
    ok: true,
    field: "nextAction",
    value: "Send proposal",
  });
  assert.deepEqual(validateDemoBulkUpdate("nextAction", "  "), { ok: true, field: "nextAction", value: "" });
  assert.equal(validateDemoBulkUpdate("nextAction", "x".repeat(MAX_DEMO_NEXT_ACTION_LENGTH)).ok, true);
  assert.equal(validateDemoBulkUpdate("nextAction", "x".repeat(MAX_DEMO_NEXT_ACTION_LENGTH + 1)).ok, false);
});

test("demo bulk follow-up date is a calendar date and empty clears it", () => {
  assert.deepEqual(validateDemoBulkUpdate("followUpDate", "2026-10-20"), { ok: true, field: "followUpDate", value: "2026-10-20" });
  assert.deepEqual(validateDemoBulkUpdate("followUpDate", ""), { ok: true, field: "followUpDate", value: "" });
  for (const value of ["2026-02-31", "20/10/2026", "tomorrow"]) assert.equal(validateDemoBulkUpdate("followUpDate", value).ok, false, value);
});

test("multi-field demo updates: unique fields, every value validated, records counted once", () => {
  for (const field of DEMO_BULK_UPDATE_FIELDS) assert.ok(DEMO_BULK_UPDATE_LABELS[field]);
  const updates = [
    { field: "type", value: "Onsite" },
    { field: "nextAction", value: "Call back" },
    { field: "followUpDate", value: "" },
  ];
  assert.equal(uniqueBulkFieldUpdates(updates).error, null);
  assert.ok(uniqueBulkFieldUpdates([...updates, { field: "type", value: "Phone" }]).error);
  assert.equal(
    [...updates, { field: "status", value: "Completed" }].every((update) => validateDemoBulkUpdate(update.field, update.value).ok),
    false,
  );

  const type = new BulkOutcomes();
  type.mark("a", "unchanged");
  type.mark("b", "skipped");
  const nextAction = new BulkOutcomes();
  nextAction.mark("a", "changed");
  nextAction.mark("b", "skipped");
  assert.deepEqual(combineBulkOutcomes(["a", "b"], [type, nextAction]), { changed: 1, unchanged: 0, skipped: 1 });
});

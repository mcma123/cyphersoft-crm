import assert from "node:assert/strict";
import test from "node:test";
import {
  BulkOutcomes,
  MAX_BULK_FIELD_UPDATES,
  bulkUpdateSummary,
  combineBulkOutcomes,
  runBulkUpdateInBatches,
  uniqueBulkFieldUpdates,
  uniqueBulkUpdateBatch,
} from "../convex/bulkUpdate.lib.ts";

test("bulk update batches are unique, non-empty, and capped", () => {
  assert.deepEqual(uniqueBulkUpdateBatch(["a", "a", "b"]), { ids: ["a", "b"], error: null });
  assert.match(uniqueBulkUpdateBatch([]).error ?? "", /at least one/);
  assert.match(uniqueBulkUpdateBatch(Array.from({ length: 101 }, (_, i) => `${i}`)).error ?? "", /100/);
});

test("client batching sends 100 unique ids per call and adds results", async () => {
  const calls: number[] = [];
  const ids = [...Array.from({ length: 230 }, (_, i) => `id-${i}`), "id-1"];
  const total = await runBulkUpdateInBatches(ids, async (batch) => {
    calls.push(batch.length);
    return { changed: batch.length - 1, unchanged: 1, skipped: 0 };
  });
  assert.deepEqual(calls, [100, 100, 30]);
  assert.deepEqual(total, { changed: 227, unchanged: 3, skipped: 0 });
  assert.equal(bulkUpdateSummary(total), "227 updated, 3 already had those values.");
  assert.equal(bulkUpdateSummary({ changed: 1, unchanged: 0, skipped: 2 }), "1 updated, 2 skipped (archived or not found).");
});

test("multi-field updates need 1 to 10 distinct columns", () => {
  assert.match(uniqueBulkFieldUpdates([]).error ?? "", /at least one/);
  const many = Array.from({ length: MAX_BULK_FIELD_UPDATES + 1 }, (_, i) => ({ field: `f${i}`, value: "x" }));
  assert.match(uniqueBulkFieldUpdates(many).error ?? "", /at most 10/);
  assert.match(
    uniqueBulkFieldUpdates([{ field: "status", value: "a" }, { field: "status", value: "b" }]).error ?? "",
    /once/,
  );
  assert.equal(uniqueBulkFieldUpdates([{ field: "status", value: "a" }, { field: "owner", value: "b" }]).error, null);
});

test("a record counts once across fields: changed beats skipped beats unchanged", () => {
  const status = new BulkOutcomes();
  const owner = new BulkOutcomes();
  status.mark("a", "changed");
  owner.mark("a", "unchanged");
  status.mark("b", "unchanged");
  owner.mark("b", "unchanged");
  status.mark("c", "skipped");
  owner.mark("c", "skipped");
  status.mark("d", "unchanged");
  owner.mark("d", "changed");
  assert.deepEqual(combineBulkOutcomes(["a", "b", "c", "d"], [status, owner]), {
    changed: 2,
    unchanged: 1,
    skipped: 1,
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import { canAssignSchools, isAssignableSchoolOwner } from "../convex/schoolOwnership.lib.ts";
import {
  SCHOOL_REASSIGNMENT_BATCH_SIZE,
  reassignSchoolsInBatches,
} from "../src/features/schools/application/school-reassignment.ts";

test("school editors can reassign schools", () => {
  for (const profile of ["sales_only", "sales_plus_development", "sales_manager", "admin"]) {
    assert.equal(canAssignSchools(profile), true);
  }
});

test("read-only and unknown profiles cannot reassign schools", () => {
  assert.equal(canAssignSchools("product_stock_manager"), false);
  assert.equal(canAssignSchools("unknown"), false);
});

test("only active school-enabled users are eligible owners", () => {
  assert.equal(isAssignableSchoolOwner({ profileKey: "sales_only", status: "active" }), true);
  assert.equal(isAssignableSchoolOwner({ profileKey: "sales_manager", status: "disabled" }), false);
  assert.equal(
    isAssignableSchoolOwner({ profileKey: "product_stock_manager", status: "active" }),
    false,
  );
});

test("deduplicates and batches school reassignment in groups of 100", async () => {
  const schoolIds = Array.from({ length: 205 }, (_, index) => `school-${index}`);
  schoolIds.push("school-0");
  const batches: string[][] = [];

  const result = await reassignSchoolsInBatches(
    schoolIds,
    "owner-1",
    async (batchSchoolIds, ownerUserId) => {
      assert.equal(ownerUserId, "owner-1");
      batches.push(batchSchoolIds);
      return { reassigned: batchSchoolIds.length - 1, unchanged: 1 };
    },
  );

  assert.deepEqual(
    batches.map((batch) => batch.length),
    [SCHOOL_REASSIGNMENT_BATCH_SIZE, SCHOOL_REASSIGNMENT_BATCH_SIZE, 5],
  );
  assert.equal(new Set(batches.flat()).size, 205);
  assert.deepEqual(result, { reassigned: 202, unchanged: 3 });
});

test("empty school reassignment is a no-op", async () => {
  let calls = 0;
  const result = await reassignSchoolsInBatches([], "owner-1", async () => {
    calls += 1;
    return { reassigned: 0, unchanged: 0 };
  });
  assert.equal(calls, 0);
  assert.deepEqual(result, { reassigned: 0, unchanged: 0 });
});

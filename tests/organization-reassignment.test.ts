import assert from "node:assert/strict";
import test from "node:test";
import { canAssignOrganizations, isAssignableOrganizationOwner } from "../convex/organizationOwnership.lib.ts";
import {
  ORGANIZATION_REASSIGNMENT_BATCH_SIZE,
  reassignOrganizationsInBatches,
} from "../src/features/organizations/application/organization-reassignment.ts";

test("organization editors can reassign organizations", () => {
  for (const profile of ["sales_only", "sales_plus_development", "sales_manager", "admin"]) {
    assert.equal(canAssignOrganizations(profile), true);
  }
});

test("read-only and unknown profiles cannot reassign organizations", () => {
  assert.equal(canAssignOrganizations("product_stock_manager"), false);
  assert.equal(canAssignOrganizations("unknown"), false);
});

test("only active organization-enabled users are eligible owners", () => {
  assert.equal(isAssignableOrganizationOwner({ profileKey: "sales_only", status: "active" }), true);
  assert.equal(isAssignableOrganizationOwner({ profileKey: "sales_manager", status: "disabled" }), false);
  assert.equal(
    isAssignableOrganizationOwner({ profileKey: "product_stock_manager", status: "active" }),
    false,
  );
});

test("deduplicates and batches organization reassignment in groups of 100", async () => {
  const organizationIds = Array.from({ length: 205 }, (_, index) => `organization-${index}`);
  organizationIds.push("organization-0");
  const batches: string[][] = [];

  const result = await reassignOrganizationsInBatches(
    organizationIds,
    "owner-1",
    async (batchOrganizationIds, ownerUserId) => {
      assert.equal(ownerUserId, "owner-1");
      batches.push(batchOrganizationIds);
      return { reassigned: batchOrganizationIds.length - 1, unchanged: 1 };
    },
  );

  assert.deepEqual(
    batches.map((batch) => batch.length),
    [ORGANIZATION_REASSIGNMENT_BATCH_SIZE, ORGANIZATION_REASSIGNMENT_BATCH_SIZE, 5],
  );
  assert.equal(new Set(batches.flat()).size, 205);
  assert.deepEqual(result, { reassigned: 202, unchanged: 3 });
});

test("empty organization reassignment is a no-op", async () => {
  let calls = 0;
  const result = await reassignOrganizationsInBatches([], "owner-1", async () => {
    calls += 1;
    return { reassigned: 0, unchanged: 0 };
  });
  assert.equal(calls, 0);
  assert.deepEqual(result, { reassigned: 0, unchanged: 0 });
});

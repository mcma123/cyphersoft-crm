import assert from "node:assert/strict";
import test from "node:test";
import { isOrganizationOwnedByActor } from "../convex/organizationOwnership.lib.ts";
import { canActorArchiveRecord } from "../convex/recordArchive.lib.ts";

const actor = { id: "user-1", fullName: "Thandi Mokoena", username: "thandi" };

test("organization ownership prefers the durable owner id over the owner name", () => {
  assert.equal(isOrganizationOwnedByActor(actor, { ownerUserId: "user-1", ownerName: "Someone Else" }), true);
  assert.equal(isOrganizationOwnedByActor(actor, { ownerUserId: "user-2", ownerName: "Thandi Mokoena" }), false);
});

test("legacy organizations without an owner id match the owner name case-insensitively", () => {
  assert.equal(isOrganizationOwnedByActor(actor, { ownerUserId: null, ownerName: "  thandi mokoena " }), true);
  assert.equal(isOrganizationOwnedByActor(actor, { ownerName: "THANDI" }), true);
  assert.equal(isOrganizationOwnedByActor(actor, { ownerName: "" }), false);
  assert.equal(isOrganizationOwnedByActor(actor, { ownerName: "Sam Sales" }), false);
});

test("sales users archive only their own organizations; managers and admins archive any", () => {
  const notMine = isOrganizationOwnedByActor(actor, { ownerUserId: "user-2", ownerName: "Sam" });
  assert.equal(canActorArchiveRecord("sales_only", notMine), false);
  assert.equal(canActorArchiveRecord("sales_only", true), true);
  assert.equal(canActorArchiveRecord("sales_manager", notMine), true);
  assert.equal(canActorArchiveRecord("admin", notMine), true);
});

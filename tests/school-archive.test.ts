import assert from "node:assert/strict";
import test from "node:test";
import { isSchoolOwnedByActor } from "../convex/schoolOwnership.lib.ts";
import { canActorArchiveRecord } from "../convex/recordArchive.lib.ts";

const actor = { id: "user-1", fullName: "Thandi Mokoena", username: "thandi" };

test("school ownership prefers the durable owner id over the owner name", () => {
  assert.equal(isSchoolOwnedByActor(actor, { ownerUserId: "user-1", ownerName: "Someone Else" }), true);
  assert.equal(isSchoolOwnedByActor(actor, { ownerUserId: "user-2", ownerName: "Thandi Mokoena" }), false);
});

test("legacy schools without an owner id match the owner name case-insensitively", () => {
  assert.equal(isSchoolOwnedByActor(actor, { ownerUserId: null, ownerName: "  thandi mokoena " }), true);
  assert.equal(isSchoolOwnedByActor(actor, { ownerName: "THANDI" }), true);
  assert.equal(isSchoolOwnedByActor(actor, { ownerName: "" }), false);
  assert.equal(isSchoolOwnedByActor(actor, { ownerName: "Sam Sales" }), false);
});

test("sales users archive only their own schools; managers and admins archive any", () => {
  const notMine = isSchoolOwnedByActor(actor, { ownerUserId: "user-2", ownerName: "Sam" });
  assert.equal(canActorArchiveRecord("sales_only", notMine), false);
  assert.equal(canActorArchiveRecord("sales_only", true), true);
  assert.equal(canActorArchiveRecord("sales_manager", notMine), true);
  assert.equal(canActorArchiveRecord("admin", notMine), true);
});

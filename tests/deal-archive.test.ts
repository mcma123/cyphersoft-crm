import assert from "node:assert/strict";
import test from "node:test";
import { isDealOwnedByActor } from "../convex/dealAccess.lib.ts";
import { canActorArchiveRecord } from "../convex/recordArchive.lib.ts";

const actor = { id: "user-1", fullName: "Sam Sales", username: "sam" };

test("deal ownership follows the linked lead owner id first", () => {
  assert.equal(isDealOwnedByActor(actor, { ownerName: "Someone Else" }, { ownerUserId: "user-1" }), true);
  assert.equal(isDealOwnedByActor(actor, { ownerName: "Sam Sales" }, { ownerUserId: "user-2" }), false);
});

test("without a lead owner id, deal and lead owner names match case-insensitively", () => {
  assert.equal(isDealOwnedByActor(actor, { ownerName: " sam sales " }), true);
  assert.equal(isDealOwnedByActor(actor, { ownerName: "Other" }, { leadOwner: "SAM" }), true);
  assert.equal(isDealOwnedByActor(actor, { ownerName: "" }, null), false);
  assert.equal(isDealOwnedByActor(actor, { ownerName: "Other" }), false);
});

test("sales users archive only owned deals; managers and admins archive any", () => {
  const owned = isDealOwnedByActor(actor, { ownerName: "Sam Sales" });
  const notOwned = isDealOwnedByActor(actor, { ownerName: "Other" });
  assert.equal(canActorArchiveRecord("sales_only", owned), true);
  assert.equal(canActorArchiveRecord("sales_only", notOwned), false);
  assert.equal(canActorArchiveRecord("sales_manager", notOwned), true);
  assert.equal(canActorArchiveRecord("admin", notOwned), true);
});

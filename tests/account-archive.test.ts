import assert from "node:assert/strict";
import test from "node:test";
import { isAccountOwnedByActor } from "../convex/accountFilters.lib.ts";
import { canActorArchiveRecord } from "../convex/recordArchive.lib.ts";

const actor = { fullName: "Julie Smith", username: "julie" };

test("account ownership matches the owner name to the actor name or username", () => {
  assert.equal(isAccountOwnedByActor(actor, { ownerName: " julie smith " }), true);
  assert.equal(isAccountOwnedByActor(actor, { ownerName: "JULIE" }), true);
  assert.equal(isAccountOwnedByActor(actor, { ownerName: "Barry" }), false);
  assert.equal(isAccountOwnedByActor(actor, { ownerName: "" }), false);
  assert.equal(isAccountOwnedByActor({ fullName: "", username: "" }, { ownerName: "" }), false);
});

test("sales users archive only their own accounts; managers and admins archive any", () => {
  const theirs = isAccountOwnedByActor(actor, { ownerName: "Barry" });
  assert.equal(canActorArchiveRecord("sales_only", theirs), false);
  assert.equal(canActorArchiveRecord("sales_only", isAccountOwnedByActor(actor, { ownerName: "Julie Smith" })), true);
  assert.equal(canActorArchiveRecord("sales_manager", theirs), true);
  assert.equal(canActorArchiveRecord("admin", theirs), true);
});

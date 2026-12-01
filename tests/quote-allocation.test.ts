import assert from "node:assert/strict";
import test from "node:test";
import {
  ALLOCATION_NOT_ALLOWED,
  WEB_SHOP_OWNER_NAME,
  resolveQuoteAllocation,
} from "../convex/quoteAllocation.lib.ts";

const manager = { _id: "julie", fullName: "Julie" };
const seller = { _id: "sam", fullName: "Sam Seller" };

test("without an allocation the actor owns the quote", () => {
  assert.deepEqual(resolveQuoteAllocation({ actor: manager, actorCanAllocate: true }), {
    ownerName: "Julie", createdByUserId: "julie", salesChannel: undefined,
  });
});

test("salespeople cannot allocate quotes to someone else or the Web Shop", () => {
  for (const allocation of [{ kind: "webshop" as const }, { kind: "user" as const, userId: "julie" }]) {
    assert.deepEqual(resolveQuoteAllocation({ actor: seller, actorCanAllocate: false, allocation, allocatedUser: manager, allocatedUserEligible: true }), {
      ownerName: "Sam Seller", createdByUserId: "sam", salesChannel: undefined,
    });
  }
});

test("a manager or admin can allocate a quote to a team member", () => {
  assert.deepEqual(
    resolveQuoteAllocation({
      actor: manager, actorCanAllocate: true, allocation: { kind: "user", userId: "sam" },
      allocatedUser: seller, allocatedUserEligible: true,
    }),
    { ownerName: "Sam Seller", createdByUserId: "sam", salesChannel: undefined },
  );
});

test("Web Shop quotes are owned by 'Web Shop' and created by the acting manager", () => {
  assert.deepEqual(resolveQuoteAllocation({ actor: manager, actorCanAllocate: true, allocation: { kind: "webshop" } }), {
    ownerName: WEB_SHOP_OWNER_NAME, createdByUserId: "julie", salesChannel: "webshop",
  });
});

test("ineligible (inactive or non-sales), missing, or mismatched users are rejected", () => {
  const cases = [
    { allocatedUser: null, allocatedUserEligible: false },
    { allocatedUser: seller, allocatedUserEligible: false },
    { allocatedUser: { ...seller, _id: "someone-else" }, allocatedUserEligible: true },
  ];
  for (const { allocatedUser, allocatedUserEligible } of cases) {
    assert.throws(
      () =>
        resolveQuoteAllocation({
          actor: manager, actorCanAllocate: true, allocation: { kind: "user", userId: "sam" },
          allocatedUser, allocatedUserEligible,
        }),
      new RegExp(ALLOCATION_NOT_ALLOWED),
    );
  }
});

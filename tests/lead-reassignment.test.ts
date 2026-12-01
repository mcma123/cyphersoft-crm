import assert from "node:assert/strict";
import test from "node:test";
import { canAssignLeads, isAssignableLeadOwner } from "../convex/leadOwnership.lib.ts";

test("lead editors can reassign leads", () => {
  assert.equal(canAssignLeads("sales_only"), true);
  assert.equal(canAssignLeads("sales_plus_development"), true);
  assert.equal(canAssignLeads("sales_manager"), true);
  assert.equal(canAssignLeads("admin"), true);
});

test("read-only and unknown profiles cannot reassign leads", () => {
  assert.equal(canAssignLeads("product_stock_manager"), false);
  assert.equal(canAssignLeads("unknown"), false);
});

test("only active lead-enabled users are eligible owners", () => {
  assert.equal(isAssignableLeadOwner({ profileKey: "sales_only", status: "active" }), true);
  assert.equal(isAssignableLeadOwner({ profileKey: "sales_manager", status: "disabled" }), false);
  assert.equal(
    isAssignableLeadOwner({ profileKey: "product_stock_manager", status: "active" }),
    false,
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  canActorDeleteLead,
  canDeleteAnyLead,
  canDeleteOwnedLeads,
  isLeadOwnedByActor,
} from "../convex/leadAccess.lib.ts";

const salesperson = {
  id: "user-1",
  fullName: "Lerato Molefe",
  username: "lerato",
  profileKey: "sales_only",
};

test("sales users may delete leads assigned to their durable user id", () => {
  assert.equal(
    canActorDeleteLead(salesperson, {
      ownerUserId: "user-1",
      ownerName: "Someone Else",
      leadOwner: "Someone Else",
    }),
    true,
  );
  assert.equal(
    canActorDeleteLead(salesperson, {
      ownerUserId: "user-2",
      ownerName: "Lerato Molefe",
      leadOwner: "Lerato Molefe",
    }),
    false,
  );
});

test("legacy leads fall back to normalized owner name or username", () => {
  assert.equal(
    isLeadOwnedByActor(salesperson, { ownerUserId: null, ownerName: "  LERATO MOLEFE " }),
    true,
  );
  assert.equal(isLeadOwnedByActor(salesperson, { ownerUserId: null, leadOwner: "Lerato" }), true);
  assert.equal(
    isLeadOwnedByActor(salesperson, { ownerUserId: null, ownerName: "Another User" }),
    false,
  );
});

test("sales managers and administrators may delete any lead", () => {
  assert.equal(canDeleteAnyLead("sales_manager"), true);
  assert.equal(canDeleteAnyLead("admin"), true);
  assert.equal(canDeleteAnyLead("sales_only"), false);

  assert.equal(
    canActorDeleteLead(
      { ...salesperson, profileKey: "sales_manager" },
      { ownerUserId: "user-2", ownerName: "Another User" },
    ),
    true,
  );
});

test("read-only profiles cannot delete leads even when a legacy owner name matches", () => {
  assert.equal(canDeleteOwnedLeads("sales_only"), true);
  assert.equal(canDeleteOwnedLeads("sales_plus_development"), true);
  assert.equal(canDeleteOwnedLeads("product_stock_manager"), false);
  assert.equal(
    canActorDeleteLead(
      { ...salesperson, profileKey: "product_stock_manager" },
      { ownerUserId: null, ownerName: "Lerato Molefe" },
    ),
    false,
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  canActorDeleteTask,
  canDeleteAnyTask,
  isTaskOwnedByActor,
} from "../convex/taskAccess.lib.ts";

const salesperson = {
  id: "user-1",
  fullName: "Lerato Molefe",
  username: "lerato",
  profileKey: "sales_only",
};

test("sales users may delete tasks assigned to their durable user id", () => {
  assert.equal(
    canActorDeleteTask(salesperson, { ownerUserId: "user-1", ownerName: "Someone Else" }),
    true,
  );
  assert.equal(
    canActorDeleteTask(salesperson, { ownerUserId: "user-2", ownerName: "Lerato Molefe" }),
    false,
  );
});

test("legacy tasks fall back to normalized display name or username ownership", () => {
  assert.equal(
    isTaskOwnedByActor(salesperson, { ownerUserId: null, ownerName: "  LERATO MOLEFE " }),
    true,
  );
  assert.equal(isTaskOwnedByActor(salesperson, { ownerUserId: null, ownerName: "Lerato" }), true);
  assert.equal(
    isTaskOwnedByActor(salesperson, { ownerUserId: null, ownerName: "Another User" }),
    false,
  );
});

test("sales managers and administrators may delete any task", () => {
  assert.equal(canDeleteAnyTask("sales_manager"), true);
  assert.equal(canDeleteAnyTask("admin"), true);
  assert.equal(canDeleteAnyTask("sales_only"), false);

  assert.equal(
    canActorDeleteTask(
      { ...salesperson, profileKey: "sales_manager" },
      { ownerUserId: "user-2", ownerName: "Another User" },
    ),
    true,
  );
});

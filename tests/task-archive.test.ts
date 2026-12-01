import assert from "node:assert/strict";
import test from "node:test";
import { isTaskOwnedByActor } from "../convex/taskAccess.lib.ts";
import { canActorArchiveRecord, matchesArchiveScope } from "../convex/recordArchive.lib.ts";
import { isTaskOverdue } from "../convex/taskFollowUp.lib.ts";

const sales = { id: "u1", fullName: "Sam Sales", username: "sam", profileKey: "sales_only" };
const manager = { id: "u2", fullName: "Mia Manager", username: "mia", profileKey: "sales_manager" };

function canArchive(actor: typeof sales, task: { ownerUserId?: string | null; ownerName: string }) {
  return canActorArchiveRecord(actor.profileKey, isTaskOwnedByActor(actor, task));
}

test("sales users archive only their own tasks; managers archive any task", () => {
  const own = { ownerUserId: "u1", ownerName: "Sam Sales" };
  const legacyOwn = { ownerUserId: null, ownerName: " sam " };
  const other = { ownerUserId: "u9", ownerName: "Other Person" };
  assert.equal(canArchive(sales, own), true);
  assert.equal(canArchive(sales, legacyOwn), true);
  assert.equal(canArchive(sales, other), false);
  assert.equal(canArchive(manager, other), true);
});

test("archived tasks leave the active scope and its overdue counts", () => {
  const today = "2026-10-08";
  const tasks = [
    { status: "To Do", dueDate: "2026-10-01", archivedAt: undefined },
    { status: "To Do", dueDate: "2026-10-01", archivedAt: "2026-10-08T09:00:00.000Z" },
  ];
  const active = tasks.filter((task) => matchesArchiveScope(task, "active"));
  const archived = tasks.filter((task) => matchesArchiveScope(task, "archived"));
  assert.equal(active.filter((task) => isTaskOverdue(task, today)).length, 1);
  assert.equal(archived.length, 1);
});

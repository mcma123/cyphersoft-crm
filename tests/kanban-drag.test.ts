import assert from "node:assert/strict";
import test from "node:test";
import { canDropTaskOnColumn, taskBoardColumn } from "../src/features/tasks/domain/task.ts";
import { canDropDealOnStage } from "../src/features/deals/domain/deal.ts";
import { canDropLeadOnColumn } from "../src/features/leads/domain/lead-board.ts";

const today = "2026-10-08";

test("tasks: Overdue is derived and never a drop target", () => {
  const task = { status: "To Do", isOverdue: false, dueDate: "2026-10-20" };
  assert.equal(taskBoardColumn(task), "To Do");
  assert.equal(taskBoardColumn({ ...task, isOverdue: true }), "Overdue");
  assert.equal(canDropTaskOnColumn(task, "In Progress", today), true);
  assert.equal(canDropTaskOnColumn(task, "Done", today), true);
  assert.equal(canDropTaskOnColumn(task, "To Do", today), false);
  assert.equal(canDropTaskOnColumn(task, "Overdue", today), false);
});

test("tasks: past-due tasks can only be dropped on Done", () => {
  const overdue = { status: "To Do", isOverdue: true, dueDate: "2026-10-01" };
  assert.equal(canDropTaskOnColumn(overdue, "Done", today), true);
  assert.equal(canDropTaskOnColumn(overdue, "In Progress", today), false);
  const donePastDue = { status: "Done", isOverdue: false, dueDate: "2026-10-01" };
  assert.equal(canDropTaskOnColumn(donePastDue, "To Do", today), false);
  const doneNoDueDate = { status: "Done", isOverdue: false, dueDate: null };
  assert.equal(canDropTaskOnColumn(doneNoDueDate, "Waiting", today), true);
});

test("deals: drops move to another canonical stage", () => {
  assert.equal(canDropDealOnStage({ stage: "Quote Pending Approval" }, "Quote Sent"), true);
  // Proforma invoice (80%) and Closed won (100%) follow the invoice, never a drag.
  assert.equal(canDropDealOnStage({ stage: "Quote Sent" }, "Approved"), false);
  assert.equal(canDropDealOnStage({ stage: "Quote Sent" }, "Closed Won"), false);
  assert.equal(canDropDealOnStage({ stage: "Quote Sent" }, "Quote Sent"), false);
  // Pre-deal stages are not Deals columns.
  assert.equal(canDropDealOnStage({ stage: "Quote Sent" }, "Contacted"), false);
  assert.equal(canDropDealOnStage({ stage: "Contacted" }, "Closed Lost"), false);
});

test("leads: Converted is reached only through the Convert action", () => {
  assert.equal(canDropLeadOnColumn({ status: "New" }, "Working"), true);
  assert.equal(canDropLeadOnColumn({ status: "Working" }, "Disqualified"), true);
  assert.equal(canDropLeadOnColumn({ status: "Qualified" }, "Converted"), false);
  assert.equal(canDropLeadOnColumn({ status: "Converted" }, "Working"), false);
  assert.equal(canDropLeadOnColumn({ status: "New" }, "New"), false);
});

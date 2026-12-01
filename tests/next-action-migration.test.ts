import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_NEXT_ACTION_TITLE_LENGTH,
  buildNextActionTask,
  dealUsesLeadNextAction,
  parseNextActionDate,
  stripRetiredViewColumns,
  RETIRED_LEAD_VIEW_COLUMNS,
} from "../convex/nextActionMigration.lib.ts";

const today = "2026-10-19";

test("today or later becomes an open task due that day with a morning reminder", () => {
  for (const date of [today, "2026-11-02"]) {
    assert.deepEqual(buildNextActionTask({ text: "Send price list", date, label: "Bishops" }, today), {
      title: "Send price list",
      description: "",
      status: "To Do",
      dueDate: date,
      reminderAt: `${date}T09:00:00.000Z`,
      completedAt: "",
      bucket: "open",
    });
  }
});

test("an earlier date becomes a task marked done on that date", () => {
  assert.deepEqual(buildNextActionTask({ text: "Call principal", date: "2026-09-30", label: "Bishops" }, today), {
    title: "Call principal",
    description: "",
    status: "Done",
    dueDate: "2026-09-30",
    reminderAt: "",
    completedAt: "2026-09-30T12:00:00.000Z",
    bucket: "done",
  });
});

test("text without a date becomes an open, undated task; nothing at all creates no task", () => {
  const task = buildNextActionTask({ text: "  Follow   up\n soon ", date: "", label: "Bishops" }, today);
  assert.equal(task?.title, "Follow up soon");
  assert.equal(task?.status, "To Do");
  assert.equal(task?.dueDate, "");
  assert.equal(task?.bucket, "undated");
  assert.equal(buildNextActionTask({ text: " ", date: "", label: "Bishops" }, today), null);
  assert.equal(buildNextActionTask({ label: "Bishops" }, today), null);
});

test("a date without text gets a follow-up title; unparseable dates are kept in the description", () => {
  assert.equal(buildNextActionTask({ date: "2026-12-01", label: "Bishops" }, today)?.title, "Follow up with Bishops");
  const task = buildNextActionTask({ text: "Visit", date: "next week", label: "Bishops" }, today);
  assert.equal(task?.bucket, "undated");
  assert.equal(task?.description, "Original next action date: next week");
  assert.equal(parseNextActionDate("2026-02-31"), null);
  assert.equal(parseNextActionDate("2026-10-20T08:00:00.000Z"), "2026-10-20");
});

test("long next actions are shortened in the title and kept whole in the description", () => {
  const text = "x".repeat(MAX_NEXT_ACTION_TITLE_LENGTH + 20);
  const task = buildNextActionTask({ text, date: "", label: "Bishops" }, today);
  assert.equal(task?.title.length, MAX_NEXT_ACTION_TITLE_LENGTH);
  assert.equal(task?.description, text);
});

test("a Lead-linked Deal is covered by its Lead whenever the Lead had next-action fields", () => {
  assert.equal(dealUsesLeadNextAction(null), false);
  assert.equal(dealUsesLeadNextAction({}), false);
  assert.equal(dealUsesLeadNextAction({ nextAction: "" }), true);
  assert.equal(dealUsesLeadNextAction({ nextActionDate: "2026-10-20" }), true);
});

test("saved views drop retired filters, columns, and sorts", () => {
  const view = {
    filters: [{ column: "nextAction", value: "Call" }, { column: "company", value: "Bishops" }],
    visibleColumns: ["company", "nextActionDate"],
    sort: { key: "nextActionDate", dir: "asc" as const },
  };
  assert.deepEqual(stripRetiredViewColumns(view, RETIRED_LEAD_VIEW_COLUMNS), {
    filters: [{ column: "company", value: "Bishops" }],
    visibleColumns: ["company"],
    sort: undefined,
  });
  assert.equal(stripRetiredViewColumns({ filters: [], visibleColumns: ["company"] }, RETIRED_LEAD_VIEW_COLUMNS), null);
});

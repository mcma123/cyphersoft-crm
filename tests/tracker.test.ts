import assert from "node:assert/strict";
import test from "node:test";
import {
  canEditTracker,
  canOwnTracker,
  canViewTracker,
  cleanHistoryEntries,
  formatHistoryText,
  historyEntryFor,
  parseHistoryText,
  parseTrackerPriority,
  parseTrackerStatus,
  summarizeTracker,
  trackerHistoryLabel,
} from "../convex/tracker.lib.ts";
import {
  buildTrackerExportRows,
  parseTrackerSheetRows,
} from "../src/features/tracker/application/tracker-sheet.ts";

const julie = { id: "julie", profileKey: "sales_manager", status: "active" };
const admin = { id: "admin", profileKey: "admin", status: "active" };
const otherManager = { id: "other", profileKey: "sales_manager", status: "active" };
const salesperson = { id: "sales", profileKey: "sales_only", status: "active" };
const at = "2026-11-02T10:00:00.000Z";

test("sheet status and priority text map to Tracker values", () => {
  assert.equal(parseTrackerStatus("In Progress"), "in_progress");
  assert.equal(parseTrackerStatus("On hold "), "on_hold");
  assert.equal(parseTrackerStatus("Waiting"), "waiting");
  assert.equal(parseTrackerStatus("Completed"), "completed");
  assert.equal(parseTrackerStatus(""), "not_started");
  assert.equal(parseTrackerPriority("High"), "high");
  assert.equal(parseTrackerPriority(""), "normal");
  assert.equal(parseTrackerPriority("urgent"), "normal");
});

test("the summary matches the sheet's TOTAL / DONE / IN PROGRESS", () => {
  const summary = summarizeTracker([
    ...Array.from({ length: 11 }, () => ({ status: "completed" as const })),
    ...Array.from({ length: 8 }, () => ({ status: "in_progress" as const })),
    ...Array.from({ length: 11 }, () => ({ status: "not_started" as const })),
    { status: "on_hold" as const },
  ]);
  assert.deepEqual(summary, {
    total: 31,
    completed: 11,
    inProgress: 8,
    notStarted: 11,
    waitingOrOnHold: 1,
    percentDone: 35,
  });
});

test("a changed, non-blank Next Step is added to the history with the day", () => {
  assert.deepEqual(historyEntryFor("Posted on LinkedIn", "Draft ready", "03 Nov", at), {
    label: "03 Nov",
    text: "Posted on LinkedIn",
    createdAt: at,
  });
  assert.equal(historyEntryFor("Draft ready ", "Draft ready", "03 Nov", at), null);
  assert.equal(historyEntryFor("   ", "Draft ready", "03 Nov", at), null);
});

test("the sheet's Notes / History cell becomes labelled entries and back", () => {
  const entries = parseHistoryText(
    "Plan: Must accumulate more this week to go out | Wednesday: One blog been published",
    at,
  );
  assert.deepEqual(
    entries.map(({ label, text }) => ({ label, text })),
    [
      { label: "Plan", text: "Must accumulate more this week to go out" },
      { label: "Wednesday", text: "One blog been published" },
    ],
  );
  assert.equal(
    formatHistoryText(entries),
    "Plan: Must accumulate more this week to go out | Wednesday: One blog been published",
  );
  assert.deepEqual(parseHistoryText("", at), []);
  assert.equal(parseHistoryText("just a note", at)[0].label, "Note");
});

test("only active sales managers own a tracker; admins view and edit it", () => {
  assert.equal(canOwnTracker(julie), true);
  assert.equal(canOwnTracker({ ...julie, status: "disabled" }), false);
  assert.equal(canEditTracker(julie, "julie"), true);
  assert.equal(canViewTracker(admin, "julie"), true);
  assert.equal(canEditTracker(admin, "julie"), true);
  assert.equal(canEditTracker({ ...admin, status: "disabled" }, "julie"), false);
  assert.equal(canEditTracker(otherManager, "julie"), false);
  assert.equal(canViewTracker(otherManager, "julie"), false);
  assert.equal(canViewTracker(salesperson, "sales"), false);
});

const easySheet = [
  ["JULIE | SIMPLE TASK TRACKER"],
  ["Update Status, Priority, Due Date and Next Step. Filter any column to focus on what matters."],
  [],
  ["TOTAL", "", "DONE", "", "IN PROGRESS"],
  [3, "", 1, "", 1],
  [],
  ["#", "Task / Project", "Priority", "Status", "Due Date / Day", "Next Step / Latest Update", "Notes / History"],
  [1, "Blogs", "Normal", "In Progress", "Ongoing", "One blog been published", "Plan: Must accumulate | Wednesday: One blog been published"],
  [2, "Coassemble courses", "Normal", "Not Started", "On Hold", "", ""],
  [3, "Linkedin Article", "High", "Completed", "", "Scheduled to go out today", "Wednesday: Scheduled to go out today"],
  ["", "", "", "", "", "", ""],
];

test("parses the Easy Task Tracker layout", () => {
  const tasks = parseTrackerSheetRows(easySheet, at);
  assert.equal(tasks.length, 3);
  assert.deepEqual(
    { ...tasks[0], history: tasks[0].history.map((entry) => entry.label) },
    {
      task: "Blogs",
      priority: "normal",
      status: "in_progress",
      due: "Ongoing",
      nextStep: "One blog been published",
      history: ["Plan", "Wednesday"],
    },
  );
  assert.equal(tasks[1].due, "On Hold");
  assert.deepEqual(tasks[1].history, []);
  assert.equal(tasks[2].priority, "high");
  assert.equal(tasks[2].status, "completed");
  assert.throws(() => parseTrackerSheetRows([["Name", "Email"]], at), /Task \/ Project/);
});

test("the export round-trips through the parser", () => {
  const parsed = parseTrackerSheetRows(easySheet, at);
  const tasks = parsed.map((task, index) => ({ ...task, id: String(index), position: index + 1, updatedAt: at }));
  const rows = buildTrackerExportRows({ ownerName: "Julie", tasks, summary: summarizeTracker(tasks) });
  assert.equal(rows[0][0], "JULIE | SIMPLE TASK TRACKER");
  assert.deepEqual(rows[4], [3, "", 1, "", 1]);
  const again = parseTrackerSheetRows(rows, at);
  assert.deepEqual(
    again.map(({ task, priority, status, due, nextStep, history }) => ({
      task,
      priority,
      status,
      due,
      nextStep,
      history: formatHistoryText(history),
    })),
    parsed.map(({ task, priority, status, due, nextStep, history }) => ({
      task,
      priority,
      status,
      due,
      nextStep,
      history: formatHistoryText(history),
    })),
  );
});

test("hand-edited Notes / History drops blank lines, labels and stamps new ones", () => {
  const now = "2026-11-03T08:00:00.000Z";
  assert.deepEqual(
    cleanHistoryEntries(
      [
        { label: " Plan ", text: " Fixed typo ", createdAt: "2026-10-01T00:00:00.000Z" },
        { label: "Wednesday", text: "   " },
        { label: "", text: "Added later" },
      ],
      now,
    ),
    [
      { label: "Plan", text: "Fixed typo", createdAt: "2026-10-01T00:00:00.000Z" },
      { label: "Note", text: "Added later", createdAt: now },
    ],
  );
});

test("history lines written by an admin carry the admin's name", () => {
  assert.equal(trackerHistoryLabel("03 Nov"), "03 Nov");
  assert.equal(trackerHistoryLabel("03 Nov", "Admin User"), "03 Nov (Admin User)");
  assert.equal(trackerHistoryLabel("03 Nov", "  "), "03 Nov");
});

import {
  formatTrackerDue,
  isTrackerDueDate,
  matchesTrackerDueFilter,
  trackerDueKey,
} from "../convex/tracker.lib.ts";

test("due dates are calendar days; other values stay text", () => {
  assert.equal(isTrackerDueDate("2026-11-14"), true);
  assert.equal(isTrackerDueDate("2026-02-30"), false);
  assert.equal(isTrackerDueDate("Friday"), false);
  assert.equal(isTrackerDueDate(""), false);
  assert.equal(formatTrackerDue("2026-11-14"), "Sat 14 Nov 2026");
  assert.equal(formatTrackerDue(" Ongoing "), "Ongoing");
  assert.equal(trackerDueKey(new Date(2026, 0, 5)), "2026-01-05");
});

test("Due date filters", () => {
  const today = "2026-11-13"; // a Friday
  const task = (due: string, status = "in_progress") => ({ due, status });
  const match = (due: string, filter: Parameters<typeof matchesTrackerDueFilter>[1], status?: string, date?: string) =>
    matchesTrackerDueFilter(task(due, status), filter, today, date);

  assert.equal(match("2026-11-12", "overdue"), true);
  assert.equal(match("2026-11-12", "overdue", "completed"), false);
  assert.equal(match("2026-11-13", "overdue"), false);
  assert.equal(match("Friday", "overdue"), false);

  assert.equal(match("2026-11-13", "today"), true);
  // This week is Monday 9 Nov to Sunday 15 Nov.
  assert.equal(match("2026-11-09", "this_week"), true);
  assert.equal(match("2026-11-15", "this_week"), true);
  assert.equal(match("2026-11-16", "this_week"), false);
  assert.equal(match("2026-11-08", "this_week"), false);

  assert.equal(match("2026-11-19", "next_7_days"), true);
  assert.equal(match("2026-11-20", "next_7_days"), false);
  assert.equal(match("2026-11-12", "next_7_days"), false);

  assert.equal(match("", "no_due"), true);
  assert.equal(match("Ongoing", "no_due"), false);
  assert.equal(match("on hold", "ongoing"), true);
  assert.equal(match("Ongoing", "ongoing"), true);
  assert.equal(match("2026-11-13", "ongoing"), false);

  assert.equal(match("2026-11-20", "date", undefined, "2026-11-20"), true);
  assert.equal(match("2026-11-21", "date", undefined, "2026-11-20"), false);
  assert.equal(match("anything", "any"), true);
});

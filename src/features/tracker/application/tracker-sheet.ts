import {
  formatHistoryText,
  parseHistoryText,
  parseTrackerPriority,
  parseTrackerStatus,
  TRACKER_PRIORITY_LABELS,
  TRACKER_STATUS_LABELS,
} from "../../../../convex/tracker.lib.ts";
import type { TrackerSheetTask, TrackerSummary, TrackerTask } from "../domain/tracker.ts";

type SheetRow = readonly unknown[];
type SheetColumn = "task" | "priority" | "status" | "due" | "nextStep" | "history";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const TRACKER_SHEET_TITLE_SUFFIX = "SIMPLE TASK TRACKER";
export const TRACKER_SHEET_HINT =
  "Update Status, Priority, Due Date and Next Step. Filter any column to focus on what matters.";

function normalizeHeader(value: unknown) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function cellText(value: unknown) {
  if (value instanceof Date) {
    return `${value.getDate()} ${MONTHS[value.getMonth()]} ${value.getFullYear()}`;
  }
  return String(value ?? "").trim();
}

// Header text of the Easy Task Tracker columns, matched after normalization.
const COLUMN_MATCHERS: readonly { key: SheetColumn; matches: (header: string) => boolean }[] = [
  { key: "task", matches: (header) => header.startsWith("task") },
  { key: "priority", matches: (header) => header.startsWith("priority") },
  { key: "status", matches: (header) => header.startsWith("status") },
  { key: "due", matches: (header) => header.startsWith("due") },
  { key: "nextStep", matches: (header) => header.startsWith("nextstep") || header.startsWith("latestupdate") },
  { key: "history", matches: (header) => header.startsWith("notes") || header.includes("history") },
];

/**
 * Reads the "Easy Task Tracker" layout (#, Task / Project, Priority, Status, Due Date / Day,
 * Next Step / Latest Update, Notes / History). The history cell ("Plan: x | Wednesday: y") becomes
 * labelled entries; `importedAt` stamps them.
 */
export function parseTrackerSheetRows(rows: readonly SheetRow[], importedAt: string): TrackerSheetTask[] {
  const headerIndex = rows.findIndex((row) => row.some((cell) => normalizeHeader(cell).startsWith("taskproject")));
  if (headerIndex < 0) {
    throw new Error('Could not find the "Task / Project" header row.');
  }

  const columns = new Map<SheetColumn, number>();
  rows[headerIndex].forEach((cell, index) => {
    const header = normalizeHeader(cell);
    const match = COLUMN_MATCHERS.find((matcher) => !columns.has(matcher.key) && matcher.matches(header));
    if (match) columns.set(match.key, index);
  });
  const read = (row: SheetRow, key: SheetColumn) => {
    const index = columns.get(key);
    return index === undefined ? "" : cellText(row[index]);
  };

  const tasks: TrackerSheetTask[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const task = read(row, "task");
    if (!task) continue;
    tasks.push({
      task,
      priority: parseTrackerPriority(read(row, "priority")),
      status: parseTrackerStatus(read(row, "status")),
      due: read(row, "due"),
      nextStep: read(row, "nextStep"),
      history: parseHistoryText(read(row, "history"), importedAt),
    });
  }
  return tasks;
}

/** The same layout Julie uses, ready for an array-of-arrays worksheet. */
export function buildTrackerExportRows(input: {
  ownerName: string;
  tasks: readonly TrackerTask[];
  summary: TrackerSummary;
}): (string | number)[][] {
  return [
    [`${input.ownerName.toUpperCase()} | ${TRACKER_SHEET_TITLE_SUFFIX}`],
    [TRACKER_SHEET_HINT],
    [],
    ["TOTAL", "", "DONE", "", "IN PROGRESS"],
    [input.summary.total, "", input.summary.completed, "", input.summary.inProgress],
    [],
    ["#", "Task / Project", "Priority", "Status", "Due Date / Day", "Next Step / Latest Update", "Notes / History"],
    ...input.tasks.map((task, index) => [
      index + 1,
      task.task,
      TRACKER_PRIORITY_LABELS[task.priority],
      TRACKER_STATUS_LABELS[task.status],
      task.due,
      task.nextStep,
      formatHistoryText(task.history),
    ]),
  ];
}

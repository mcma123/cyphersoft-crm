// Tasks "Due date" filter, shared by Convex, the browser and node tests. Import-free.
// A filter value is a quick option key or "range:<from>:<to>" (either date may be blank); days are
// workspace-local date keys compared with the task's YYYY-MM-DD due date.

export const TASK_DUE_FILTER_OPTIONS = [
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Today" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "this_week", label: "This week" },
  { value: "next_7_days", label: "Next 7 days" },
  { value: "none", label: "No due date" },
] as const;

export type TaskDueQuickFilter = (typeof TASK_DUE_FILTER_OPTIONS)[number]["value"];
export type TaskDueFilter =
  | { kind: "quick"; value: TaskDueQuickFilter }
  | { kind: "range"; from: string; to: string };

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const RANGE_PREFIX = "range:";

function isDateKey(value: string) {
  if (!DATE_KEY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function shiftDays(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function taskDueRangeValue(from: string, to: string) {
  return `${RANGE_PREFIX}${from}:${to}`;
}

/** Untrusted filter text -> a filter, or null (no filter) for anything invalid. */
export function parseTaskDueFilter(value: string | null | undefined): TaskDueFilter | null {
  const text = (value ?? "").trim();
  if (!text || text === "all") return null;
  const quick = TASK_DUE_FILTER_OPTIONS.find((option) => option.value === text);
  if (quick) return { kind: "quick", value: quick.value };
  if (!text.startsWith(RANGE_PREFIX)) return null;
  const [from = "", to = ""] = text.slice(RANGE_PREFIX.length).split(":");
  if ((from && !isDateKey(from)) || (to && !isDateKey(to)) || (!from && !to)) return null;
  // A reversed range is read in date order.
  return from && to && from > to ? { kind: "range", from: to, to: from } : { kind: "range", from, to };
}

export function isTaskDueFilterValue(value: string) {
  return parseTaskDueFilter(value) !== null;
}

/** "Next 7 days", "1 Nov – 15 Nov 2026" style label for the filter chip and select. */
export function taskDueFilterLabel(value: string) {
  const filter = parseTaskDueFilter(value);
  if (!filter) return "Any due date";
  if (filter.kind === "quick") return TASK_DUE_FILTER_OPTIONS.find((option) => option.value === filter.value)!.label;
  if (filter.from && filter.to) return filter.from === filter.to ? filter.from : `${filter.from} to ${filter.to}`;
  return filter.from ? `From ${filter.from}` : `Until ${filter.to}`;
}

/** Tasks board columns and summary cards: every open task is in exactly one. */
export const TASK_DUE_BUCKETS = [
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Due today" },
  { value: "next_7_days", label: "Next 7 days" },
  { value: "later", label: "Later" },
] as const;
export type TaskDueBucket = (typeof TASK_DUE_BUCKETS)[number]["value"];

/**
 * The board column for a task on `todayKey`: Overdue (its overdue flag), Due today, Next 7 days
 * (tomorrow to a week from today), or Later (further out or no due date). A Done task (older ones
 * completed before Done meant archived, or restored ones) is never due, so it sits in Later.
 */
export function taskDueBucket(
  task: { dueDate: string | null; isOverdue: boolean; status?: string },
  todayKey: string,
): TaskDueBucket {
  if (task.status === "Done") return "later";
  if (task.isOverdue) return "overdue";
  const due = task.dueDate ?? "";
  if (due === todayKey) return "today";
  if (due > todayKey && due <= shiftDays(todayKey, 7)) return "next_7_days";
  return "later";
}

/**
 * Whether a task matches the filter on `todayKey` (workspace-local). Overdue uses the task's own
 * overdue flag, so it agrees with the Overdue status filter and KPI; This week is Monday to Sunday;
 * Next 7 days is tomorrow to a week from today (the board column of the same name).
 */
export function matchesTaskDueFilter(
  task: { dueDate: string | null; isOverdue: boolean },
  filter: TaskDueFilter | null,
  todayKey: string,
) {
  if (!filter) return true;
  const due = task.dueDate ?? "";
  if (filter.kind === "range") {
    if (!isDateKey(due)) return false;
    return (!filter.from || due >= filter.from) && (!filter.to || due <= filter.to);
  }
  switch (filter.value) {
    case "overdue":
      return task.isOverdue;
    case "none":
      return !due;
    case "today":
      return due === todayKey;
    case "tomorrow":
      return due === shiftDays(todayKey, 1);
    case "next_7_days":
      return due > todayKey && due <= shiftDays(todayKey, 7);
    case "this_week": {
      const [year, month, day] = todayKey.split("-").map(Number);
      const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
      const monday = shiftDays(todayKey, -((weekday + 6) % 7));
      return due >= monday && due <= shiftDays(monday, 6);
    }
  }
}

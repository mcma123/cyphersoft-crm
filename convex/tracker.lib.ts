// Pure Tracker rules (the sales manager's "Easy Task Tracker") shared by Convex functions, the UI
// and Node tests. Keep this file import-free.

export const TRACKER_STATUSES = ["not_started", "in_progress", "waiting", "on_hold", "completed"] as const;
export type TrackerStatus = (typeof TRACKER_STATUSES)[number];

export const TRACKER_STATUS_LABELS: Record<TrackerStatus, string> = {
  not_started: "Not Started",
  in_progress: "In Progress",
  waiting: "Waiting",
  on_hold: "On Hold",
  completed: "Completed",
};

export const TRACKER_PRIORITIES = ["high", "normal", "low"] as const;
export type TrackerPriority = (typeof TRACKER_PRIORITIES)[number];

export const TRACKER_PRIORITY_LABELS: Record<TrackerPriority, string> = {
  high: "High",
  normal: "Normal",
  low: "Low",
};

export type TrackerHistoryEntry = { label: string; text: string; createdAt: string };

export type TrackerViewer = {
  id: string;
  profileKey: string;
  status?: string;
};

export type TrackerSummary = {
  total: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  waitingOrOnHold: number;
  percentDone: number;
};

function letters(value: unknown) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

const STATUS_ALIASES: Record<string, TrackerStatus> = {
  notstarted: "not_started",
  todo: "not_started",
  inprogress: "in_progress",
  waiting: "waiting",
  onhold: "on_hold",
  hold: "on_hold",
  completed: "completed",
  complete: "completed",
  done: "completed",
};

/** Sheet status text ("In Progress", "On hold", …) -> a Tracker status; Not Started for anything else. */
export function parseTrackerStatus(value: unknown): TrackerStatus {
  return STATUS_ALIASES[letters(value)] ?? "not_started";
}

/** Sheet priority text -> a Tracker priority; Normal for blank or unknown values. */
export function parseTrackerPriority(value: unknown): TrackerPriority {
  const key = letters(value);
  return (TRACKER_PRIORITIES as readonly string[]).includes(key) ? (key as TrackerPriority) : "normal";
}

export function summarizeTracker(items: readonly { status: TrackerStatus }[]): TrackerSummary {
  const count = (status: TrackerStatus) => items.filter((item) => item.status === status).length;
  const total = items.length;
  const completed = count("completed");
  return {
    total,
    completed,
    inProgress: count("in_progress"),
    notStarted: count("not_started"),
    waitingOrOnHold: count("waiting") + count("on_hold"),
    percentDone: total > 0 ? Math.round((completed / total) * 100) : 0,
  };
}

/**
 * The history line a Next Step save adds: only when the text changed and is not blank, labelled
 * with the day it was written (e.g. "03 Nov").
 */
export function historyEntryFor(
  nextStep: string,
  previous: string,
  dayLabel: string,
  createdAt: string,
): TrackerHistoryEntry | null {
  const text = nextStep.trim();
  if (!text || text === previous.trim()) return null;
  return { label: dayLabel, text, createdAt };
}

/**
 * A hand-edited Notes / History list: trims each line, drops lines with no text, labels unlabelled
 * lines "Note" and stamps new lines (no createdAt) with `now`.
 */
export function cleanHistoryEntries(
  entries: readonly { label: string; text: string; createdAt?: string }[],
  now: string,
): TrackerHistoryEntry[] {
  return entries
    .map((entry) => ({
      label: entry.label.trim() || "Note",
      text: entry.text.trim(),
      createdAt: entry.createdAt || now,
    }))
    .filter((entry) => entry.text);
}

/** "Plan: x | Wednesday: y" (the sheet's Notes / History cell) -> entries; unlabelled parts keep "Note". */
export function parseHistoryText(value: unknown, createdAt: string): TrackerHistoryEntry[] {
  return String(value ?? "")
    .split(" | ")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^([^:]{1,30}):\s*(.*)$/s.exec(part);
      return match && match[2].trim()
        ? { label: match[1].trim(), text: match[2].trim(), createdAt }
        : { label: "Note", text: part, createdAt };
    });
}

/** Entries -> the sheet's one-cell form. */
export function formatHistoryText(entries: readonly { label: string; text: string }[]) {
  return entries.map((entry) => `${entry.label}: ${entry.text}`).join(" | ");
}

export function canOwnTracker(viewer: TrackerViewer) {
  return viewer.profileKey === "sales_manager" && (viewer.status ?? "active") === "active";
}

export function canViewTracker(viewer: TrackerViewer, ownerUserId: string) {
  if (viewer.profileKey === "admin") return true;
  return viewer.id === ownerUserId && canOwnTracker(viewer);
}

/**
 * The owning sales manager edits their own Tracker; admins can also edit any sales manager's Tracker
 * (set priorities, remove or add tasks). The server also checks the owner is an active sales manager.
 */
export function canEditTracker(viewer: TrackerViewer, ownerUserId: string) {
  if (viewer.profileKey === "admin" && (viewer.status ?? "active") === "active") return true;
  return viewer.id === ownerUserId && canOwnTracker(viewer);
}

/** A history line's label: the day, plus the editor's name when someone other than the owner wrote it. */
export function trackerHistoryLabel(dayLabel: string, editorName?: string | null) {
  const name = editorName?.trim();
  return name ? `${dayLabel} (${name})` : dayLabel;
}

// ---- Due Date / Day ---------------------------------------------------------------------------
// A picked calendar day is stored as "YYYY-MM-DD"; "Ongoing" / "On Hold" and older free text
// ("Friday") stay as text and are shown as is.

export const TRACKER_DUE_TEXT_OPTIONS = ["Ongoing", "On Hold"] as const;

const DUE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function dueKeyToUtc(key: string) {
  const match = DUE_KEY.exec(key);
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  // Rejects impossible days such as 2026-02-30.
  return new Date(time).toISOString().slice(0, 10) === key ? time : null;
}

function utcToDueKey(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

/** True when the value is a calendar day ("YYYY-MM-DD") rather than text. */
export function isTrackerDueDate(due: string | null | undefined) {
  return dueKeyToUtc(String(due ?? "").trim()) !== null;
}

/** The day key of a local date (the browser's calendar day). */
export function trackerDueKey(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "Fri 14 Nov 2026" for a calendar day; any other value unchanged (trimmed). */
export function formatTrackerDue(due: string | null | undefined) {
  const value = String(due ?? "").trim();
  const time = dueKeyToUtc(value);
  if (time === null) return value;
  // Built by hand so every browser shows the same text (locale output varies in punctuation).
  const date = new Date(time);
  return `${DUE_WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${DUE_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

const DUE_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DUE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const TRACKER_DUE_FILTERS = [
  { value: "any", label: "Any due date" },
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Due today" },
  { value: "this_week", label: "Due this week" },
  { value: "next_7_days", label: "Next 7 days" },
  { value: "no_due", label: "No due date" },
  { value: "ongoing", label: "Ongoing / On Hold" },
  { value: "date", label: "Pick a date…" },
] as const;
export type TrackerDueFilter = (typeof TRACKER_DUE_FILTERS)[number]["value"];

/**
 * Whether a task's due value passes the filter. Date filters only match calendar days; Overdue is a
 * day before today on a task that is not completed. `this_week` is Monday–Sunday around today.
 */
export function matchesTrackerDueFilter(
  task: { due: string; status: string },
  filter: TrackerDueFilter,
  todayKey: string,
  dateKey?: string,
) {
  const value = String(task.due ?? "").trim();
  if (filter === "any") return true;
  if (filter === "no_due") return !value;
  if (filter === "ongoing") {
    return TRACKER_DUE_TEXT_OPTIONS.some((option) => option.toLowerCase() === value.toLowerCase());
  }
  if (!isTrackerDueDate(value)) return false;
  switch (filter) {
    case "overdue":
      return value < todayKey && task.status !== "completed";
    case "today":
      return value === todayKey;
    case "this_week": {
      const today = dueKeyToUtc(todayKey);
      if (today === null) return false;
      // getUTCDay: 0 = Sunday; the week starts on Monday.
      const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY_MS;
      return value >= utcToDueKey(monday) && value <= utcToDueKey(monday + 6 * DAY_MS);
    }
    case "next_7_days": {
      const today = dueKeyToUtc(todayKey);
      return today !== null && value >= todayKey && value <= utcToDueKey(today + 6 * DAY_MS);
    }
    case "date":
      return Boolean(dateKey) && value === dateKey;
    default:
      return true;
  }
}

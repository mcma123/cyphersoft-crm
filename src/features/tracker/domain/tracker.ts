import type {
  TrackerHistoryEntry,
  TrackerPriority,
  TrackerStatus,
  TrackerSummary,
} from "../../../../convex/tracker.lib.ts";

export type { TrackerHistoryEntry, TrackerPriority, TrackerStatus, TrackerSummary };

export type TrackerTask = {
  id: string;
  position: number;
  task: string;
  priority: TrackerPriority;
  status: TrackerStatus;
  due: string;
  nextStep: string;
  history: TrackerHistoryEntry[];
  updatedAt: string;
  /** Who made the latest change when it was not the owner (an admin), else null. */
  updatedByName?: string | null;
};

/** A task as read from or written to the Easy Task Tracker spreadsheet. */
export type TrackerSheetTask = Pick<TrackerTask, "task" | "priority" | "status" | "due" | "nextStep" | "history">;

export const TRACKER_STATUS_STYLES: Record<TrackerStatus, string> = {
  not_started:
    "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200",
  in_progress:
    "border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  waiting: "border-sky-300 bg-sky-100 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
  on_hold:
    "border-violet-300 bg-violet-100 text-violet-800 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200",
  completed:
    "border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
};

export const TRACKER_PRIORITY_STYLES: Record<TrackerPriority, string> = {
  high: "border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200",
  normal: "border-slate-300 bg-background text-foreground",
  low: "border-slate-200 bg-muted text-muted-foreground",
};

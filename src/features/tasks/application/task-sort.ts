import {
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  type ListSort,
  type SortAccessors,
  type SortOption,
} from "../../../../convex/listSort.lib.ts";

// Tasks list/board sort. Tasks load in full, so the page sorts client-side (also within Kanban columns).
export const TASK_SORT_OPTIONS: readonly SortOption[] = [
  { key: "dueDate", label: "Due date", kind: "date", defaultDir: "asc" },
  RECENTLY_UPDATED_OPTION,
  RECENTLY_ADDED_OPTION,
  { key: "title", label: "Title", kind: "text", defaultDir: "asc" },
  { key: "priority", label: "Priority", kind: "number", defaultDir: "desc" },
  { key: "completedAt", label: "Recently completed", kind: "date", defaultDir: "desc" },
];

export const DEFAULT_TASK_SORT: ListSort = { key: "dueDate", dir: "asc" };

const PRIORITY_RANK: Record<string, number> = { Urgent: 4, High: 3, Medium: 2, Low: 1 };

export type SortableTask = {
  title: string;
  priority: string;
  dueDate: string | null;
  // Optional HH:mm, so tasks on the same day sort by time.
  dueTime?: string | null;
  completedAt: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export const TASK_SORT_ACCESSORS: SortAccessors<SortableTask> = {
  dueDate: (task) => (task.dueDate && task.dueTime ? `${task.dueDate}T${task.dueTime}` : task.dueDate),
  updatedAt: (task) => task.updatedAt,
  createdAt: (task) => task.createdAt,
  title: (task) => task.title,
  priority: (task) => PRIORITY_RANK[task.priority] ?? null,
  completedAt: (task) => task.completedAt,
};

import type { SavedViewConfiguration } from "../../../../convex/savedViews.lib";
import {
  TASK_LINKED_ENTITY_TYPES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TYPES,
} from "../domain/task.ts";
import {
  sortFromViewOptions,
  sortToViewOptions,
  type ListSort,
} from "../../../../convex/listSort.lib.ts";
import { DEFAULT_TASK_SORT, TASK_SORT_OPTIONS } from "./task-sort.ts";
import { savedViewFilterKey } from "../../../../convex/savedViews.lib.ts";
import { isTaskDueFilterValue } from "../../../../convex/taskDueFilter.lib.ts";

// Maps the Tasks workspace (scope, archive scope, view mode, search, exact filters) onto a
// private saved view. Owner names, tags, and regions are free values (they come from the data), "due" is a
// taskDueFilter.lib.ts value (quick option or range), others are allowlisted.

export type TaskScope = "mine" | "team" | "all";
export type TaskDisplayMode = "kanban" | "list";
export type TaskArchiveScope = "active" | "archived";

export const TASK_VIEW_FILTER_COLUMNS = ["ownerName", "status", "priority", "type", "linkedEntityType", "tag", "region", "due", "recurring"] as const;
export type TaskViewFilterColumn = (typeof TASK_VIEW_FILTER_COLUMNS)[number];

export type TaskViewConfiguration = SavedViewConfiguration & {
  displayMode: TaskDisplayMode;
  options: { scope: TaskScope; archiveScope: TaskArchiveScope; sortKey?: string; sortDir?: string };
};

const allowedValues: Record<Exclude<TaskViewFilterColumn, "ownerName" | "tag" | "region" | "due">, readonly string[]> = {
  status: TASK_STATUSES,
  priority: TASK_PRIORITIES,
  type: TASK_TYPES,
  linkedEntityType: TASK_LINKED_ENTITY_TYPES,
  // Set by the Recurring summary card.
  recurring: ["yes"],
};

export const TASK_VIEW_PAGE_SIZE = 100;

export function createDefaultTaskViewConfiguration(): TaskViewConfiguration {
  return {
    filters: [],
    searchText: "",
    displayMode: "kanban",
    visibleColumns: [],
    pageSize: TASK_VIEW_PAGE_SIZE,
    options: { scope: "mine", archiveScope: "active" },
  };
}

export function normalizeTaskViewConfiguration(
  value: Partial<SavedViewConfiguration> | null | undefined,
): TaskViewConfiguration {
  const defaults = createDefaultTaskViewConfiguration();
  if (!value) return defaults;
  const seen = new Set<string>();
  const filters = (Array.isArray(value.filters) ? value.filters : [])
    .filter((filter) => {
      if (!filter || !TASK_VIEW_FILTER_COLUMNS.includes(filter.column as TaskViewFilterColumn)) return false;
      const filterValue = filter.value?.trim();
      // One filter per column, except Region, which may hold several regions.
      if (!filterValue || filterValue.length > 200 || seen.has(savedViewFilterKey(filter))) return false;
      const allowed = allowedValues[filter.column as Exclude<TaskViewFilterColumn, "ownerName" | "tag" | "region" | "due">];
      if (allowed && !allowed.includes(filterValue)) return false;
      if (filter.column === "due" && !isTaskDueFilterValue(filterValue)) return false;
      seen.add(savedViewFilterKey(filter));
      return true;
    })
    .map((filter) => ({ column: filter.column, value: filter.value.trim() }));
  const options = value.options ?? {};
  return {
    filters,
    searchText: typeof value.searchText === "string" ? value.searchText.slice(0, 500) : "",
    displayMode: value.displayMode === "list" ? "list" : "kanban",
    visibleColumns: [],
    pageSize: TASK_VIEW_PAGE_SIZE,
    options: {
      scope: options.scope === "team" || options.scope === "all" ? options.scope : "mine",
      archiveScope: options.archiveScope === "archived" ? "archived" : "active",
      ...sortToViewOptions(sortFromViewOptions(options, TASK_SORT_OPTIONS, DEFAULT_TASK_SORT), DEFAULT_TASK_SORT),
    },
  };
}

// The view's sort (sortKey/sortDir options; omitted means the default Due date ascending).
export function taskViewSort(configuration: Pick<SavedViewConfiguration, "options">): ListSort {
  return sortFromViewOptions(configuration.options, TASK_SORT_OPTIONS, DEFAULT_TASK_SORT);
}

export function withTaskViewSort(configuration: TaskViewConfiguration, sort: ListSort): TaskViewConfiguration {
  const { sortKey: _key, sortDir: _dir, ...rest } = configuration.options;
  return normalizeTaskViewConfiguration({
    ...configuration,
    options: { ...rest, ...sortToViewOptions(sort, DEFAULT_TASK_SORT) },
  });
}

// Read an exact filter as the page's select value ("all" when unset).
export function taskViewFilter(configuration: TaskViewConfiguration, column: TaskViewFilterColumn) {
  return configuration.filters.find((filter) => filter.column === column)?.value ?? "all";
}

// Set or clear ("all"/empty) one exact filter.
export function withTaskViewFilter(
  configuration: TaskViewConfiguration,
  column: TaskViewFilterColumn,
  value: string,
): TaskViewConfiguration {
  const others = configuration.filters.filter((filter) => filter.column !== column);
  const trimmed = value.trim();
  return normalizeTaskViewConfiguration({
    ...configuration,
    filters: trimmed && trimmed !== "all" ? [...others, { column, value: trimmed }] : others,
  });
}

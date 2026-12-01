import type { SavedViewConfiguration } from "../../../../convex/savedViews.lib";
import {
  DEFAULT_SCHOOL_PAGE_SIZE,
  SCHOOL_PAGE_SIZE_OPTIONS,
  type SchoolPageSize,
} from "./school-pagination.ts";
import {
  sortFromViewOptions,
  sortToViewOptions,
  type ListSort,
} from "../../../../convex/listSort.lib.ts";
import { DEFAULT_SCHOOL_SORT, SCHOOL_SORT_OPTIONS } from "./school-sort.ts";
import { savedViewFilterKey } from "../../../../convex/savedViews.lib.ts";

// Maps the Schools workspace (search, exact filters, page size, Active/Archived scope) onto the
// shared saved-view configuration. "all" in the UI means the filter is absent.

export const SCHOOL_VIEW_FILTER_COLUMNS = ["region", "type", "status", "ownerName"] as const;
export type SchoolViewFilterColumn = (typeof SCHOOL_VIEW_FILTER_COLUMNS)[number];
export type SchoolArchiveScope = "active" | "archived";

export type SchoolViewConfiguration = SavedViewConfiguration & { pageSize: SchoolPageSize };

const ALL = "all";
const validColumns = new Set<string>(SCHOOL_VIEW_FILTER_COLUMNS);

export function createDefaultSchoolViewConfiguration(): SchoolViewConfiguration {
  return {
    filters: [],
    searchText: "",
    displayMode: "table",
    visibleColumns: [],
    pageSize: DEFAULT_SCHOOL_PAGE_SIZE,
    options: { archiveScope: "active" },
  };
}

export function normalizeSchoolViewConfiguration(
  value: Partial<SavedViewConfiguration> | null | undefined,
): SchoolViewConfiguration {
  const defaults = createDefaultSchoolViewConfiguration();
  if (!value) return defaults;
  const seen = new Set<string>();
  const filters = Array.isArray(value.filters)
    ? value.filters
        .filter((filter) => {
          const filterValue = filter?.value?.trim();
          if (!filter || !validColumns.has(filter.column) || !filterValue || filterValue === ALL)
            return false;
          // One filter per column, except Region, which may hold several regions.
          if (seen.has(savedViewFilterKey(filter))) return false;
          seen.add(savedViewFilterKey(filter));
          return true;
        })
        .map((filter) => ({ column: filter.column, value: filter.value.trim() }))
    : [];
  return {
    filters,
    // Not trimmed: the search box is bound to this value while typing.
    searchText: typeof value.searchText === "string" ? value.searchText.slice(0, 500) : "",
    displayMode: "table",
    visibleColumns: [],
    pageSize: SCHOOL_PAGE_SIZE_OPTIONS.includes(value.pageSize as SchoolPageSize)
      ? (value.pageSize as SchoolPageSize)
      : defaults.pageSize,
    options: {
      archiveScope: value.options?.archiveScope === "archived" ? "archived" : "active",
      ...sortToViewOptions(schoolViewSort({ options: value.options ?? {} }), DEFAULT_SCHOOL_SORT),
    },
  };
}

// The view's sort (sortKey/sortDir options; omitted means Recently updated). Applied server-side.
export function schoolViewSort(configuration: Pick<SavedViewConfiguration, "options">): ListSort {
  return sortFromViewOptions(configuration.options, SCHOOL_SORT_OPTIONS, DEFAULT_SCHOOL_SORT);
}

export function withSchoolViewSort<T extends SavedViewConfiguration>(configuration: T, sort: ListSort): T {
  const { sortKey: _key, sortDir: _dir, ...rest } = configuration.options;
  return { ...configuration, options: { ...rest, ...sortToViewOptions(sort, DEFAULT_SCHOOL_SORT) } };
}

export function schoolViewFilter(
  configuration: SavedViewConfiguration,
  column: SchoolViewFilterColumn,
) {
  return configuration.filters.find((filter) => filter.column === column)?.value ?? ALL;
}

export function withSchoolViewFilter<T extends SavedViewConfiguration>(
  configuration: T,
  column: SchoolViewFilterColumn,
  value: string,
): T {
  const remaining = configuration.filters.filter((filter) => filter.column !== column);
  const next = value.trim();
  return {
    ...configuration,
    filters: next && next !== ALL ? [...remaining, { column, value: next }] : remaining,
  };
}

export function schoolViewArchiveScope(configuration: SavedViewConfiguration): SchoolArchiveScope {
  return configuration.options.archiveScope === "archived" ? "archived" : "active";
}

export function withSchoolViewArchiveScope<T extends SavedViewConfiguration>(
  configuration: T,
  archiveScope: SchoolArchiveScope,
): T {
  return { ...configuration, options: { ...configuration.options, archiveScope } };
}

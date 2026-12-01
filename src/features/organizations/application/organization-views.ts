import type { SavedViewConfiguration } from "../../../../convex/savedViews.lib";
import {
  DEFAULT_ORGANIZATION_PAGE_SIZE,
  ORGANIZATION_PAGE_SIZE_OPTIONS,
  type OrganizationPageSize,
} from "./organization-pagination.ts";
import {
  sortFromViewOptions,
  sortToViewOptions,
  type ListSort,
} from "../../../../convex/listSort.lib.ts";
import { DEFAULT_ORGANIZATION_SORT, ORGANIZATION_SORT_OPTIONS } from "./organization-sort.ts";
import { savedViewFilterKey } from "../../../../convex/savedViews.lib.ts";

// Maps the Organizations workspace (search, exact filters, page size, Active/Archived scope) onto the
// shared saved-view configuration. "all" in the UI means the filter is absent.

export const ORGANIZATION_VIEW_FILTER_COLUMNS = ["region", "type", "status", "ownerName"] as const;
export type OrganizationViewFilterColumn = (typeof ORGANIZATION_VIEW_FILTER_COLUMNS)[number];
export type OrganizationArchiveScope = "active" | "archived";

export type OrganizationViewConfiguration = SavedViewConfiguration & { pageSize: OrganizationPageSize };

const ALL = "all";
const validColumns = new Set<string>(ORGANIZATION_VIEW_FILTER_COLUMNS);

export function createDefaultOrganizationViewConfiguration(): OrganizationViewConfiguration {
  return {
    filters: [],
    searchText: "",
    displayMode: "table",
    visibleColumns: [],
    pageSize: DEFAULT_ORGANIZATION_PAGE_SIZE,
    options: { archiveScope: "active" },
  };
}

export function normalizeOrganizationViewConfiguration(
  value: Partial<SavedViewConfiguration> | null | undefined,
): OrganizationViewConfiguration {
  const defaults = createDefaultOrganizationViewConfiguration();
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
    pageSize: ORGANIZATION_PAGE_SIZE_OPTIONS.includes(value.pageSize as OrganizationPageSize)
      ? (value.pageSize as OrganizationPageSize)
      : defaults.pageSize,
    options: {
      archiveScope: value.options?.archiveScope === "archived" ? "archived" : "active",
      ...sortToViewOptions(organizationViewSort({ options: value.options ?? {} }), DEFAULT_ORGANIZATION_SORT),
    },
  };
}

// The view's sort (sortKey/sortDir options; omitted means Recently updated). Applied server-side.
export function organizationViewSort(configuration: Pick<SavedViewConfiguration, "options">): ListSort {
  return sortFromViewOptions(configuration.options, ORGANIZATION_SORT_OPTIONS, DEFAULT_ORGANIZATION_SORT);
}

export function withOrganizationViewSort<T extends SavedViewConfiguration>(configuration: T, sort: ListSort): T {
  const { sortKey: _key, sortDir: _dir, ...rest } = configuration.options;
  return { ...configuration, options: { ...rest, ...sortToViewOptions(sort, DEFAULT_ORGANIZATION_SORT) } };
}

export function organizationViewFilter(
  configuration: SavedViewConfiguration,
  column: OrganizationViewFilterColumn,
) {
  return configuration.filters.find((filter) => filter.column === column)?.value ?? ALL;
}

export function withOrganizationViewFilter<T extends SavedViewConfiguration>(
  configuration: T,
  column: OrganizationViewFilterColumn,
  value: string,
): T {
  const remaining = configuration.filters.filter((filter) => filter.column !== column);
  const next = value.trim();
  return {
    ...configuration,
    filters: next && next !== ALL ? [...remaining, { column, value: next }] : remaining,
  };
}

export function organizationViewArchiveScope(configuration: SavedViewConfiguration): OrganizationArchiveScope {
  return configuration.options.archiveScope === "archived" ? "archived" : "active";
}

export function withOrganizationViewArchiveScope<T extends SavedViewConfiguration>(
  configuration: T,
  archiveScope: OrganizationArchiveScope,
): T {
  return { ...configuration, options: { ...configuration.options, archiveScope } };
}

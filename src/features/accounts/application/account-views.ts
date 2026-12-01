import type { SavedViewConfiguration } from "../../../../convex/savedViews.lib";
import {
  accountFilterColumns,
  type AccountFilter,
  type AccountFilterColumn,
} from "./filter-accounts.ts";
import {
  sortFromViewOptions,
  sortToViewOptions,
  type ListSort,
} from "../../../../convex/listSort.lib.ts";
import { ACCOUNT_SORT_OPTIONS, DEFAULT_ACCOUNT_SORT } from "./account-sort.ts";

// Accounts saved views: exact filters, search, visible table columns, and Active/Archived scope.
// The Accounts list is not paginated and has a single table layout, so those settings are fixed.

export type AccountArchiveScope = "active" | "archived";

export type AccountViewConfiguration = SavedViewConfiguration & {
  filters: AccountFilter[];
  visibleColumns: AccountFilterColumn[];
  options: { archiveScope: AccountArchiveScope; sortKey?: string; sortDir?: string };
};

export const allAccountViewColumns: AccountFilterColumn[] = accountFilterColumns.map((column) => column.key);
const validColumns = new Set<string>(allAccountViewColumns);
const MAX_FILTERS = 25;
const ACCOUNT_VIEW_PAGE_SIZE = 100;

export function createDefaultAccountViewConfiguration(): AccountViewConfiguration {
  return {
    filters: [],
    searchText: "",
    displayMode: "table",
    visibleColumns: [...allAccountViewColumns],
    pageSize: ACCOUNT_VIEW_PAGE_SIZE,
    options: { archiveScope: "active" },
  };
}

export function normalizeAccountViewConfiguration(
  value: Partial<SavedViewConfiguration> | null | undefined,
): AccountViewConfiguration {
  const defaults = createDefaultAccountViewConfiguration();
  if (!value) return defaults;

  const seen = new Set<string>();
  const filters: AccountFilter[] = [];
  for (const filter of Array.isArray(value.filters) ? value.filters : []) {
    const column = filter?.column;
    const filterValue = typeof filter?.value === "string" ? filter.value.trim() : "";
    if (!column || !validColumns.has(column) || !filterValue || seen.has(column)) continue;
    seen.add(column);
    filters.push({ column: column as AccountFilterColumn, value: filterValue });
    if (filters.length >= MAX_FILTERS) break;
  }

  const requestedColumns = Array.isArray(value.visibleColumns) ? value.visibleColumns : null;
  const visibleColumns = requestedColumns
    ? allAccountViewColumns.filter((column) => requestedColumns.includes(column))
    : defaults.visibleColumns;

  return {
    filters,
    searchText: typeof value.searchText === "string" ? value.searchText.slice(0, 500) : "",
    displayMode: "table",
    visibleColumns: visibleColumns.length > 0 ? visibleColumns : defaults.visibleColumns,
    pageSize: ACCOUNT_VIEW_PAGE_SIZE,
    options: {
      archiveScope: value.options?.archiveScope === "archived" ? "archived" : "active",
      ...sortToViewOptions(accountViewSort({ options: value.options ?? {} }), DEFAULT_ACCOUNT_SORT),
    },
  };
}

// The view's sort (sortKey/sortDir options; omitted means Recently updated).
export function accountViewSort(configuration: Pick<SavedViewConfiguration, "options">): ListSort {
  return sortFromViewOptions(configuration.options, ACCOUNT_SORT_OPTIONS, DEFAULT_ACCOUNT_SORT);
}

export function withAccountViewSort(configuration: AccountViewConfiguration, sort: ListSort): AccountViewConfiguration {
  const { sortKey: _key, sortDir: _dir, ...rest } = configuration.options;
  return { ...configuration, options: { ...rest, ...sortToViewOptions(sort, DEFAULT_ACCOUNT_SORT) } };
}

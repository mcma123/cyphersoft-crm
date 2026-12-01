import type { SavedViewConfiguration } from "../../../../convex/savedViews.lib.ts";
import {
  sortFromViewOptions,
  sortToViewOptions,
  type ListSort,
} from "../../../../convex/listSort.lib.ts";
import { DEFAULT_DEMO_SORT, DEMO_SORT_OPTIONS } from "./demo-sort.ts";
import { savedViewFilterKey } from "../../../../convex/savedViews.lib.ts";

// Saved-view mapping for the Demos workspace. Filters mirror `demos.listDemos` arguments.

export const DEMO_VIEW_FILTER_COLUMNS = ["organizationId", "status", "outcome", "type", "salespersonName", "region"] as const;
export type DemoViewFilterColumn = (typeof DEMO_VIEW_FILTER_COLUMNS)[number];
export type DemoDisplayMode = "upcoming" | "board" | "list";

export type DemoViewConfiguration = SavedViewConfiguration & { displayMode: DemoDisplayMode };

export type DemoViewCriteria = {
  search?: string;
  organizationId?: string;
  status?: string;
  outcome?: string;
  type?: string;
  salespersonName?: string;
  // The demo's organization region (matched on the server, ignoring case).
  region?: string;
};

const validColumns = new Set<string>(DEMO_VIEW_FILTER_COLUMNS);

export function createDefaultDemoViewConfiguration(): DemoViewConfiguration {
  return {
    filters: [],
    searchText: "",
    displayMode: "upcoming",
    visibleColumns: [],
    pageSize: 100,
    options: {},
  };
}

export function normalizeDemoViewConfiguration(
  value: Partial<SavedViewConfiguration> | null | undefined,
): DemoViewConfiguration {
  const defaults = createDefaultDemoViewConfiguration();
  if (!value) return defaults;
  const seen = new Set<string>();
  const filters = Array.isArray(value.filters)
    ? value.filters
        .filter((filter) => {
          const column = filter?.column;
          if (!column || !validColumns.has(column) || !filter.value?.trim() || filter.value === "all") return false;
          // One filter per column, except Region, which may hold several regions.
          if (seen.has(savedViewFilterKey(filter))) return false;
          seen.add(savedViewFilterKey(filter));
          return true;
        })
        .map((filter) => ({ column: filter.column, value: filter.value.trim() }))
    : defaults.filters;
  return {
    filters,
    searchText: typeof value.searchText === "string" ? value.searchText.slice(0, 500) : "",
    displayMode:
      value.displayMode === "list" || value.displayMode === "board" ? value.displayMode : "upcoming",
    visibleColumns: [],
    pageSize: 100,
    options: sortToViewOptions(demoViewSort({ options: value.options ?? {} }), DEFAULT_DEMO_SORT),
  };
}

// The view's sort (sortKey/sortDir options; omitted means Scheduled date ascending).
export function demoViewSort(configuration: Pick<SavedViewConfiguration, "options">): ListSort {
  return sortFromViewOptions(configuration.options, DEMO_SORT_OPTIONS, DEFAULT_DEMO_SORT);
}

export function withDemoViewSort<T extends Pick<SavedViewConfiguration, "options">>(configuration: T, sort: ListSort): T {
  const { sortKey: _key, sortDir: _dir, ...rest } = configuration.options;
  return { ...configuration, options: { ...rest, ...sortToViewOptions(sort, DEFAULT_DEMO_SORT) } };
}

// The query arguments for a configuration ("all" / absent means no filter).
export function demoViewCriteria(configuration: Pick<SavedViewConfiguration, "filters" | "searchText">) {
  const criteria: DemoViewCriteria = {};
  const search = configuration.searchText.trim();
  if (search) criteria.search = search;
  for (const filter of configuration.filters) {
    if (validColumns.has(filter.column) && filter.value && filter.value !== "all") {
      criteria[filter.column as DemoViewFilterColumn] = filter.value;
    }
  }
  return criteria;
}

export function demoFilterValue(configuration: Pick<SavedViewConfiguration, "filters">, column: DemoViewFilterColumn) {
  return configuration.filters.find((filter) => filter.column === column)?.value ?? "all";
}

// Sets (or clears with "all"/empty) one exact filter, keeping the others.
export function withDemoFilter<T extends Pick<SavedViewConfiguration, "filters">>(
  configuration: T,
  column: DemoViewFilterColumn,
  value: string,
): T {
  const filters = configuration.filters.filter((filter) => filter.column !== column);
  if (value && value !== "all") filters.push({ column, value });
  return { ...configuration, filters };
}

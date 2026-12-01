import { dealFilterColumns, type DealFilter, type DealFilterColumn } from "./filter-deals.ts";
import { DEFAULT_DEAL_SORT, normalizeDealSort } from "./deal-sort.ts";
import { savedViewFilterKey } from "../../../../convex/savedViews.lib.ts";
import { MAX_DEAL_FILTERS } from "../../../../convex/dealFilters.lib.ts";
import type { ListSort } from "../../../../convex/listSort.lib.ts";
import { normalizeAddedPeriod, type AddedPeriod } from "../../../../convex/addedPeriod.lib.ts";

export type DealDisplayMode = "table" | "kanban";

export type DealViewConfiguration = {
  filters: DealFilter[];
  searchText: string;
  displayMode: DealDisplayMode;
  visibleColumns: DealFilterColumn[];
  sort: ListSort;
  // "Date added" period from the Sort menu; "any" means no date filter.
  addedPeriod: AddedPeriod;
};

export const allDealViewColumns = dealFilterColumns.map((column) => column.key);
const validColumns = new Set<DealFilterColumn>(allDealViewColumns);

export function createDefaultDealViewConfiguration(): DealViewConfiguration {
  return {
    filters: [],
    searchText: "",
    displayMode: "table",
    visibleColumns: [...allDealViewColumns],
    sort: { ...DEFAULT_DEAL_SORT },
    addedPeriod: "any",
  };
}

export function normalizeDealViewConfiguration(
  value: Partial<DealViewConfiguration> | null | undefined,
): DealViewConfiguration {
  const defaults = createDefaultDealViewConfiguration();
  if (!value) return defaults;

  // One filter per column, except Region, which may hold several regions.
  const seenFilters = new Set<string>();
  const filters = Array.isArray(value.filters)
    ? value.filters
        .filter((filter): filter is DealFilter => {
          if (!filter || !validColumns.has(filter.column) || !filter.value?.trim()) return false;
          if (seenFilters.has(savedViewFilterKey(filter))) return false;
          seenFilters.add(savedViewFilterKey(filter));
          return true;
        })
        .slice(0, MAX_DEAL_FILTERS)
        .map((filter) => ({ column: filter.column, value: filter.value.trim() }))
    : defaults.filters;

  const visibleColumns = Array.isArray(value.visibleColumns)
    ? allDealViewColumns.filter((column) => value.visibleColumns?.includes(column))
    : defaults.visibleColumns;

  return {
    filters,
    searchText: typeof value.searchText === "string" ? value.searchText.slice(0, 500) : "",
    displayMode: value.displayMode === "kanban" ? "kanban" : "table",
    visibleColumns: visibleColumns.length > 0 ? visibleColumns : defaults.visibleColumns,
    sort: normalizeDealSort(value.sort),
    addedPeriod: normalizeAddedPeriod(value.addedPeriod),
  };
}

/**
 * Whether two view configurations are the same once normalized. Saved views save manually, so a
 * view has unsaved changes while its draft differs from what is stored.
 */
export function sameDealViewConfiguration(left: DealViewConfiguration, right: DealViewConfiguration) {
  return (
    JSON.stringify(normalizeDealViewConfiguration(left)) ===
    JSON.stringify(normalizeDealViewConfiguration(right))
  );
}

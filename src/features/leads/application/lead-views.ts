import { leadFilterColumns, leadListFilterableColumns, type LeadFilter, type LeadFilterColumn, type LeadFilterField } from "./filter-leads.ts";
import {
  DEFAULT_LEAD_PAGE_SIZE,
  LEAD_PAGE_SIZE_OPTIONS,
  type LeadPageSize,
} from "./lead-pagination.ts";
import { DEFAULT_LEAD_SORT, normalizeLeadSort } from "./lead-sort.ts";
import { savedViewFilterKey } from "../../../../convex/savedViews.lib.ts";
import type { ListSort } from "../../../../convex/listSort.lib.ts";
import { normalizeAddedPeriod, type AddedPeriod } from "../../../../convex/addedPeriod.lib.ts";

export type LeadDisplayMode = "table" | "kanban";

export type LeadViewConfiguration = {
  filters: LeadFilter[];
  searchText: string;
  displayMode: LeadDisplayMode;
  visibleColumns: LeadFilterColumn[];
  pageSize: LeadPageSize;
  sort: ListSort;
  // "Date added" period from the Sort menu; "any" means no date filter.
  addedPeriod: AddedPeriod;
};

export const allLeadViewColumns = leadFilterColumns.map((column) => column.key);
const validColumns = new Set<LeadFilterColumn>(allLeadViewColumns);
const validFilterFields = new Set<LeadFilterField>(leadListFilterableColumns.map((column) => column.key));

export function createDefaultLeadViewConfiguration(): LeadViewConfiguration {
  return {
    filters: [],
    searchText: "",
    displayMode: "table",
    visibleColumns: [...allLeadViewColumns],
    pageSize: DEFAULT_LEAD_PAGE_SIZE,
    sort: { ...DEFAULT_LEAD_SORT },
    addedPeriod: "any",
  };
}

export function normalizeLeadViewConfiguration(
  value: Partial<LeadViewConfiguration> | null | undefined,
): LeadViewConfiguration {
  const defaults = createDefaultLeadViewConfiguration();
  if (!value) return defaults;

  // One filter per column, except Region, which may hold several regions.
  const seenFilters = new Set<string>();
  const filters = Array.isArray(value.filters)
    ? value.filters
        .filter((filter): filter is LeadFilter => {
          if (!filter || !validFilterFields.has(filter.column)) return false;
          if (filter.operator === "isBlank") {
            if (filter.value !== "") return false;
          } else if (filter.operator || filter.column === "notes" || !filter.value?.trim()) return false;
          if (seenFilters.has(savedViewFilterKey(filter))) return false;
          seenFilters.add(savedViewFilterKey(filter));
          return true;
        })
        .slice(0, 25)
        .map((filter) => ({
          column: filter.column,
          value: filter.operator === "isBlank" ? "" : filter.value.trim(),
          ...(filter.operator === "isBlank" ? { operator: "isBlank" as const } : {}),
        }))
    : defaults.filters;

  const visibleColumns = Array.isArray(value.visibleColumns)
    ? allLeadViewColumns.filter((column) => value.visibleColumns?.includes(column))
    : defaults.visibleColumns;

  return {
    filters,
    searchText: typeof value.searchText === "string" ? value.searchText.slice(0, 500) : "",
    displayMode: value.displayMode === "kanban" ? "kanban" : "table",
    visibleColumns: visibleColumns.length > 0 ? visibleColumns : defaults.visibleColumns,
    pageSize: LEAD_PAGE_SIZE_OPTIONS.includes(value.pageSize as LeadPageSize)
      ? (value.pageSize as LeadPageSize)
      : defaults.pageSize,
    sort: normalizeLeadSort(value.sort),
    addedPeriod: normalizeAddedPeriod(value.addedPeriod),
  };
}

/**
 * Whether two view configurations are the same once normalized. Saved views save manually, so a
 * view has unsaved changes while its draft differs from what is stored.
 */
export function sameLeadViewConfiguration(left: LeadViewConfiguration, right: LeadViewConfiguration) {
  return (
    JSON.stringify(normalizeLeadViewConfiguration(left)) ===
    JSON.stringify(normalizeLeadViewConfiguration(right))
  );
}

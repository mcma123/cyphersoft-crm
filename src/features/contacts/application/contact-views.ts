import type { SavedViewConfiguration } from "../../../../convex/savedViews.lib";
import {
  sortFromViewOptions,
  sortToViewOptions,
  type ListSort,
} from "../../../../convex/listSort.lib.ts";
import { CONTACT_SORT_OPTIONS, DEFAULT_CONTACT_SORT } from "./contact-sort.ts";
import { savedViewFilterKey } from "../../../../convex/savedViews.lib.ts";

// Contacts saved-view configuration: exact filters, search, and the Active/Archived scope.
export const CONTACT_VIEW_FILTER_COLUMNS = ["accountId", "organizationId", "contactRole", "ownerName", "region"] as const;
export type ContactViewFilterColumn = (typeof CONTACT_VIEW_FILTER_COLUMNS)[number];

export type ContactViewConfiguration = SavedViewConfiguration;

export type ContactViewCriteria = {
  search: string;
  accountId?: string;
  organizationId?: string;
  contactRole?: string;
  ownerName?: string;
  // The contact's province, else its organization's region (matched on the server, ignoring case).
  region?: string;
  archiveScope: "active" | "archived";
};

export function createDefaultContactViewConfiguration(): ContactViewConfiguration {
  return {
    filters: [],
    searchText: "",
    displayMode: "table",
    visibleColumns: [],
    pageSize: 100,
    options: { archiveScope: "active" },
  };
}

export function normalizeContactViewConfiguration(
  value: Partial<SavedViewConfiguration> | null | undefined,
): ContactViewConfiguration {
  const defaults = createDefaultContactViewConfiguration();
  if (!value) return defaults;
  const seen = new Set<string>();
  const filters = (Array.isArray(value.filters) ? value.filters : [])
    .filter((filter) => {
      if (!filter || !(CONTACT_VIEW_FILTER_COLUMNS as readonly string[]).includes(filter.column)) return false;
      // One filter per column, except Region, which may hold several regions.
      if (!filter.value?.trim() || filter.value === "all" || seen.has(savedViewFilterKey(filter))) return false;
      seen.add(savedViewFilterKey(filter));
      return true;
    })
    .map((filter) => ({ column: filter.column, value: filter.value.trim() }));
  return {
    filters,
    searchText: typeof value.searchText === "string" ? value.searchText.slice(0, 500) : "",
    displayMode: "table",
    visibleColumns: [],
    pageSize: 100,
    options: {
      archiveScope: value.options?.archiveScope === "archived" ? "archived" : "active",
      ...sortToViewOptions(contactViewSort({ options: value.options ?? {} }), DEFAULT_CONTACT_SORT),
    },
  };
}

// The view's sort (sortKey/sortDir options; omitted means Recently updated).
export function contactViewSort(configuration: Pick<SavedViewConfiguration, "options">): ListSort {
  return sortFromViewOptions(configuration.options, CONTACT_SORT_OPTIONS, DEFAULT_CONTACT_SORT);
}

export function withContactViewSort(configuration: ContactViewConfiguration, sort: ListSort): ContactViewConfiguration {
  const { sortKey: _key, sortDir: _dir, ...rest } = configuration.options;
  return { ...configuration, options: { ...rest, ...sortToViewOptions(sort, DEFAULT_CONTACT_SORT) } };
}

export function contactViewCriteria(configuration: ContactViewConfiguration): ContactViewCriteria {
  const value = (column: ContactViewFilterColumn) =>
    configuration.filters.find((filter) => filter.column === column)?.value || undefined;
  return {
    search: configuration.searchText.trim(),
    accountId: value("accountId"),
    organizationId: value("organizationId"),
    contactRole: value("contactRole"),
    ownerName: value("ownerName"),
    region: value("region"),
    archiveScope: configuration.options.archiveScope === "archived" ? "archived" : "active",
  };
}

// Sets or clears ("all"/empty) one exact filter, keeping the others.
export function withContactFilter(
  configuration: ContactViewConfiguration,
  column: ContactViewFilterColumn,
  value: string,
): ContactViewConfiguration {
  const filters = configuration.filters.filter((filter) => filter.column !== column);
  if (value && value !== "all") filters.push({ column, value });
  return { ...configuration, filters };
}

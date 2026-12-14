// Shared rules for private saved list views in Tasks, Organizations, Contacts, and Demos.
// Dependency-free: also imported by the browser and tests. Leads and Deals keep their own tables.

export const SAVED_VIEW_MODULES = ["tasks", "organizations", "contacts", "demos"] as const;
export type SavedViewModule = (typeof SAVED_VIEW_MODULES)[number];

export type SavedViewFilter = { column: string; value: string };

export type SavedViewConfiguration = {
  filters: SavedViewFilter[];
  searchText: string;
  displayMode: string;
  visibleColumns: string[];
  pageSize: number;
  options: Record<string, string>;
};

export const MAX_SAVED_VIEW_FILTERS = 25;
export const MAX_SAVED_VIEW_OPTIONS = 20;
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;

export function isSavedViewModule(value: string): value is SavedViewModule {
  return (SAVED_VIEW_MODULES as readonly string[]).includes(value);
}

export function normalizeSavedViewName(value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Enter a name for this view." } as const;
  if (name.length > 80) return { ok: false, error: "View names cannot exceed 80 characters." } as const;
  return { ok: true, name } as const;
}

// Server-side shape validation; each module's client normalizer decides which keys it understands.
export function validateSavedViewConfiguration(configuration: SavedViewConfiguration) {
  const fail = (error: string) => ({ ok: false as const, error });
  if (configuration.filters.length > MAX_SAVED_VIEW_FILTERS)
    return fail(`A view cannot contain more than ${MAX_SAVED_VIEW_FILTERS} filters.`);
  const seen = new Set<string>();
  for (const filter of configuration.filters) {
    if (!KEY_PATTERN.test(filter.column)) return fail("A view filter uses an invalid column.");
    if (!filter.value.trim() || filter.value.length > 200) return fail("View filters need a value of 200 characters or fewer.");
    // Only Region may repeat (several regions; any matches), once per value.
    const key = REPEATABLE_VIEW_FILTER_COLUMNS.includes(filter.column)
      ? `${filter.column}|${filter.value.trim().toLowerCase()}`
      : filter.column;
    if (seen.has(key)) return fail("A view cannot filter the same column more than once.");
    seen.add(key);
  }
  if (configuration.searchText.length > 500) return fail("View search text cannot exceed 500 characters.");
  if (!/^[a-z][a-z-]{0,19}$/.test(configuration.displayMode)) return fail("Invalid view display mode.");
  if (configuration.visibleColumns.length > 60 || configuration.visibleColumns.some((column) => !KEY_PATTERN.test(column)))
    return fail("Invalid view columns.");
  if (new Set(configuration.visibleColumns).size !== configuration.visibleColumns.length)
    return fail("View columns cannot be duplicated.");
  if (!Number.isInteger(configuration.pageSize) || configuration.pageSize < 1 || configuration.pageSize > 500)
    return fail("Invalid view page size.");
  const optionEntries = Object.entries(configuration.options);
  if (optionEntries.length > MAX_SAVED_VIEW_OPTIONS) return fail("A view has too many options.");
  for (const [key, value] of optionEntries) {
    if (!KEY_PATTERN.test(key) || value.length > 200) return fail("A view option is invalid.");
  }
  const validated: SavedViewConfiguration = {
    filters: configuration.filters.map((filter) => ({ column: filter.column, value: filter.value.trim() })),
    searchText: configuration.searchText.trim(),
    displayMode: configuration.displayMode,
    visibleColumns: [...configuration.visibleColumns],
    pageSize: configuration.pageSize,
    options: { ...configuration.options },
  };
  return { ok: true, configuration: validated } as { ok: true; configuration: SavedViewConfiguration };
}

export function filterValue(configuration: Pick<SavedViewConfiguration, "filters">, column: string) {
  return configuration.filters.find((filter) => filter.column === column)?.value;
}

/** Every value of a column (Region may hold several). */
export function filterValues(configuration: Pick<SavedViewConfiguration, "filters">, column: string) {
  return configuration.filters.filter((filter) => filter.column === column).map((filter) => filter.value);
}

/** Filter columns that may appear more than once in a view: several regions, any of which matches. */
export const REPEATABLE_VIEW_FILTER_COLUMNS: readonly string[] = ["region"];

/**
 * Whether two configurations store the same thing (module option key order ignored). Saved views
 * save manually, so a view has unsaved changes while its draft differs from what is stored.
 */
export function sameSavedViewConfiguration(left: SavedViewConfiguration, right: SavedViewConfiguration) {
  const stable = (configuration: SavedViewConfiguration) =>
    JSON.stringify({
      filters: configuration.filters.map((filter) => ({ column: filter.column, value: filter.value })),
      searchText: configuration.searchText,
      displayMode: configuration.displayMode,
      visibleColumns: [...configuration.visibleColumns],
      pageSize: configuration.pageSize,
      options: Object.fromEntries(
        Object.entries(configuration.options).sort(([a], [b]) => a.localeCompare(b)),
      ),
    });
  return stable(left) === stable(right);
}

/**
 * Dedupe key for a view filter: the column, except Region (which may hold several values) is keyed
 * by column and value, ignoring case. Used by every module's client normalizer.
 */
export function savedViewFilterKey(filter: { column: string; value: string; operator?: "isBlank" }) {
  return REPEATABLE_VIEW_FILTER_COLUMNS.includes(filter.column)
    ? `${filter.column}|${filter.operator === "isBlank" ? "(blank)" : filter.value.trim().toLowerCase()}`
    : filter.column;
}

// Region for list filters: the record's own value, else its linked organization's region.
// Import-free so Node tests and the browser can load it.

export function resolveRegion(own: string | null | undefined, organizationRegion?: string | null) {
  return own?.trim() || organizationRegion?.trim() || "";
}

/** Region filter match, ignoring case and surrounding spaces ("Gauteng" = "gauteng "). */
export function sameRegion(value: string | null | undefined, filter: string | null | undefined) {
  return (value?.trim().toLowerCase() ?? "") === (filter?.trim().toLowerCase() ?? "");
}

/** Distinct regions for a filter dropdown, ignoring case (the first spelling seen is kept), sorted. */
export function distinctRegions(values: Iterable<string | null | undefined>) {
  const byKey = new Map<string, string>();
  for (const value of values) {
    const region = value?.trim();
    if (region && !byKey.has(region.toLowerCase())) byKey.set(region.toLowerCase(), region);
  }
  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
}

export function hasRegionFilter(filters: ReadonlyArray<{ column: string }>) {
  return filters.some((filter) => filter.column === "region");
}

// Region filters may hold several regions (e.g. "Vaal", "Vaal Triangle"): a record matches any of them.

/** True when no regions are picked, or the value equals any picked region (ignoring case/spaces). */
export function matchesAnyRegion(value: string | null | undefined, regions: readonly string[]) {
  const picked = regions.filter((region) => region.trim());
  return picked.length === 0 || picked.some((region) => sameRegion(value, region));
}

/** The picked regions in a `{ column, value }` filter list. */
export function regionValues(filters: ReadonlyArray<{ column: string; value: string }>) {
  return filters.filter((filter) => filter.column === "region").map((filter) => filter.value);
}

/** Columns that may appear more than once in a filter list (any value matches). */
export const REPEATABLE_FILTER_COLUMNS: readonly string[] = ["region"];

/**
 * Filters grouped by column: every column must match, and a column with several entries (only
 * Region) matches when any of its values does.
 */
export function matchesFilterGroups<F extends { column: string }>(
  filters: readonly F[],
  matchOne: (filter: F) => boolean,
) {
  const groups = new Map<string, F[]>();
  for (const filter of filters) groups.set(filter.column, [...(groups.get(filter.column) ?? []), filter]);
  return Array.from(groups.values()).every((group) => group.some(matchOne));
}

/**
 * Keeps the first entry per column, except repeatable columns (Region), which keep every distinct
 * value (ignoring case and surrounding spaces). Empty values are dropped.
 */
export function dedupeRepeatableFilters<F extends { column: string; value: string; operator?: "isBlank" }>(
  filters: readonly F[],
  repeatable: readonly string[] = REPEATABLE_FILTER_COLUMNS,
) {
  const seen = new Set<string>();
  return filters.filter((filter) => {
    if (!filter.value.trim() && !(filter.operator === "isBlank" && filter.value === "")) return false;
    const key = repeatable.includes(filter.column)
      ? `${filter.column}\u0000${filter.operator === "isBlank" ? "(blank)" : filter.value.trim().toLowerCase()}`
      : filter.column;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** True when a filter list repeats a column that may not repeat, or repeats a value. */
export function hasInvalidRepeatedFilters(
  filters: ReadonlyArray<{ column: string; value: string; operator?: "isBlank" }>,
  repeatable: readonly string[] = REPEATABLE_FILTER_COLUMNS,
) {
  return dedupeRepeatableFilters(filters, repeatable).length !== filters.length;
}

/** Picked regions from a query's `regions` list plus the older single `region` argument, deduped. */
export function pickedRegions(region?: string | null, regions?: readonly string[] | null) {
  return distinctRegions([...(regions ?? []), region ?? ""]);
}

/** The filter list with its Region entries replaced by one entry per picked region (in place of the first). */
export function withRegionValues<F extends { column: string; value: string }>(
  filters: readonly F[],
  regions: readonly string[],
): F[] {
  // Picked order kept; the same region typed twice in different case counts once.
  const seen = new Set<string>();
  const picked = regions
    .map((region) => region.trim())
    .filter((region) => region && !seen.has(region.toLowerCase()) && seen.add(region.toLowerCase()));
  const index = filters.findIndex((filter) => filter.column === "region");
  const rest = filters.filter((filter) => filter.column !== "region");
  const entries = picked.map((value) => ({ column: "region", value }) as F);
  const at = index < 0 ? rest.length : filters.slice(0, index).filter((filter) => filter.column !== "region").length;
  return [...rest.slice(0, at), ...entries, ...rest.slice(at)];
}

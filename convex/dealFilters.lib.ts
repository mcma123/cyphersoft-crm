export const DEAL_FILTER_COLUMNS = [
  "name",
  "account",
  // The linked lead's Region, else the deal's (or lead's) organization region; set by mapDeal.
  "region",
  "contactName",
  "stage",
  "status",
  "value",
  "probability",
  "closeDate",
  "owner",
  "leadSource",
  "lastContactedAt",
  "lossReason",
  "description",
  "tag",
] as const;

export type DealFilterColumn = (typeof DEAL_FILTER_COLUMNS)[number];

/** Most active deal filters: one per column plus extra Region values (Region may repeat). */
export const MAX_DEAL_FILTERS = 40;

export type DealFilter = {
  column: DealFilterColumn;
  value: string;
};

function normalizeFilterValue(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).trim().toLocaleLowerCase();
}

export function matchesDealFilters<T extends Record<DealFilterColumn, unknown>>(
  deal: T,
  filters: readonly DealFilter[],
) {
  // Every column must match; a repeated column (Region) matches when any of its values does.
  return matchesEachColumn(
    filters,
    (filter) => normalizeFilterValue(deal[filter.column]) === normalizeFilterValue(filter.value),
  );
}

/**
 * Filters grouped by column: every column must match, and a repeated column (only Region may
 * repeat) matches when any of its values does. Same rule as matchesFilterGroups in region.lib.ts;
 * kept here so this file stays import-free for Node tests.
 */
export function matchesEachColumn<F extends { column: string }>(
  filters: readonly F[],
  matchOne: (filter: F) => boolean,
) {
  const columns = new Set(filters.map((filter) => filter.column));
  return Array.from(columns).every((column) =>
    filters.some((filter) => filter.column === column && matchOne(filter)),
  );
}

export function filterDealsExact<T extends Record<DealFilterColumn, unknown>>(
  deals: readonly T[],
  filters: readonly DealFilter[],
) {
  if (filters.length === 0) return [...deals];
  return deals.filter((deal) => matchesDealFilters(deal, filters));
}

const DEAL_SEARCH_FIELDS = [
  "name",
  "account",
  "contactName",
  "contactEmail",
  "owner",
  "stage",
  "status",
  "leadSource",
] as const;

export function searchDeals<T extends Record<(typeof DEAL_SEARCH_FIELDS)[number], unknown>>(
  deals: readonly T[],
  search: string,
) {
  const needle = normalizeFilterValue(search);
  if (!needle) return [...deals];

  return deals.filter((deal) =>
    DEAL_SEARCH_FIELDS.some((field) => normalizeFilterValue(deal[field]).includes(needle)),
  );
}

// Shared list sorting for every CRM module (Leads, Deals, Tasks, Contacts, Organizations, Accounts, Demos,
// Quotes, Products, Forecast). Dependency-free: imported by Convex queries, the browser, and tests.

export type SortDirection = "asc" | "desc";
export type SortValueKind = "date" | "text" | "number";

export type SortOption = {
  key: string;
  label: string;
  kind: SortValueKind;
  defaultDir: SortDirection;
};

export type ListSort = { key: string; dir: SortDirection };

export type SortValue = string | number | null | undefined;
export type SortAccessors<T> = Record<string, (record: T) => SortValue>;

// Common options every module offers; modules append their own.
export const RECENTLY_UPDATED_OPTION: SortOption = { key: "updatedAt", label: "Recently updated", kind: "date", defaultDir: "desc" };
export const RECENTLY_ADDED_OPTION: SortOption = { key: "createdAt", label: "Date added", kind: "date", defaultDir: "desc" };
export const NAME_OPTION: SortOption = { key: "name", label: "Name", kind: "text", defaultDir: "asc" };

export const DEFAULT_LIST_SORT: ListSort = { key: "updatedAt", dir: "desc" };

export function isSortDirection(value: unknown): value is SortDirection {
  return value === "asc" || value === "desc";
}

export function directionLabel(kind: SortValueKind, dir: SortDirection) {
  if (kind === "text") return dir === "asc" ? "A → Z" : "Z → A";
  if (kind === "number") return dir === "asc" ? "Low → high" : "High → low";
  return dir === "asc" ? "Oldest first" : "Newest first";
}

export function sameListSort(a: ListSort, b: ListSort) {
  return a.key === b.key && a.dir === b.dir;
}

// Accepts untrusted input (saved view options, query args, localStorage) and falls back when invalid.
export function normalizeListSort(value: unknown, options: readonly SortOption[], fallback: ListSort): ListSort {
  if (!value || typeof value !== "object") return fallback;
  const candidate = value as { key?: unknown; dir?: unknown };
  const option = options.find((item) => item.key === candidate.key);
  if (!option) return fallback;
  return { key: option.key, dir: isSortDirection(candidate.dir) ? candidate.dir : option.defaultDir };
}

// Saved views (crm_saved_views) store the sort inside their string `options` record.
export const SORT_KEY_OPTION = "sortKey";
export const SORT_DIR_OPTION = "sortDir";

export function sortFromViewOptions(options: Record<string, string> | undefined, sortOptions: readonly SortOption[], fallback: ListSort) {
  if (!options?.[SORT_KEY_OPTION]) return fallback;
  return normalizeListSort({ key: options[SORT_KEY_OPTION], dir: options[SORT_DIR_OPTION] }, sortOptions, fallback);
}

export function sortToViewOptions(sort: ListSort, fallback: ListSort): Record<string, string> {
  return sameListSort(sort, fallback) ? {} : { [SORT_KEY_OPTION]: sort.key, [SORT_DIR_OPTION]: sort.dir };
}

function isEmpty(value: SortValue) {
  return value === null || value === undefined || value === "" || (typeof value === "number" && Number.isNaN(value));
}

// Empty values always sort last, whichever direction is chosen.
export function compareSortValues(a: SortValue, b: SortValue, kind: SortValueKind, dir: SortDirection) {
  const aEmpty = isEmpty(a);
  const bEmpty = isEmpty(b);
  if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1;
  let result: number;
  if (kind === "number") {
    result = Number(a) - Number(b);
  } else if (kind === "text") {
    result = String(a).localeCompare(String(b), undefined, { sensitivity: "base", numeric: true });
  } else {
    result = String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  }
  return dir === "asc" ? result : -result;
}

type TieBreakable = { updatedAt?: unknown; _id?: unknown; id?: unknown };

function tieBreak(a: TieBreakable, b: TieBreakable) {
  const updated = compareSortValues(
    typeof a.updatedAt === "string" ? a.updatedAt : undefined,
    typeof b.updatedAt === "string" ? b.updatedAt : undefined,
    "date",
    "desc",
  );
  if (updated !== 0) return updated;
  const aId = String(a._id ?? a.id ?? "");
  const bId = String(b._id ?? b.id ?? "");
  return aId < bId ? -1 : aId > bId ? 1 : 0;
}

// Returns a new array; ties fall back to most recently updated, then id, so pages stay deterministic.
export function sortRecords<T>(
  records: readonly T[],
  sort: ListSort,
  options: readonly SortOption[],
  accessors: SortAccessors<T>,
): T[] {
  const option = options.find((item) => item.key === sort.key);
  const accessor = option ? accessors[option.key] : undefined;
  if (!option || !accessor) return [...records];
  return records
    .map((record) => ({ record, value: accessor(record) }))
    .sort(
      (a, b) =>
        compareSortValues(a.value, b.value, option.kind, sort.dir) ||
        tieBreak(a.record as TieBreakable, b.record as TieBreakable),
    )
    .map((entry) => entry.record);
}

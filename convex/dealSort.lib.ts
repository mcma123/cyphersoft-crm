// Deal list sort options, shared by the Deals UI and `dealViews` validation.
// Dependency-free at runtime (type-only imports) so Convex, the browser, and node tests can load it.
import type { ListSort, SortOption } from "./listSort.lib";

export const DEAL_SORT_OPTIONS: readonly SortOption[] = [
  { key: "updatedAt", label: "Recently updated", kind: "date", defaultDir: "desc" },
  { key: "createdAt", label: "Date added", kind: "date", defaultDir: "desc" },
  { key: "name", label: "Name", kind: "text", defaultDir: "asc" },
  { key: "account", label: "Account", kind: "text", defaultDir: "asc" },
  { key: "value", label: "Value", kind: "number", defaultDir: "desc" },
  { key: "closeDate", label: "Close date", kind: "date", defaultDir: "asc" },
  { key: "probability", label: "Probability", kind: "number", defaultDir: "desc" },
  { key: "lastActivityAt", label: "Last activity", kind: "date", defaultDir: "desc" },
];

export const DEFAULT_DEAL_SORT: ListSort = { key: "updatedAt", dir: "desc" };

export function isDealSortKey(key: string) {
  return DEAL_SORT_OPTIONS.some((option) => option.key === key);
}

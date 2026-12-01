// Campaigns opportunity sort options and accessors for `forecast.listOpportunitiesPage`.
// Dependency-free at runtime (type-only imports) so Convex, the browser, and node tests can load it.
import type { ListSort, SortAccessors, SortOption } from "./listSort.lib";

export const FORECAST_SORT_OPTIONS: readonly SortOption[] = [
  { key: "updatedAt", label: "Recently updated", kind: "date", defaultDir: "desc" },
  { key: "createdAt", label: "Date added", kind: "date", defaultDir: "desc" },
  { key: "name", label: "Organization name", kind: "text", defaultDir: "asc" },
  { key: "value", label: "Value", kind: "number", defaultDir: "desc" },
  { key: "probability", label: "Probability", kind: "number", defaultDir: "desc" },
  { key: "lastActivityAt", label: "Last contact", kind: "date", defaultDir: "desc" },
  { key: "closeDate", label: "Close date", kind: "date", defaultDir: "asc" },
];

export const DEFAULT_FORECAST_SORT: ListSort = { key: "updatedAt", dir: "desc" };

export type SortableForecastOpportunity = {
  id: string;
  account: string;
  name: string;
  value: number;
  probability: number;
  closeDate?: string | null;
  lastActivityAt?: string | null;
  createdAt?: string | null;
  updatedAt: string;
};

// The Campaigns table leads with the organization (account), so "Organization name" sorts by account.
export const FORECAST_SORT_ACCESSORS: SortAccessors<SortableForecastOpportunity> = {
  updatedAt: (item) => item.updatedAt,
  createdAt: (item) => item.createdAt,
  name: (item) => item.account || item.name,
  value: (item) => item.value,
  probability: (item) => item.probability,
  lastActivityAt: (item) => item.lastActivityAt,
  closeDate: (item) => item.closeDate,
};

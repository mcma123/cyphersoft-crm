import {
  DEFAULT_LIST_SORT,
  NAME_OPTION,
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  type ListSort,
  type SortAccessors,
  type SortOption,
} from "../../../../convex/listSort.lib.ts";

// Accounts sort. The list is not paginated, so the page sorts client-side.
export const ACCOUNT_SORT_OPTIONS: readonly SortOption[] = [
  RECENTLY_UPDATED_OPTION,
  RECENTLY_ADDED_OPTION,
  NAME_OPTION,
  { key: "totalValueZar", label: "Total value", kind: "number", defaultDir: "desc" },
  { key: "openDeals", label: "Open deals", kind: "number", defaultDir: "desc" },
  { key: "lastContactAt", label: "Last contact", kind: "date", defaultDir: "desc" },
];

export const DEFAULT_ACCOUNT_SORT: ListSort = DEFAULT_LIST_SORT;

export type SortableAccount = {
  name: string;
  totalValueZar: number;
  openDeals: number;
  lastContactAt: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export const ACCOUNT_SORT_ACCESSORS: SortAccessors<SortableAccount> = {
  updatedAt: (account) => account.updatedAt,
  createdAt: (account) => account.createdAt,
  name: (account) => account.name,
  totalValueZar: (account) => account.totalValueZar,
  openDeals: (account) => account.openDeals,
  lastContactAt: (account) => account.lastContactAt || null,
};

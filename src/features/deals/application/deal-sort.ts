import {
  normalizeListSort,
  sortRecords,
  type ListSort,
  type SortAccessors,
} from "../../../../convex/listSort.lib.ts";
import { DEAL_SORT_OPTIONS, DEFAULT_DEAL_SORT } from "../../../../convex/dealSort.lib.ts";

export { DEAL_SORT_OPTIONS, DEFAULT_DEAL_SORT };

// Deals load the complete pipeline from `deals.getOverview`, so sorting is applied client-side
// to table rows and to the cards inside each Kanban stage column.
export type SortableDeal = {
  id: string;
  name: string;
  account: string;
  value: number;
  probability: number;
  closeDate: string;
  lastActivityAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export const DEAL_SORT_ACCESSORS: SortAccessors<SortableDeal> = {
  updatedAt: (deal) => deal.updatedAt,
  createdAt: (deal) => deal.createdAt,
  name: (deal) => deal.name,
  account: (deal) => deal.account,
  value: (deal) => deal.value,
  closeDate: (deal) => deal.closeDate,
  probability: (deal) => deal.probability,
  // The Deals "Last Contact" column shows the latest update to the Deal or its Lead.
  lastActivityAt: (deal) => deal.lastActivityAt,
};

export function normalizeDealSort(value: unknown): ListSort {
  return normalizeListSort(value, DEAL_SORT_OPTIONS, DEFAULT_DEAL_SORT);
}

export function sortDeals<T extends SortableDeal>(deals: readonly T[], sort: ListSort): T[] {
  return sortRecords(deals, sort, DEAL_SORT_OPTIONS, DEAL_SORT_ACCESSORS as SortAccessors<T>);
}

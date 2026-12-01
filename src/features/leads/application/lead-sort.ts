import {
  DEFAULT_LIST_SORT,
  normalizeListSort,
  type ListSort,
} from "../../../../convex/listSort.lib.ts";
import { LEAD_SORT_OPTIONS, leadSortAccessors } from "../../../../convex/leadSort.lib.ts";

// Leads are sorted server-side (`leads.listLeadsPage` / `leads.listLeadIds`); the table and the
// Kanban columns render the returned page in that order.
export { LEAD_SORT_OPTIONS, leadSortAccessors };

export const DEFAULT_LEAD_SORT: ListSort = DEFAULT_LIST_SORT;

export function normalizeLeadSort(value: unknown): ListSort {
  return normalizeListSort(value, LEAD_SORT_OPTIONS, DEFAULT_LEAD_SORT);
}

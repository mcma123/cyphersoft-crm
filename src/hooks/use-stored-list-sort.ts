import { useCallback, useEffect, useState } from "react";
import { normalizeListSort, type ListSort, type SortOption } from "../../convex/listSort.lib";

// Browser-remembered list sort for modules without saved views (Quotes, Products, Forecast).
// Storage is a per-viewer convenience only; the sort always falls back to the module default.
export function useStoredListSort(storageKey: string, options: readonly SortOption[], fallback: ListSort) {
  const [sort, setSortState] = useState<ListSort>(fallback);

  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
      setSortState(normalizeListSort(stored, options, fallback));
    } catch {
      // Storage may be unavailable (private mode); keep the default sort.
    }
    // Options and fallback are module constants; only the key identifies the stored value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const setSort = useCallback(
    (next: ListSort) => {
      setSortState(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Storage may be unavailable; the in-memory sort still applies.
      }
    },
    [storageKey],
  );

  return [sort, setSort] as const;
}

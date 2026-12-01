import { useEffect, useRef } from "react";

/**
 * Keeps a pop-up's record on screen while it is open. `found` is the record looked up in the current list;
 * when a save or live refresh drops it from the list (filters, sort, paging), the last copy shown for the same
 * `openId` is returned instead, so the pop-up does not close by itself. Returns null when nothing is open.
 */
export function useLastShownRecord<T extends { id: string }>(openId: string | null, found: T | null): T | null {
  const lastShown = useRef<T | null>(null);
  const record = !openId ? null : (found ?? (lastShown.current?.id === openId ? lastShown.current : null));
  useEffect(() => {
    lastShown.current = record;
  }, [record]);
  return record;
}

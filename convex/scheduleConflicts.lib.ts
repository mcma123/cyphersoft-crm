// Double-booking check for moving a demo (calendar.findScheduleConflicts): which of the
// salesperson's demos and meetings overlap the new slot. Import-free so node tests can use it.

export type ScheduledItem = {
  id: string;
  title: string;
  /** Epoch ms. */
  start: number;
  end: number;
};

export const DEFAULT_ITEM_MINUTES = 60;

/** End instant: the stored end when it is after the start, else start + duration (default 60). */
export function itemEnd(start: number, storedEnd?: number, durationMinutes?: number | null) {
  if (storedEnd !== undefined && Number.isFinite(storedEnd) && storedEnd > start) return storedEnd;
  return start + (durationMinutes && durationMinutes > 0 ? durationMinutes : DEFAULT_ITEM_MINUTES) * 60_000;
}

/** Items overlapping [slot.start, slot.end), earliest first; back-to-back slots don't clash. */
export function overlappingItems(
  slot: { start: number; end: number },
  items: readonly ScheduledItem[],
  excludeIds: ReadonlySet<string> = new Set(),
) {
  return items
    .filter((item) => !excludeIds.has(item.id))
    .filter((item) => Number.isFinite(item.start) && item.start < slot.end && slot.start < item.end)
    .sort((left, right) => left.start - right.start);
}

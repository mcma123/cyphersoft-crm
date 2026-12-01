// Default date/time for the New meeting form, e.g. when a day is clicked in the month grid.
// Pure (no imports) so it is testable with `node --test --experimental-strip-types`.

const pad = (value: number) => String(value).padStart(2, "0");

/** Local calendar date as YYYY-MM-DD (not the UTC date from toISOString). */
export function localDateKey(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Hour new meetings start at on a future day. */
export const DEFAULT_MEETING_HOUR = 9;

/**
 * Start date and time for a new meeting.
 * - A future day: that day at 09:00.
 * - No day, today, or a past day: today at the next 15-minute slot about an hour from now
 *   (tomorrow at 09:00 when that slot falls after midnight).
 */
export function defaultMeetingStart(clickedDate: string | null | undefined, now: Date): { date: string; time: string } {
  const today = localDateKey(now);
  const morning = `${pad(DEFAULT_MEETING_HOUR)}:00`;
  if (clickedDate && /^\d{4}-\d{2}-\d{2}$/.test(clickedDate) && clickedDate > today) {
    return { date: clickedDate, time: morning };
  }
  const slot = new Date(now.getTime() + 60 * 60_000);
  slot.setMinutes(Math.ceil(slot.getMinutes() / 15) * 15, 0, 0);
  const slotDate = localDateKey(slot);
  if (slotDate !== today) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return { date: localDateKey(tomorrow), time: morning };
  }
  return { date: today, time: `${pad(slot.getHours())}:${pad(slot.getMinutes())}` };
}

/**
 * Default date for "Record past meeting": the clicked day when it is today or earlier, otherwise
 * yesterday (the usual case: a short-notice meeting the day before).
 */
export function defaultRecordedMeetingDate(clickedDate: string | null | undefined, now: Date): string {
  const today = localDateKey(now);
  if (clickedDate && /^\d{4}-\d{2}-\d{2}$/.test(clickedDate) && clickedDate <= today) {
    return clickedDate;
  }
  return localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
}

/** Whether a recorded meeting's start (local date + HH:mm) is still in the future. */
export function isRecordedStartInFuture(date: string, time: string, now: Date): boolean {
  const today = localDateKey(now);
  if (date !== today) return date > today;
  return time > `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

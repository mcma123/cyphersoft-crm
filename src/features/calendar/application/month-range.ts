// Calendar date ranges (month, week, day) as YYYY-MM-DD in the browser's own time zone.
// Built from local date parts on purpose: `toISOString()` converts to UTC, which in South Africa
// (UTC+2) turned "30 Nov 00:00" into "29 Nov" and hid the last day of every month.

export type CalendarView = "month" | "week" | "day";

export function dateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Local midday for a YYYY-MM-DD key (midday keeps daylight-saving shifts from changing the day). */
export function parseDateKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

/** First and last day of the month that `cursor` falls in. */
export function monthRange(cursor: Date) {
  const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  return { start: dateKey(start), end: dateKey(end) };
}

/** Monday to Sunday of the week that `date` falls in (the grid's weeks start on Monday). */
export function weekRange(date: Date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7), 12);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6, 12);
  return { start: dateKey(monday), end: dateKey(sunday) };
}

/** The seven date keys of the week that `date` falls in, Monday first. */
export function weekDays(date: Date) {
  const { start } = weekRange(date);
  const monday = parseDateKey(start);
  return Array.from({ length: 7 }, (_, index) =>
    dateKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index, 12)),
  );
}

export function dayRange(date: Date) {
  const key = dateKey(date);
  return { start: key, end: key };
}

export function viewRange(view: CalendarView, focusKey: string) {
  const focus = parseDateKey(focusKey);
  return view === "month" ? monthRange(focus) : view === "week" ? weekRange(focus) : dayRange(focus);
}

/** The focus date one month, week or day earlier (-1) or later (1). */
export function shiftFocus(view: CalendarView, focusKey: string, step: -1 | 1) {
  const focus = parseDateKey(focusKey);
  if (view === "month") {
    // Land on the 1st so e.g. 31 Jan + 1 month doesn't overflow into March.
    return dateKey(new Date(focus.getFullYear(), focus.getMonth() + step, 1, 12));
  }
  const days = view === "week" ? 7 * step : step;
  return dateKey(new Date(focus.getFullYear(), focus.getMonth(), focus.getDate() + days, 12));
}

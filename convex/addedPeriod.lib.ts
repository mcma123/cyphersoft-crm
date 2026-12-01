// "Date added" quick periods for the Leads and Deals lists (Sort menu > Date added).
// Periods are whole calendar days in the workspace time zone: Past 7 days is today plus the six days before,
// Past 90 days today plus the 89 days before.
// No runtime imports, so Node's strip-types test runner and the browser can load this file directly;
// the server supplies the zone-aware `startOfDay` (see `addedPeriod.ts`).

export const ADDED_PERIODS = ["any", "today", "yesterday", "7d", "90d"] as const;
export type AddedPeriod = (typeof ADDED_PERIODS)[number];

export const ADDED_PERIOD_LABELS: Record<AddedPeriod, string> = {
  any: "Any time",
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Past 7 days",
  "90d": "Past 90 days",
};

export const ADDED_PERIOD_OPTIONS = ADDED_PERIODS.map((value) => ({ value, label: ADDED_PERIOD_LABELS[value] }));

/**
 * ISO bounds compared against stored ISO timestamps (`createdAt`, `updatedAt`, `lastActivityAt`): `from` inclusive,
 * `to` exclusive. `fromDay`/`toDay` are the same bounds as workspace date keys, for day-only values (Last Contact
 * Date); `toDay` is always set (tomorrow for open ranges) so free-text values starting with a digit cannot match.
 */
export type AddedRange = { from: string; to?: string; fromDay?: string; toDay?: string };

/** The date a period filters on follows the list's date sort; other sorts filter by Date added. */
export type PeriodField = "createdAt" | "updatedAt" | "lastActivityAt";

export const PERIOD_GROUP_LABELS: Record<PeriodField, string> = {
  createdAt: "Date added",
  updatedAt: "Updated",
  lastActivityAt: "Last activity",
};

export function periodFieldForSort(sortKey: string | undefined): PeriodField {
  return sortKey === "updatedAt" || sortKey === "lastActivityAt" ? sortKey : "createdAt";
}

export function isAddedPeriod(value: unknown): value is AddedPeriod {
  return typeof value === "string" && (ADDED_PERIODS as readonly string[]).includes(value);
}

/** Untrusted input -> a period; "any" (no filter) for anything unknown. */
export function normalizeAddedPeriod(value: unknown): AddedPeriod {
  return isAddedPeriod(value) ? value : "any";
}

/** Saved-view storage form: "any" is stored as absent. */
export function storedAddedPeriod(value: unknown): Exclude<AddedPeriod, "any"> | undefined {
  const period = normalizeAddedPeriod(value);
  return period === "any" ? undefined : period;
}

/** YYYY-MM-DD shifted by whole calendar days, independent of any time zone. */
export function shiftDateKey(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

/**
 * Range for a period, given today's workspace-local date key and a function returning the UTC instant
 * of local midnight for a date key (DST-safe on the server). `null` means no date filter.
 */
export function addedPeriodRange(
  period: AddedPeriod,
  todayKey: string,
  startOfDay: (dateKey: string) => number,
): AddedRange | null {
  const iso = (dateKey: string) => new Date(startOfDay(dateKey)).toISOString();
  switch (period) {
    case "today":
      return { from: iso(todayKey), fromDay: todayKey, toDay: shiftDateKey(todayKey, 1) };
    case "yesterday": {
      const yesterdayKey = shiftDateKey(todayKey, -1);
      return { from: iso(yesterdayKey), to: iso(todayKey), fromDay: yesterdayKey, toDay: todayKey };
    }
    case "7d":
    case "90d": {
      const startKey = shiftDateKey(todayKey, period === "7d" ? -6 : -89);
      return { from: iso(startKey), fromDay: startKey, toDay: shiftDateKey(todayKey, 1) };
    }
    default:
      return null;
  }
}

export function isAddedInRange(createdAt: string | undefined, range: AddedRange | null) {
  if (!range) return true;
  if (!createdAt) return false;
  return createdAt >= range.from && (range.to === undefined || createdAt < range.to);
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** A workspace date key in the range's day bounds; legacy free-text values never match. */
export function isDayInRange(dateKey: string | undefined, range: AddedRange | null) {
  if (!range) return true;
  if (!dateKey || !DATE_KEY.test(dateKey) || !range.fromDay) return false;
  return dateKey >= range.fromDay && (range.toDay === undefined || dateKey < range.toDay);
}

/** Last activity: the activity timestamp or the day-only Last Contact Date falls in the period. */
export function isActivityInRange(
  record: { lastActivityAt?: string | null; lastContactDate?: string | null },
  range: AddedRange | null,
) {
  if (!range) return true;
  return (
    (Boolean(record.lastActivityAt) && isAddedInRange(record.lastActivityAt ?? undefined, range)) ||
    isDayInRange(record.lastContactDate ?? undefined, range)
  );
}

/** Whether a stored record falls in the period on the field the sort chose. */
export function isRecordInPeriod(
  record: { createdAt?: unknown; updatedAt?: unknown; lastActivityAt?: unknown; lastContactDate?: unknown },
  field: PeriodField,
  range: AddedRange | null,
) {
  if (!range) return true;
  const text = (value: unknown) => (typeof value === "string" ? value : undefined);
  if (field === "lastActivityAt") {
    return isActivityInRange(
      { lastActivityAt: text(record.lastActivityAt), lastContactDate: text(record.lastContactDate) },
      range,
    );
  }
  return isAddedInRange(text(record[field]), range);
}

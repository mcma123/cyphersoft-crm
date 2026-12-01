import type { MutationCtx, QueryCtx } from "./_generated/server";
import { dateKeyInTimeZone } from "./activityCounters";
import { addedPeriodRange, normalizeAddedPeriod, type AddedPeriod, type AddedRange } from "./addedPeriod.lib";
import { zonedTimeToUtc } from "./bookingSlots.lib";
import { getWorkspaceTimeZone } from "./demoScheduling";

/** Resolves "Date added" periods to `createdAt` ranges in the workspace time zone (`null` for Any time). */
export async function addedRangeResolver(ctx: QueryCtx | MutationCtx) {
  const timeZone = await getWorkspaceTimeZone(ctx);
  const todayKey = dateKeyInTimeZone(new Date(), timeZone);
  const cache = new Map<AddedPeriod, AddedRange | null>();
  return (period: unknown) => {
    const normalized = normalizeAddedPeriod(period);
    if (!cache.has(normalized)) {
      cache.set(
        normalized,
        addedPeriodRange(normalized, todayKey, (dateKey) => {
          const [year, month, day] = dateKey.split("-").map(Number);
          return zonedTimeToUtc(year, month, day, 0, timeZone);
        }),
      );
    }
    return cache.get(normalized) ?? null;
  };
}

export async function resolveAddedRange(ctx: QueryCtx | MutationCtx, period: unknown) {
  if (normalizeAddedPeriod(period) === "any") return null;
  return (await addedRangeResolver(ctx))(period);
}

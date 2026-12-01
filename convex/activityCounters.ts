import { ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

// Shared helpers for automatic daily activity counters (crm_activity_logs). Demo completions and
// bookings and bulk Lead activity count here instead of salespeople typing demo numbers.

export function dateKeyInTimeZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  return `${byType.get("year")}-${byType.get("month")}-${byType.get("day")}`;
}

/** A real YYYY-MM-DD date that is not after today in the workspace time zone. */
export function requirePastOrTodayDate(value: string, timeZone: string, field = "Date") {
  const date = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const parsed = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (!parsed || parsed.toISOString().slice(0, 10) !== date) {
    throw new ConvexError(`${field} must be a valid date.`);
  }
  if (date > dateKeyInTimeZone(new Date(), timeZone)) {
    throw new ConvexError(`${field} cannot be in the future.`);
  }
  return date;
}

export async function incrementDailyActivity(
  ctx: MutationCtx,
  userId: Id<"users">,
  activityDate: string,
  increments: { callsMade?: number; demosBooked?: number; demosGiven?: number },
  actorUserId: Id<"users"> = userId,
) {
  const callsMade = increments.callsMade ?? 0;
  const demosBooked = increments.demosBooked ?? 0;
  const demosGiven = increments.demosGiven ?? 0;
  if (!callsMade && !demosBooked && !demosGiven) return;
  const now = new Date().toISOString();
  const existing = await ctx.db
    .query("crm_activity_logs")
    .withIndex("by_user_date", (index) => index.eq("userId", userId).eq("activityDate", activityDate))
    .first();
  if (existing) {
    await ctx.db.patch(existing._id, {
      callsMade: existing.callsMade + callsMade,
      demosBooked: existing.demosBooked + demosBooked,
      demosGiven: existing.demosGiven + demosGiven,
      updatedAt: now,
      updatedByUserId: actorUserId,
    });
    return;
  }
  await ctx.db.insert("crm_activity_logs", {
    userId,
    activityDate,
    callsMade,
    demosBooked,
    demosGiven,
    notes: "",
    createdAt: now,
    updatedAt: now,
    createdByUserId: actorUserId,
    updatedByUserId: actorUserId,
  });
}

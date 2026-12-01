import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { demoTypes } from "./organizationManagementValidators";

const DEFAULT_TIME_ZONE = "Africa/Johannesburg";
const REMINDER_LEAD_TIME_MS = 30 * 60 * 1_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

export type DemoType = (typeof demoTypes)[number];

export async function getWorkspaceTimeZone(ctx: QueryCtx | MutationCtx) {
  const settings = (await ctx.db.query("workspace_settings").take(1))[0];
  const timeZone = settings?.timeZone || DEFAULT_TIME_ZONE;

  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

export function normalizeDemoType(value: string | undefined, strict = false): DemoType {
  const normalized = value?.trim() ?? "";
  if (demoTypes.includes(normalized as DemoType)) {
    return normalized as DemoType;
  }
  if (strict) {
    throw new ConvexError("Demo type is invalid.");
  }
  return "Online";
}

function localPartsAt(timestamp: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(byType.get("year")),
    month: Number(byType.get("month")),
    day: Number(byType.get("day")),
    hour: Number(byType.get("hour")),
    minute: Number(byType.get("minute")),
    second: Number(byType.get("second")),
  };
}

export function localDateTimeToUtc(date: string, time: string, timeZone: string) {
  if (!DATE_PATTERN.test(date)) {
    throw new ConvexError("Scheduled date must use YYYY-MM-DD format.");
  }
  if (!TIME_PATTERN.test(time)) {
    throw new ConvexError("Scheduled time must use HH:mm format.");
  }

  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    throw new ConvexError("Scheduled date or time is invalid.");
  }

  let candidate = desiredUtc;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const observed = localPartsAt(candidate, timeZone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
    );
    const adjustment = desiredUtc - observedAsUtc;
    candidate += adjustment;
    if (adjustment === 0) break;
  }

  const resolved = localPartsAt(candidate, timeZone);
  if (
    resolved.year !== year ||
    resolved.month !== month ||
    resolved.day !== day ||
    resolved.hour !== hour ||
    resolved.minute !== minute
  ) {
    throw new ConvexError("Scheduled time does not exist in the workspace time zone.");
  }

  return candidate;
}

export function getDemoTiming(
  scheduledDate: string,
  scheduledTime: string,
  timeZone: string,
  options: { requireFuture?: boolean; now?: Date } = {},
) {
  const date = scheduledDate.trim();
  const time = scheduledTime.trim();
  const now = options.now ?? new Date();
  const scheduledTimestamp = localDateTimeToUtc(date, time, timeZone);

  if (options.requireFuture && scheduledTimestamp <= now.getTime()) {
    throw new ConvexError("The demo must be scheduled for a future date and time.");
  }

  return {
    scheduledDate: date,
    scheduledTime: time,
    scheduledAt: new Date(scheduledTimestamp).toISOString(),
    reminderAt: new Date(
      Math.max(now.getTime(), scheduledTimestamp - REMINDER_LEAD_TIME_MS),
    ).toISOString(),
  };
}

export function tryGetDemoTiming(scheduledDate: string, scheduledTime: string, timeZone: string) {
  try {
    return getDemoTiming(scheduledDate, scheduledTime, timeZone);
  } catch {
    return null;
  }
}

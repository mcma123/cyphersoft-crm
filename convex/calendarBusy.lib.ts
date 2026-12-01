// "Is this person busy then?" — one rule for client booking links (bookingLinks.crmBusy) and the
// Change date double-booking warning (calendar.findScheduleConflicts). Import-free apart from other
// .lib files, so node tests can use it.
import { zonedTimeToUtc } from "./bookingSlots.lib";
import { itemEnd, type ScheduledItem } from "./scheduleConflicts.lib";

/** Absolute instant of a stored calendar time: UTC instants as-is, wall times in the workspace zone. */
export function calendarInstant(value: string, timeZone: string) {
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(value)) return Date.parse(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return NaN;
  return zonedTimeToUtc(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]) * 60 + Number(match[5]),
    timeZone,
  );
}

export type BusyEvent = {
  id: string;
  title: string;
  startAt: string;
  endAt?: string;
  durationMinutes?: number;
  cancelled: boolean;
  sourceType: string;
  /** The demo id when the event is a demo's online meeting. */
  demoId?: string;
  blockScope?: "personal" | "team";
  ownerUserId?: string;
  createdByUserId?: string;
  attendeeUserIds?: readonly string[];
};

export type BusyDemo = {
  id: string;
  title: string;
  status: string;
  scheduledAt?: string;
  salespersonUserId?: string;
  attendeeUserIds?: readonly string[];
  calendarEventId?: string;
};

const ACTIVE_DEMO = new Set(["Scheduled", "Rescheduled"]);

/**
 * The user's busy time:
 * - every team block or team meeting (blockScope "team");
 * - events they own, created or attend: meetings, Zoom, manual meetings, personal blocks;
 * - a demo's online meeting only while that demo is still Scheduled/Rescheduled and linked to it;
 * - their Scheduled/Rescheduled demos (as salesperson or added) that have no active meeting (60 min).
 */
export function busyItemsForUser(input: {
  userId: string;
  events: readonly BusyEvent[];
  demos: readonly BusyDemo[];
  timeZone: string;
}): ScheduledItem[] {
  const { userId } = input;
  const demos = new Map(input.demos.map((demo) => [demo.id, demo]));
  const activeEventIds = new Set(input.events.filter((event) => !event.cancelled).map((event) => event.id));
  const items: ScheduledItem[] = [];

  for (const event of input.events) {
    if (event.cancelled) continue;
    if (event.sourceType === "demo" && event.demoId) {
      const demo = demos.get(event.demoId);
      if (demo && (!ACTIVE_DEMO.has(demo.status) || demo.calendarEventId !== event.id)) continue;
    }
    const involved =
      event.blockScope === "team" ||
      event.ownerUserId === userId ||
      event.createdByUserId === userId ||
      (event.attendeeUserIds ?? []).includes(userId);
    if (!involved) continue;
    const start = calendarInstant(event.startAt, input.timeZone);
    if (!Number.isFinite(start)) continue;
    const storedEnd = event.endAt ? calendarInstant(event.endAt, input.timeZone) : undefined;
    items.push({ id: event.id, title: event.title, start, end: itemEnd(start, storedEnd, event.durationMinutes) });
  }

  for (const demo of input.demos) {
    if (!ACTIVE_DEMO.has(demo.status) || !demo.scheduledAt) continue;
    if (demo.salespersonUserId !== userId && !(demo.attendeeUserIds ?? []).includes(userId)) continue;
    if (demo.calendarEventId && activeEventIds.has(demo.calendarEventId)) continue;
    const start = Date.parse(demo.scheduledAt);
    if (!Number.isFinite(start)) continue;
    items.push({ id: `demo:${demo.id}`, title: demo.title, start, end: itemEnd(start) });
  }
  return items.sort((left, right) => left.start - right.start);
}

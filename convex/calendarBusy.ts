// Loads a user's busy time from the database (rules in calendarBusy.lib.ts).
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { busyItemsForUser, type BusyDemo, type BusyEvent } from "./calendarBusy.lib";

const DAY = 24 * 60 * 60 * 1000;

/** The user's busy items (demos, meetings, personal and team blocks) overlapping [from, to] (ms). */
export async function loadBusyItemsForUser(
  ctx: Pick<QueryCtx, "db">,
  userId: Id<"users">,
  from: number,
  to: number,
  timeZone: string,
) {
  // Events store UTC instants or local wall times; both begin with the date, so read by date prefix
  // (a day either side covers time zones and events still running at `from`).
  const fromKey = new Date(from - DAY).toISOString().slice(0, 10);
  const toKey = new Date(to + DAY).toISOString().slice(0, 10);
  const eventDocs = await ctx.db
    .query("crm_calendar_events")
    .withIndex("by_startAt", (q) => q.gte("startAt", fromKey).lte("startAt", `${toKey}T99`))
    .collect();
  const demoDocs = new Map<string, Doc<"crm_demos">>();
  const ownDemos = await ctx.db
    .query("crm_demos")
    .withIndex("by_salesperson_scheduledAt", (q) =>
      q
        .eq("salespersonUserId", userId)
        .gte("scheduledAt", new Date(from - DAY).toISOString())
        .lte("scheduledAt", new Date(to + DAY).toISOString()),
    )
    .collect();
  for (const demo of ownDemos) demoDocs.set(String(demo._id), demo);
  const datedDemos = await ctx.db
    .query("crm_demos")
    .withIndex("by_scheduledDate", (q) => q.gte("scheduledDate", fromKey).lte("scheduledDate", toKey))
    .collect();
  for (const demo of datedDemos) {
    if ((demo.attendeeUserIds ?? []).includes(userId)) demoDocs.set(String(demo._id), demo);
  }
  // The demos behind demo meetings in range, so a moved or cancelled demo's old meeting is ignored.
  for (const event of eventDocs) {
    if (event.sourceType !== "demo" || !event.sourceId || demoDocs.has(event.sourceId)) continue;
    const demoId = ctx.db.normalizeId("crm_demos", event.sourceId);
    const demo = demoId ? await ctx.db.get(demoId) : null;
    if (demo) demoDocs.set(String(demo._id), demo);
  }

  const organizationNames = new Map<string, string>();
  const demos: BusyDemo[] = [];
  for (const demo of demoDocs.values()) {
    const organizationKey = String(demo.organizationId);
    if (!organizationNames.has(organizationKey)) {
      const organization = await ctx.db.get(demo.organizationId);
      organizationNames.set(organizationKey, organization?.name ?? "Organization");
    }
    demos.push({
      id: String(demo._id),
      title: `${organizationNames.get(organizationKey)} demo`,
      status: demo.status,
      scheduledAt: demo.scheduledAt,
      salespersonUserId: demo.salespersonUserId ? String(demo.salespersonUserId) : undefined,
      attendeeUserIds: (demo.attendeeUserIds ?? []).map(String),
      calendarEventId: demo.calendarEventId ? String(demo.calendarEventId) : undefined,
    });
  }
  const events: BusyEvent[] = eventDocs.map((event) => ({
    id: String(event._id),
    title: event.sourceType === "blocked_time" ? `Busy – ${event.title}` : event.title,
    startAt: event.startAt,
    endAt: event.endAt || undefined,
    durationMinutes: event.durationMinutes,
    cancelled: event.eventStatus === "cancelled",
    sourceType: event.sourceType,
    demoId: event.sourceType === "demo" ? event.sourceId : undefined,
    blockScope: event.blockScope,
    ownerUserId: event.ownerUserId ? String(event.ownerUserId) : undefined,
    createdByUserId: String(event.createdByUserId),
    attendeeUserIds: (event.attendeeUserIds ?? []).map(String),
  }));
  return busyItemsForUser({ userId: String(userId), events, demos, timeZone }).filter(
    (item) => item.start < to && item.end > from,
  );
}

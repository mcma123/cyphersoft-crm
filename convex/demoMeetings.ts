// Keeps an Online demo's linked Google Meet / Zoom meeting in step with the demo.
// Provider-backed events are never hard-deleted here: cancellation goes through the
// provider (calendarIntegrations.cancelDemoMeeting) so the external meeting is removed too.
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

function scheduleProviderCancellation(
  ctx: MutationCtx,
  calendarEventId: Id<"crm_calendar_events">,
  actorUserId: Id<"users">,
) {
  return ctx.scheduler.runAfter(0, internal.calendarIntegrations.cancelDemoMeeting, {
    calendarEventId,
    actorUserId,
  });
}

// Demo cancelled or rescheduled: cancel its active provider meeting.
export async function cancelLinkedDemoMeeting(
  ctx: MutationCtx,
  demo: Doc<"crm_demos">,
  actorUserId: Id<"users">,
) {
  if (!demo.calendarEventId) return false;
  const event = await ctx.db.get(demo.calendarEventId);
  if (!event || event.eventStatus === "cancelled" || !event.conferenceProvider) return false;
  await scheduleProviderCancellation(ctx, event._id, actorUserId);
  return true;
}

// Demo deleted: legacy local demo events are deleted; provider meetings are cancelled at the
// provider and kept as cancelled history. Returns how many local events were deleted.
export async function releaseDeletedDemoCalendarEvents(
  ctx: MutationCtx,
  events: readonly Doc<"crm_calendar_events">[],
  actorUserId: Id<"users">,
) {
  let deleted = 0;
  for (const event of events) {
    if (event.conferenceProvider) {
      if (event.eventStatus !== "cancelled") {
        await scheduleProviderCancellation(ctx, event._id, actorUserId);
      }
      continue;
    }
    await ctx.db.delete(event._id);
    deleted += 1;
  }
  return deleted;
}

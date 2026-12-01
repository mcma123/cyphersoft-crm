"use node";

// Books an Online demo's Google Meet / Zoom meeting on the server, so every Online demo has a join
// link however it was booked (Lead, Deal, Contact or Organization activity, or a reschedule). Scheduled by
// those mutations; idempotent per demo time (requestKey). Google sends its own invitation with the
// link to the client, outside guests and team members; Zoom invitations are emailed by the CRM.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { createProviderMeetingForUser } from "./calendarIntegrations";

const providerValidator = v.union(v.literal("google_meet"), v.literal("zoom"));
const DURATIONS = [15, 30, 45, 60, 90];

export const ensureDemoMeeting = internalAction({
  args: {
    demoId: v.id("crm_demos"),
    actorUserId: v.id("users"),
    /** The previous meeting's provider and length when a demo is rescheduled. */
    provider: v.optional(providerValidator),
    durationMinutes: v.optional(v.number()),
    /** After booking, email the "Demo rescheduled" notice (it then includes the join link). */
    notifyReschedule: v.optional(
      v.object({ previousScheduledAt: v.string(), changedByName: v.string(), changeKey: v.string() }),
    ),
    /** After booking, email everyone on the demo its join link (demos that never had one). */
    notifyMeetingLink: v.optional(v.object({ changeKey: v.string() })),
  },
  handler: async (ctx, args): Promise<{ created: boolean; reason: string | null }> => {
    const result = await book(ctx, args);
    if (args.notifyMeetingLink && result.created) {
      await ctx.scheduler.runAfter(20_000, internal.demoRescheduleEmails.sendRescheduled, {
        demoId: args.demoId,
        previousScheduledAt: "",
        changedByUserId: args.actorUserId,
        changedByName: "",
        online: true,
        purpose: "meeting_link",
        changeKey: args.notifyMeetingLink.changeKey,
      });
    }
    if (args.notifyReschedule) {
      // A new Google Meet link can take a few seconds to be ready (refreshGoogleMeetingLink).
      await ctx.scheduler.runAfter(result.created ? 20_000 : 0, internal.demoRescheduleEmails.sendRescheduled, {
        demoId: args.demoId,
        previousScheduledAt: args.notifyReschedule.previousScheduledAt,
        changedByUserId: args.actorUserId,
        changedByName: args.notifyReschedule.changedByName,
        online: true,
        changeKey: args.notifyReschedule.changeKey,
      });
    }
    return result;
  },
});

async function book(
  ctx: ActionCtx,
  args: {
    demoId: Id<"crm_demos">;
    actorUserId: Id<"users">;
    provider?: "google_meet" | "zoom";
    durationMinutes?: number;
  },
): Promise<{ created: boolean; reason: string | null }> {
  const context = await ctx.runQuery(internal.demos.getDemoMeetingContext, {
    demoId: args.demoId,
    actorUserId: args.actorUserId,
  });
  // Not Online, not upcoming, or it already has a meeting: nothing to do.
  if (!context) return { created: false, reason: null };

  const order: Array<"google_meet" | "zoom"> = args.provider
    ? [args.provider, args.provider === "google_meet" ? "zoom" : "google_meet"]
    : ["google_meet", "zoom"];
  const booker = context.bookers
    .map((candidate) => ({
      userId: candidate.userId,
      provider: order.find((provider) => candidate.providers.includes(provider)),
    }))
    .find((candidate) => candidate.provider);
  if (!booker?.provider) {
    const reason =
      "No Google Meet or Zoom account is connected for the person who booked it or the salesperson. Connect one in Calendar > Integrations, then use Create online meeting on the demo.";
    await ctx.runMutation(internal.demos.recordDemoMeetingNotCreated, {
      demoId: args.demoId,
      actorUserId: args.actorUserId,
      reason,
    });
    return { created: false, reason };
  }

  try {
    await createProviderMeetingForUser(ctx, booker.userId, {
      provider: booker.provider,
      title: context.title,
      date: context.scheduledDate,
      time: context.scheduledTime,
      durationMinutes: DURATIONS.includes(args.durationMinutes ?? 0) ? args.durationMinutes! : 60,
      attendeeEmails: context.emails,
      attendeeUserIds: context.attendeeUserIds.filter((userId) => userId !== booker.userId),
      attendeeLabel: context.emails.join(", "),
      notes: context.notes ?? "",
      sendInvitations: true,
      // Letters, digits, "-" and "_" only (normalizeRequestKey); one key per demo time.
      requestKey: `demo-meeting_${args.demoId}_${Date.parse(context.scheduledAt)}`,
      demoId: args.demoId,
    });
    return { created: true, reason: null };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The meeting could not be created.";
    await ctx.runMutation(internal.demos.recordDemoMeetingNotCreated, {
      demoId: args.demoId,
      actorUserId: args.actorUserId,
      reason,
    });
    return { created: false, reason };
  }
}

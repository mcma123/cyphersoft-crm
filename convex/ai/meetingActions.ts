"use node";

// Books a Google Meet meeting for a lead on behalf of the AI assistant, exactly like the Lead drawer's
// "Schedule Meeting": the lead's email is the guest, the title is "Meeting with <company>", the meeting
// is created on the user's own connected Google Calendar, and invitations are sent. A lead note records it.

import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalAction } from "../_generated/server";
import { createProviderMeetingForUser } from "../calendarIntegrations";

const ALLOWED_DURATIONS = [15, 30, 45, 60, 90];

export const scheduleLeadMeeting = internalAction({
  args: {
    userId: v.id("users"),
    leadId: v.string(),
    date: v.string(),
    time: v.string(),
    durationMinutes: v.number(),
    notes: v.optional(v.string()),
    requestKey: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    calendarEventId: string;
    joinUrl: string | null;
    alreadyCreated: boolean;
    title: string;
    date: string;
    time: string;
    durationMinutes: number;
    guest: string;
  }> => {
    const lead = await ctx.runQuery(internal.ai.crmTools.getLeadForMeeting, {
      userId: args.userId,
      leadId: args.leadId,
    });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) {
      throw new ConvexError("This lead has no valid email address, so they can't be invited. Add one first.");
    }
    if (!ALLOWED_DURATIONS.includes(args.durationMinutes)) {
      throw new ConvexError("Meetings can be 15, 30, 45, 60 or 90 minutes long.");
    }
    const title = `Meeting with ${lead.company}`;
    const result = await createProviderMeetingForUser(ctx, args.userId, {
      provider: "google_meet",
      title,
      date: args.date,
      time: args.time,
      durationMinutes: args.durationMinutes,
      attendeeEmails: [lead.email],
      attendeeUserIds: [],
      attendeeLabel: lead.attendeeLabel,
      notes: args.notes?.trim() || undefined,
      requestKey: args.requestKey,
      sendInvitations: true,
    });
    if (!result.alreadyCreated) {
      await ctx.runMutation(internal.ai.crmTools.recordLeadMeeting, {
        userId: args.userId,
        leadId: lead.leadId as Id<"crm_leads">,
        calendarEventId: String(result.calendarEventId),
        note: `Google Meet booked with the AI assistant for ${args.date} at ${args.time} (${args.durationMinutes} min).${
          result.joinUrl ? ` Link: ${result.joinUrl}` : ""
        }`,
      });
    }
    return {
      calendarEventId: String(result.calendarEventId),
      joinUrl: result.joinUrl,
      alreadyCreated: result.alreadyCreated,
      title,
      date: args.date,
      time: args.time,
      durationMinutes: args.durationMinutes,
      guest: lead.email,
    };
  },
});

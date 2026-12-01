// Salesperson meeting reminder emails (24 hours and 30 minutes before), sent by
// meetingReminderEmailActions.sendDue every 5 minutes (crons.ts). The meetings are the ones the CRM
// pop-ups show (calendar.loadUpcomingMeetingsForUser); rules live in meetingReminderEmails.lib.ts.
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { loadUpcomingMeetingsForUser } from "./calendar";
import { getWorkspaceTimeZone } from "./demoScheduling";
import { salespersonReminderStage } from "./meetingReminderEmails.lib";

const stageValidator = v.union(v.literal("24h"), v.literal("30m"));

export const listDue = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    const timeZone = await getWorkspaceTimeZone(ctx);
    const users = (await ctx.db.query("users").collect()).filter((user) => user.status === "active");
    const due = [];
    for (const user of users) {
      const meetings = await loadUpcomingMeetingsForUser(ctx, user, args.now, args.now + 24 * 60 * 60_000, timeZone);
      if (!meetings.length) continue;
      const sentRows = await Promise.all(
        meetings.map((meeting) =>
          ctx.db
            .query("crm_meeting_reminder_emails")
            .withIndex("by_user_meeting", (index) => index.eq("userId", user._id).eq("meetingId", meeting.id))
            .collect(),
        ),
      );
      let email: string | null | undefined;
      for (const [index, meeting] of meetings.entries()) {
        const sentFor = (stage: "24h" | "30m") => sentRows[index].find((row) => row.stage === stage)?.startAt ?? null;
        const stage = salespersonReminderStage({
          startAt: meeting.startAt,
          now: args.now,
          sent24For: sentFor("24h"),
          sent30For: sentFor("30m"),
        });
        if (!stage) continue;
        if (email === undefined) {
          const settings = await ctx.db
            .query("user_email_settings")
            .withIndex("by_userId", (q) => q.eq("userId", user._id))
            .unique();
          email = settings?.emailAddress ?? null;
        }
        due.push({ userId: user._id, name: user.fullName, email, meeting, stage, timeZone });
      }
    }
    return due;
  },
});

export const markSent = internalMutation({
  args: { userId: v.id("users"), meetingId: v.string(), stage: stageValidator, startAt: v.string() },
  handler: async (ctx, args) => {
    const existing = (
      await ctx.db
        .query("crm_meeting_reminder_emails")
        .withIndex("by_user_meeting", (index) => index.eq("userId", args.userId).eq("meetingId", args.meetingId))
        .collect()
    ).find((row) => row.stage === args.stage);
    const sentAt = new Date().toISOString();
    if (existing) await ctx.db.patch(existing._id, { startAt: args.startAt, sentAt });
    else await ctx.db.insert("crm_meeting_reminder_emails", { ...args, sentAt });
  },
});

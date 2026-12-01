import { ConvexError, v } from "convex/values";
import { internalMutation, mutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireDemoEditor } from "./organizationManagementAccess";
import { canWriteDeals } from "./dealAccess.lib";
import { getWorkspaceTimeZone } from "./demoScheduling";
import { prepareDemoConfirmation } from "./demoConfirmation.lib";
import { loadCompanyProfile } from "./companyProfile";
import { recordDealActivity } from "./crmActivity.lib";
import { reclassifyDealOpportunity } from "./leadOpportunity.lib";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { demoConfirmationAttempt, demoConfirmationSourceRef, safeWriteEmailAttempt } from "./emailLog";
import type { EmailErrorCategory } from "./emailLog.lib";
import { meetingInviteUid } from "./bookingSlots.lib";

export const retryConfirmation = mutation({
  args: { demoId: v.id("crm_demos") },
  handler: async (ctx, args) => {
    const user = await requireDemoEditor(ctx);
    if (!canWriteDeals(user.profileKey))
      throw new ConvexError("You cannot send deal demo confirmations.");
    const demo = await ctx.db.get(args.demoId);
    if (!demo || !demo.sourceDealId || !demo.confirmationEmail)
      throw new ConvexError("Demo confirmation not found.");
    if (demo.createdByUserId !== user._id && !["admin", "sales_manager"].includes(user.profileKey))
      throw new ConvexError("You can retry only your own demo confirmations.");
    if (demo.status === "Cancelled") throw new ConvexError("Cancelled demos cannot be emailed.");
    if (demo.confirmationEmail.status !== "failed") return { queued: false };
    const deal = await ctx.db.get(demo.sourceDealId);
    if (!deal || !demo.scheduledAt)
      throw new ConvexError("The demo's deal or schedule is missing.");
    const confirmationEmail = await prepareDemoConfirmation(
      ctx,
      user,
      deal,
      { ...demo, type: demo.type, scheduledAt: demo.scheduledAt },
      await getWorkspaceTimeZone(ctx),
      (await loadCompanyProfile(ctx)).emailSignOff,
    );
    await ctx.db.patch(demo._id, { confirmationEmail });
    await ctx.scheduler.runAfter(0, internal.demoConfirmationEmails.sendConfirmation, {
      demoId: demo._id,
    });
    return { queued: true };
  },
});

export const claimConfirmation = internalMutation({
  args: { demoId: v.id("crm_demos") },
  handler: async (ctx, args) => {
    const demo = await ctx.db.get(args.demoId);
    const email = demo?.confirmationEmail;
    if (!demo || !email || email.status !== "pending") return null;
    const user = await ctx.db.get(email.actorUserId);
    const suppression = await ctx.db
      .query("crm_forecast_email_suppressions")
      .withIndex("by_recipientEmail", (q) => q.eq("recipientEmail", email.recipientEmail))
      .unique();
    const reason =
      demo.status === "Cancelled"
        ? "Demo was cancelled."
        : demo.scheduledAt !== email.scheduledAt
          ? "Demo schedule changed. Retry to send the current schedule."
          : !user || user.status !== "active"
            ? "The sending user is no longer active."
            : suppression
              ? "Email delivery to this contact is suppressed."
              : null;
    if (reason) {
      await ctx.db.patch(demo._id, {
        confirmationEmail: { ...email, status: "failed", error: reason },
      });
      const errorCategory: EmailErrorCategory = suppression
        ? "suppressed"
        : !user || user.status !== "active"
          ? "missing_sender"
          : "other";
      await safeWriteEmailAttempt(
        ctx,
        () => demoConfirmationAttempt(ctx, demo, email, {
          status: "failed",
          sourceRef: demoConfirmationSourceRef(demo._id, { scheduledAt: email.scheduledAt }),
          errorCategory,
          errorMessage: reason,
        }),
      );
      return null;
    }
    const claimedAt = new Date().toISOString();
    await ctx.db.patch(demo._id, { confirmationEmail: { ...email, status: "sending", claimedAt } });
    await ctx.scheduler.runAfter(10 * 60 * 1000, internal.demoConfirmations.expireConfirmation, {
      demoId: demo._id,
      claimedAt,
    });
    // The invite.ics shares the demo meeting's UID (Google's own for Google Meet), so it doesn't
    // add a second calendar entry next to Google's invitation.
    const meeting = demo.calendarEventId ? await ctx.db.get(demo.calendarEventId) : null;
    const activeMeeting = meeting && meeting.eventStatus !== "cancelled" ? meeting : null;
    const profile = await loadCompanyProfile(ctx);
    const inviteUid = meetingInviteUid(
      {
        calendarEventId: activeMeeting ? String(activeMeeting._id) : null,
        demoId: String(demo._id),
        conferenceProvider: activeMeeting?.conferenceProvider,
        providerEventId: activeMeeting?.providerEventId,
      },
      profile.emailSenderDomain,
    );
    // companyName: the invite organizer when the sender has no display name.
    return { ...email, claimedAt, inviteUid, joinUrl: activeMeeting?.joinUrl ?? null, companyName: profile.companyName };
  },
});

export const expireConfirmation = internalMutation({
  args: { demoId: v.id("crm_demos"), claimedAt: v.string() },
  handler: async (ctx, args) => {
    const demo = await ctx.db.get(args.demoId);
    const email = demo?.confirmationEmail;
    if (demo && email?.status === "sending" && email.claimedAt === args.claimedAt) {
      const error = "Delivery was interrupted. Retry the confirmation email.";
      await ctx.db.patch(demo._id, { confirmationEmail: { ...email, status: "failed", error } });
      await safeWriteEmailAttempt(
        ctx,
        () => demoConfirmationAttempt(ctx, demo, email, {
          status: "failed",
          sourceRef: demoConfirmationSourceRef(demo._id, email),
          errorCategory: "interrupted",
          errorMessage: error,
          attemptedAt: email.claimedAt,
        }),
      );
    }
  },
});

export const finishConfirmation = internalMutation({
  args: {
    demoId: v.id("crm_demos"),
    claimedAt: v.string(),
    providerEmailId: v.optional(v.string()),
    error: v.optional(v.string()),
    errorCode: v.optional(v.string()),
    errorStatus: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const demo = await ctx.db.get(args.demoId);
    const email = demo?.confirmationEmail;
    if (!demo || !email || email.claimedAt !== args.claimedAt || email.status === "sent") return;
    const sentAt = new Date().toISOString();
    await ctx.db.patch(demo._id, {
      confirmationEmail: {
        ...email,
        status: args.providerEmailId ? "sent" : "failed",
        providerEmailId: args.providerEmailId,
        sentAt: args.providerEmailId ? sentAt : undefined,
        error: args.error?.slice(0, 1000),
      },
    });
    await safeWriteEmailAttempt(
      ctx,
      () => demoConfirmationAttempt(ctx, demo, email, {
        sourceRef: demoConfirmationSourceRef(demo._id, email),
        attemptedAt: email.claimedAt,
        ...(args.providerEmailId
          ? { status: "sent" as const, providerEmailId: args.providerEmailId }
          : {
              status: "failed" as const,
              errorCode: args.errorCode,
              errorStatus: args.errorStatus,
              errorMessage: args.error,
            }),
      }),
    );
    if (args.providerEmailId && demo.sourceDealId) {
      await recordDealActivity(ctx, demo.sourceDealId, sentAt, true);
      const confirmationActor = await ctx.db.get(email.actorUserId);
      if (confirmationActor) {
        await reclassifyDealOpportunity(
          ctx,
          demo.sourceDealId,
          confirmationActor,
          "demo-confirmation-email-accepted",
          { contacted: true },
          sentAt,
          { contactOnly: true },
        );
      }
      await appendAdminAuditEvent(ctx, {
        occurredAt: sentAt,
        actorUserId: email.actorUserId,
        actorDisplayName: (await ctx.db.get(email.actorUserId))?.fullName ?? demo.salespersonName,
        eventType: "deal.email_sent",
        aggregateType: "deal",
        aggregateId: demo.sourceDealId,
        detail: "Demo confirmation email accepted for delivery.",
        data: {
          demoId: demo._id,
          providerEmailId: args.providerEmailId,
          recipientEmail: email.recipientEmail,
        },
      });
    }
  },
});

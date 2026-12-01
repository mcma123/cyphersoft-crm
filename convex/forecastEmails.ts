import { Resend, vOnEmailEventArgs } from "@convex-dev/resend";
import { ConvexError, v } from "convex/values";
import { recordDealActivity } from "./crmActivity.lib";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { requireForecastEditor, requireForecastEditorByUserId } from "./forecastAccess";
import { requireUserEmailSender } from "./emailSenderSettingsData";
import {
  forecastEmailSuppressionPriority,
  normalizeForecastRecipientEmail,
  strongestHistoricalForecastEmailSuppression,
  suppressionReasonLabel,
  type ForecastEmailSuppressionReason,
} from "./forecastEmailSuppression";
import { buildCampaignPreview } from "./forecast";
import { reclassifyDealOpportunity } from "./leadOpportunity.lib";
import { externalDisplayName } from "./ownerMatching.lib";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";

export const forecastResend: Resend = new Resend(components.resend, {
  testMode,
  onEmailEvent: internal.forecastEmails.handleEmailEvent,
});

const selectionValidator = v.object({
  productId: v.id("crm_products"),
  templateId: v.id("crm_forecast_email_templates"),
});

const immediateRecipientValidator = v.object({
  dealId: v.id("crm_deals"),
  templateId: v.id("crm_forecast_email_templates"),
  productId: v.id("crm_products"),
  recipientEmail: v.string(),
  subject: v.string(),
  body: v.string(),
  bodyDocument: v.optional(v.string()),
});

async function upsertEmailSuppression(
  ctx: MutationCtx,
  args: {
    recipientEmail: string;
    reason: ForecastEmailSuppressionReason;
    sourceActivityId?: Id<"crm_forecast_email_activities">;
    providerEmailId?: string;
  },
) {
  const recipientEmail = normalizeForecastRecipientEmail(args.recipientEmail);
  const existing = await ctx.db
    .query("crm_forecast_email_suppressions")
    .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
    .unique();
  const now = new Date().toISOString();
  if (!existing) {
    return ctx.db.insert("crm_forecast_email_suppressions", {
      recipientEmail,
      reason: args.reason,
      sourceActivityId: args.sourceActivityId,
      providerEmailId: args.providerEmailId,
      createdAt: now,
      updatedAt: now,
    });
  }
  const reason =
    forecastEmailSuppressionPriority[args.reason] >=
    forecastEmailSuppressionPriority[existing.reason]
      ? args.reason
      : existing.reason;
  await ctx.db.patch(existing._id, {
    reason,
    sourceActivityId: args.sourceActivityId ?? existing.sourceActivityId,
    providerEmailId: args.providerEmailId ?? existing.providerEmailId,
    updatedAt: now,
  });
  return existing._id;
}

function campaignRequestKey(userId: string, requestKey: string) {
  const normalized = `${userId}:${requestKey.trim()}`;
  if (normalized.length <= userId.length + 1 || normalized.length > 240) {
    throw new ConvexError("A valid campaign request key is required.");
  }
  return normalized;
}

async function loadEmailPreferenceByToken(ctx: QueryCtx | MutationCtx, rawToken: string) {
  const token = rawToken.trim();
  if (!token || token.length > 200) return null;
  const activity = await ctx.db
    .query("crm_forecast_email_activities")
    .withIndex("by_unsubscribeToken", (index) => index.eq("unsubscribeToken", token))
    .unique();
  if (!activity) return null;
  const recipientEmail = normalizeForecastRecipientEmail(activity.recipientEmail);
  const explicitSuppression = await ctx.db
    .query("crm_forecast_email_suppressions")
    .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
    .unique();
  const emailHistory = await ctx.db
    .query("crm_forecast_email_activities")
    .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
    .collect();
  const historicalSuppression = strongestHistoricalForecastEmailSuppression(emailHistory);
  const reason = explicitSuppression?.reason ?? historicalSuppression?.reason;
  return {
    activity,
    recipientEmail,
    explicitSuppression,
    historicalSuppression,
    state:
      reason === "unsubscribed"
        ? ("unsubscribed" as const)
        : reason
          ? ("blocked" as const)
          : ("eligible" as const),
    reason,
  };
}

export const getEmailPreferenceByToken = internalQuery({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const preference = await loadEmailPreferenceByToken(ctx, args.token);
    if (!preference) return { valid: false as const };
    return {
      valid: true as const,
      state: preference.state,
      reason: preference.reason ? suppressionReasonLabel(preference.reason) : null,
    };
  },
});

export const queueCampaign = mutation({
  args: {
    requestKey: v.string(),
    dealIds: v.array(v.id("crm_deals")),
    templateSelections: v.array(selectionValidator),
  },
  handler: async (ctx) => {
    await requireForecastEditor(ctx);
    throw new ConvexError(
      "Forecast email delivery was upgraded to immediate sending. Refresh the page and try again.",
    );
  },
});

export const prepareImmediateCampaign = internalMutation({
  args: {
    actorUserId: v.id("users"),
    requestKey: v.string(),
    dealIds: v.array(v.id("crm_deals")),
    templateSelections: v.array(selectionValidator),
  },
  handler: async (ctx, args) => {
    const viewer = await requireForecastEditorByUserId(ctx, args.actorUserId);
    const emailSender = await requireUserEmailSender(ctx, viewer);
    const requestKey = campaignRequestKey(String(viewer._id), args.requestKey);
    const savedCampaign = await ctx.db.query("crm_forecast_email_campaigns")
      .withIndex("by_requestKey", index => index.eq("requestKey", requestKey)).unique();
    if (savedCampaign?.contentPreparedAt) {
      const activities = await ctx.db.query("crm_forecast_email_activities")
        .withIndex("by_campaign", index => index.eq("campaignId", savedCampaign._id)).collect();
      const snapshots = await ctx.db.query("crm_forecast_email_recipient_snapshots")
        .withIndex("by_campaign", index => index.eq("campaignId", savedCampaign._id)).collect();
      const attempted = new Set(activities.map(activity => String(activity.dealId)));
      // Reapply current recipient suppression/archive rules without changing original content.
      const currentPreview = await buildCampaignPreview(ctx, externalDisplayName(viewer), args.dealIds, args.templateSelections);
      const eligible = new Map(currentPreview.recipients.map(recipient => [String(recipient.dealId), recipient.recipientEmail]));
      return { campaignId: savedCampaign._id, requestedCount: savedCampaign.requestedCount,
        excludedCount: savedCampaign.excludedCount,
        recipients: snapshots.filter(recipient => !attempted.has(String(recipient.dealId)) && eligible.get(String(recipient.dealId)) === recipient.recipientEmail).map(({ dealId, templateId, productId, recipientEmail, subject, body, bodyDocument }) => ({ dealId, templateId, productId, recipientEmail, subject, body, bodyDocument })),
        alreadyPrepared: true, emailSender };
    }
    const preview = await buildCampaignPreview(
      ctx,
      externalDisplayName(viewer),
      args.dealIds,
      args.templateSelections,
    );
    if (!preview.recipients.length) {
      throw new ConvexError(
        "No eligible recipients remain. Review the exclusion reasons before sending.",
      );
    }

    const staleCutoff = Date.now() - 5 * 60 * 1_000;
    for (const dealId of Array.from(new Set(args.dealIds))) {
      const activities = await ctx.db
        .query("crm_forecast_email_activities")
        .withIndex("by_deal", (index) => index.eq("dealId", dealId))
        .collect();
      for (const activity of activities) {
        if (activity.status === "queued" && Date.parse(activity.createdAt) < staleCutoff) {
          await ctx.db.patch(activity._id, {
            status: "failed",
            errorMessage:
              "Email did not leave the previous delivery queue. It is safe to send again.",
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }

    const previous = await ctx.db
      .query("crm_forecast_email_campaigns")
      .withIndex("by_requestKey", (index) => index.eq("requestKey", requestKey))
      .unique();
    if (previous) {
      const existingActivities = await ctx.db
        .query("crm_forecast_email_activities")
        .withIndex("by_campaign", (index) => index.eq("campaignId", previous._id))
        .collect();
      const attemptedDeals = new Set(existingActivities.map((activity) => String(activity.dealId)));
      return {
        campaignId: previous._id,
        requestedCount: previous.requestedCount,
        excludedCount: previous.excludedCount,
        recipients: preview.recipients.filter(
          (recipient) => !attemptedDeals.has(String(recipient.dealId)),
        ),
        alreadyPrepared: true,
        emailSender,
      };
    }

    const now = new Date().toISOString();
    const campaignId = await ctx.db.insert("crm_forecast_email_campaigns", {
      requestKey,
      status: "queued",
      requestedCount: preview.requestedCount,
      queuedCount: preview.recipients.length,
      contentPreparedAt: now,
      excludedCount: preview.excluded.length,
      sentCount: 0,
      failedCount: 0,
      initiatedByUserId: viewer._id,
      initiatedByName: viewer.fullName,
      createdAt: now,
      updatedAt: now,
    });

    for (const { dealId, templateId, productId, recipientEmail, subject, body, bodyDocument } of preview.recipients) {
      await ctx.db.insert("crm_forecast_email_recipient_snapshots", { campaignId, dealId, templateId, productId, recipientEmail, subject, body, bodyDocument });
    }

    return {
      campaignId,
      requestedCount: preview.requestedCount,
      excludedCount: preview.excluded.length,
      recipients: preview.recipients,
      alreadyPrepared: false,
      emailSender,
    };
  },
});

export const recordImmediateEmailAttempt = internalMutation({
  args: {
    campaignId: v.id("crm_forecast_email_campaigns"),
    recipient: immediateRecipientValidator,
    providerEmailId: v.string(),
    replyToEmail: v.string(),
    senderEmail: v.string(),
    unsubscribeToken: v.string(),
  },
  handler: async (ctx, args) => {
    const campaign = await ctx.db.get(args.campaignId);
    if (!campaign) throw new ConvexError("Forecast email campaign was not found.");
    const existing = (
      await ctx.db
        .query("crm_forecast_email_activities")
        .withIndex("by_campaign", (index) => index.eq("campaignId", args.campaignId))
        .collect()
    ).find((activity) => activity.dealId === args.recipient.dealId);
    if (existing) return existing._id;

    const now = new Date().toISOString();
    return ctx.db.insert("crm_forecast_email_activities", {
      dealId: args.recipient.dealId,
      campaignId: args.campaignId,
      templateId: args.recipient.templateId,
      productId: args.recipient.productId,
      recipientEmail: args.recipient.recipientEmail,
      subjectSnapshot: args.recipient.subject,
      bodySnapshot: args.recipient.body,
      bodyDocumentSnapshot: args.recipient.bodyDocument,
      replyToEmail: args.replyToEmail,
      senderEmail: args.senderEmail,
      unsubscribeToken: args.unsubscribeToken,
      providerEmailId: args.providerEmailId,
      status: "queued",
      sentByUserId: campaign.initiatedByUserId,
      sentByName: campaign.initiatedByName,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const markImmediateEmailSent = internalMutation({
  args: { providerEmailId: v.string() },
  handler: async (ctx, args) => {
    const activity = await ctx.db
      .query("crm_forecast_email_activities")
      .withIndex("by_providerEmailId", (index) => index.eq("providerEmailId", args.providerEmailId))
      .unique();
    if (!activity || activity.acceptedAt || activity.status === "failed") return;
    const now = new Date().toISOString();
    if (activity.status === "queued") {
      await ctx.db.patch(activity._id, { status: "sent", acceptedAt: now, updatedAt: now });
    } else {
      await ctx.db.patch(activity._id, { acceptedAt: now });
    }
    await ctx.db.patch(activity.dealId, {
      lastContactedAt: now,
      updatedAt: now,
      updatedByUserId: activity.sentByUserId,
    });
    await recordDealActivity(ctx, activity.dealId, now, true);
    const actor = await ctx.db.get(activity.sentByUserId);
    if (actor) {
      await reclassifyDealOpportunity(
        ctx,
        activity.dealId,
        actor,
        "forecast-campaign-email-accepted",
        { contacted: true },
        undefined,
        { contactOnly: true },
      );
    }
  },
});

export const markImmediateEmailFailed = internalMutation({
  args: { providerEmailId: v.string(), errorMessage: v.string() },
  handler: async (ctx, args) => {
    const activity = await ctx.db
      .query("crm_forecast_email_activities")
      .withIndex("by_providerEmailId", (index) => index.eq("providerEmailId", args.providerEmailId))
      .unique();
    if (!activity || activity.status !== "queued") return;
    await ctx.db.patch(activity._id, {
      status: "failed",
      errorMessage: args.errorMessage,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const finalizeImmediateCampaign = internalMutation({
  args: { campaignId: v.id("crm_forecast_email_campaigns") },
  handler: async (ctx, args) => {
    const campaign = await ctx.db.get(args.campaignId);
    if (!campaign) throw new ConvexError("Forecast email campaign was not found.");
    const activities = await ctx.db
      .query("crm_forecast_email_activities")
      .withIndex("by_campaign", (index) => index.eq("campaignId", args.campaignId))
      .collect();
    const failedCount = activities.filter((activity) => activity.status === "failed").length;
    const pendingCount = activities.filter((activity) => activity.status === "queued").length;
    const sentCount = activities.length - failedCount - pendingCount;
    const status =
      pendingCount > 0
        ? sentCount > 0
          ? ("partially_queued" as const)
          : ("queued" as const)
        : sentCount === 0
          ? ("failed" as const)
          : failedCount > 0 || campaign.excludedCount > 0
            ? ("partially_sent" as const)
            : ("sent" as const);
    if (
      pendingCount === 0 &&
      activities.length >= campaign.queuedCount &&
      (campaign.status === "sent" ||
        campaign.status === "partially_sent" ||
        campaign.status === "failed")
    ) {
      return { status: campaign.status, sentCount, failedCount };
    }
    const now = new Date().toISOString();
    await ctx.db.patch(campaign._id, {
      status,
      sentCount,
      failedCount,
      updatedAt: now,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: campaign.initiatedByUserId,
      actorDisplayName: campaign.initiatedByName,
      eventType: "forecast.campaign_sent",
      aggregateType: "forecast",
      aggregateId: campaign._id,
      detail: `Sent ${sentCount} Forecast email(s); ${failedCount} failed.`,
      data: {
        requestedCount: campaign.requestedCount,
        sentCount,
        failedCount,
        excludedCount: campaign.excludedCount,
      },
    });
    return { status, sentCount, failedCount };
  },
});

export const handleEmailEvent = internalMutation({
  args: vOnEmailEventArgs,
  handler: async (ctx, args) => {
    const activity = await ctx.db
      .query("crm_forecast_email_activities")
      .withIndex("by_providerEmailId", (index) => index.eq("providerEmailId", String(args.id)))
      .unique();
    if (!activity) return;
    const status = args.event.type.replace("email.", "") as
      | "sent"
      | "delivered"
      | "delivery_delayed"
      | "bounced"
      | "complained"
      | "failed"
      | "opened"
      | "clicked";
    const errorMessage =
      args.event.type === "email.bounced"
        ? args.event.data.bounce.message
        : args.event.type === "email.failed"
          ? args.event.data.failed.reason
          : undefined;
    await ctx.db.patch(activity._id, {
      status,
      errorMessage,
      providerEventAt: args.event.created_at,
      updatedAt: new Date().toISOString(),
    });
    if (status === "bounced" || status === "complained") {
      await upsertEmailSuppression(ctx, {
        recipientEmail: activity.recipientEmail,
        reason: status,
        sourceActivityId: activity._id,
        providerEmailId: activity.providerEmailId,
      });
    }
  },
});

export const unsubscribeByToken = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const preference = await loadEmailPreferenceByToken(ctx, args.token);
    if (!preference) return { accepted: false as const };
    const { activity } = preference;
    await upsertEmailSuppression(ctx, {
      recipientEmail: activity.recipientEmail,
      reason: "unsubscribed",
      sourceActivityId: activity._id,
      providerEmailId: activity.providerEmailId,
    });
    return { accepted: true as const, state: "unsubscribed" as const };
  },
});

export const resubscribeByToken = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const preference = await loadEmailPreferenceByToken(ctx, args.token);
    if (!preference) return { accepted: false as const, state: "invalid" as const };
    if (preference.state === "blocked") {
      return {
        accepted: false as const,
        state: "blocked" as const,
        reason: preference.reason ? suppressionReasonLabel(preference.reason) : null,
      };
    }
    if (preference.state === "eligible") {
      return { accepted: true as const, state: "eligible" as const };
    }

    const historical = preference.historicalSuppression;
    if (preference.explicitSuppression && historical) {
      await ctx.db.patch(preference.explicitSuppression._id, {
        reason: historical.reason,
        sourceActivityId: historical.sourceActivityId,
        providerEmailId: historical.providerEmailId,
        updatedAt: new Date().toISOString(),
      });
      return {
        accepted: true as const,
        state: "blocked" as const,
        reason: suppressionReasonLabel(historical.reason),
      };
    }
    if (preference.explicitSuppression) {
      await ctx.db.delete(preference.explicitSuppression._id);
    }
    return { accepted: true as const, state: "eligible" as const };
  },
});

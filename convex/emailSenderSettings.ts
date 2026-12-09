import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { loadCompanyProfile } from "./companyProfile";
import {
  buildEmailFrom,
  buildEmailSenderAddress,
  normalizeEmailSenderLocalPart,
} from "./emailSenderSettings.lib";
import { externalDisplayName } from "./ownerMatching.lib";

async function requireActiveViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  return user;
}

export const getMyEmailSettings = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireActiveViewer(ctx);
    const profile = await loadCompanyProfile(ctx);
    const settings = await ctx.db
      .query("user_email_settings")
      .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
      .unique();
    return {
      configured: Boolean(settings),
      localPart: settings?.localPart ?? "",
      emailAddress: settings?.emailAddress ?? "",
      domain: profile.emailSenderDomain,
      displayName: externalDisplayName(viewer),
      crmName: viewer.fullName,
      emailDisplayName: viewer.emailDisplayName ?? "",
      from: settings ? buildEmailFrom(externalDisplayName(viewer), settings.emailAddress, profile.companyName) : "",
      updatedAt: settings?.updatedAt ?? null,
    };
  },
});

export const updateMyEmailSettings = mutation({
  args: { localPart: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    const profile = await loadCompanyProfile(ctx);
    const domain = profile.emailSenderDomain;
    let localPart: string;
    try {
      localPart = normalizeEmailSenderLocalPart(args.localPart, domain);
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : "Invalid email name.");
    }
    const emailAddress = buildEmailSenderAddress(localPart, domain);
    const [existing, addressOwner] = await Promise.all([
      ctx.db
        .query("user_email_settings")
        .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
        .unique(),
      ctx.db
        .query("user_email_settings")
        .withIndex("by_emailAddress", (index) => index.eq("emailAddress", emailAddress))
        .unique(),
    ]);
    if (addressOwner && addressOwner.userId !== viewer._id) {
      throw new ConvexError("This sender address is already assigned to another user.");
    }
    if (existing?.emailAddress === emailAddress) {
      return {
        configured: true,
        localPart,
        emailAddress,
        domain,
        displayName: externalDisplayName(viewer),
        from: buildEmailFrom(externalDisplayName(viewer), emailAddress, profile.companyName),
        updatedAt: existing.updatedAt,
      };
    }
    const now = new Date().toISOString();
    let settingsId;
    if (existing) {
      settingsId = existing._id;
      await ctx.db.patch(existing._id, {
        localPart,
        emailAddress,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
    } else {
      settingsId = await ctx.db.insert("user_email_settings", {
        userId: viewer._id,
        localPart,
        emailAddress,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
      // First time this user's email is set up: send the welcome email (never contains a password).
      await ctx.scheduler.runAfter(0, internal.notificationEmailActions.sendWelcome, { userId: viewer._id });
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "settings.email_sender_updated",
      aggregateType: "settings",
      aggregateId: String(settingsId),
      detail: `${viewer.fullName} updated their personal email sender address.`,
      data: { emailAddress },
      metadata: existing ? { previousEmailAddress: existing.emailAddress } : null,
    });
    return {
      configured: true,
      localPart,
      emailAddress,
      domain,
      displayName: externalDisplayName(viewer),
      from: buildEmailFrom(externalDisplayName(viewer), emailAddress, profile.companyName),
      updatedAt: now,
    };
  },
});

// The name recipients see in emails and other outside communication. Blank uses the CRM name.
export const updateMyEmailDisplayName = mutation({
  args: { emailDisplayName: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    const name = args.emailDisplayName.replace(/[\r\n<>"]/g, " ").replace(/\s+/g, " ").trim();
    if (name.length > 80) throw new ConvexError("The name in emails must be 80 characters or fewer.");
    const next = name && name !== viewer.fullName ? name : undefined;
    if ((viewer.emailDisplayName ?? undefined) === next) return { emailDisplayName: next ?? "" };
    const now = new Date().toISOString();
    await ctx.db.patch(viewer._id, { emailDisplayName: next, updatedAt: now, updatedByUserId: viewer._id });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "user.profile_changed",
      aggregateType: "user",
      aggregateId: viewer._id,
      detail: `${viewer.fullName} updated the name shown in their emails.`,
      data: { emailDisplayName: next ?? null },
      metadata: { previousEmailDisplayName: viewer.emailDisplayName ?? null },
    });
    return { emailDisplayName: next ?? "" };
  },
});

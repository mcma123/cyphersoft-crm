import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { validateEmailAttachmentFile } from "./bulkEmail.lib";
import { canAccessOrganizationManagementModule } from "./organizationManagementAccess";

export function canManagePriceList(profileKey: string) {
  return profileKey === "admin" || profileKey === "sales_manager";
}

export function canUploadEmailAttachments(profileKey: string) {
  return canAccessOrganizationManagementModule(profileKey, "tasks", "edit");
}

async function requireActiveUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user || user.status !== "active") throw new ConvexError("This account is not active.");
  return user;
}

function mapAttachment(attachment: Doc<"crm_email_attachments">) {
  return {
    id: attachment._id,
    name: attachment.name,
    contentType: attachment.contentType,
    size: attachment.size,
    kind: attachment.kind,
    uploadedByName: attachment.uploadedByName,
    updatedAt: attachment.updatedAt,
  };
}

export async function getActivePriceList(ctx: QueryCtx | MutationCtx) {
  return (
    await ctx.db
      .query("crm_email_attachments")
      .withIndex("by_kind_active", (index) => index.eq("kind", "price_list").eq("active", true))
      .order("desc")
      .take(1)
  )[0] ?? null;
}

// Senders may attach the active price list or general files they uploaded themselves.
export async function loadSendableAttachments(
  ctx: QueryCtx | MutationCtx,
  actorUserId: Id<"users">,
  attachmentIds: Id<"crm_email_attachments">[],
) {
  const unique = Array.from(new Set(attachmentIds));
  const attachments: Doc<"crm_email_attachments">[] = [];
  for (const attachmentId of unique) {
    const attachment = await ctx.db.get(attachmentId);
    if (!attachment || !attachment.active) {
      throw new ConvexError("An attachment is no longer available. Remove it and try again.");
    }
    if (attachment.kind === "general" && attachment.uploadedByUserId !== actorUserId) {
      throw new ConvexError("You can only attach files you uploaded.");
    }
    attachments.push(attachment);
  }
  return attachments;
}

/** For send actions: the attachments this user may send (price list, or files they uploaded). */
export const getSendableAttachments = internalQuery({
  args: { actorUserId: v.id("users"), attachmentIds: v.array(v.id("crm_email_attachments")) },
  handler: async (ctx, args) =>
    (await loadSendableAttachments(ctx, args.actorUserId, args.attachmentIds)).map((attachment) => ({
      name: attachment.name,
      storageId: attachment.storageId,
      contentType: attachment.contentType,
      size: attachment.size,
    })),
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireActiveUser(ctx);
    if (!canUploadEmailAttachments(user.profileKey) && !canManagePriceList(user.profileKey)) {
      throw new ConvexError("You do not have permission to upload email attachments.");
    }
    return ctx.storage.generateUploadUrl();
  },
});

export const saveUploadedAttachment = mutation({
  args: {
    storageId: v.id("_storage"),
    name: v.string(),
    kind: v.union(v.literal("price_list"), v.literal("general")),
  },
  handler: async (ctx, args) => {
    const user = await requireActiveUser(ctx);
    const allowed =
      args.kind === "price_list"
        ? canManagePriceList(user.profileKey)
        : canUploadEmailAttachments(user.profileKey);
    if (!allowed) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError(
        args.kind === "price_list"
          ? "Only administrators and sales managers can replace the price list."
          : "You do not have permission to upload email attachments.",
      );
    }
    const metadata = await ctx.db.system.get(args.storageId);
    if (!metadata) throw new ConvexError("The uploaded file was not found.");
    const contentType = (metadata.contentType ?? "").toLowerCase();
    const error = validateEmailAttachmentFile({ name: args.name, size: metadata.size, contentType });
    if (error) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError(error);
    }

    const now = new Date().toISOString();
    if (args.kind === "price_list") {
      const previous = await ctx.db
        .query("crm_email_attachments")
        .withIndex("by_kind_active", (index) => index.eq("kind", "price_list").eq("active", true))
        .collect();
      for (const attachment of previous) {
        await ctx.db.patch(attachment._id, { active: false, updatedAt: now });
      }
    }
    const attachmentId = await ctx.db.insert("crm_email_attachments", {
      name: args.name.trim(),
      storageId: args.storageId,
      contentType,
      size: metadata.size,
      kind: args.kind,
      active: true,
      uploadedByUserId: user._id,
      uploadedByName: user.fullName,
      createdAt: now,
      updatedAt: now,
    });
    if (args.kind === "price_list") {
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: user._id,
        actorDisplayName: user.fullName,
        eventType: "settings.price_list_updated",
        aggregateType: "settings",
        aggregateId: attachmentId,
        detail: `${user.fullName} uploaded the price list ${args.name.trim()}.`,
        data: { attachmentId, size: metadata.size, contentType },
      });
    }
    const attachment = await ctx.db.get(attachmentId);
    return mapAttachment(attachment!);
  },
});

// Removes an unsent general upload; the stored file is deleted once nothing can reference it.
export const discardAttachment = mutation({
  args: { attachmentId: v.id("crm_email_attachments") },
  handler: async (ctx, args) => {
    const user = await requireActiveUser(ctx);
    const attachment = await ctx.db.get(args.attachmentId);
    if (!attachment || attachment.kind !== "general" || attachment.uploadedByUserId !== user._id) {
      return { discarded: false };
    }
    await ctx.db.patch(attachment._id, { active: false, updatedAt: new Date().toISOString() });
    return { discarded: true };
  },
});

export const removePriceList = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireActiveUser(ctx);
    if (!canManagePriceList(user.profileKey)) {
      throw new ConvexError("Only administrators and sales managers can remove the price list.");
    }
    const current = await getActivePriceList(ctx);
    if (!current) return { removed: false };
    const now = new Date().toISOString();
    await ctx.db.patch(current._id, { active: false, updatedAt: now });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: user._id,
      actorDisplayName: user.fullName,
      eventType: "settings.price_list_updated",
      aggregateType: "settings",
      aggregateId: current._id,
      detail: `${user.fullName} removed the price list ${current.name}.`,
      data: { attachmentId: current._id, removed: true },
    });
    return { removed: true };
  },
});

export const getPriceList = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireActiveUser(ctx);
    const current = await getActivePriceList(ctx);
    return {
      priceList: current ? mapAttachment(current) : null,
      downloadUrl: current ? await ctx.storage.getUrl(current.storageId) : null,
      canManage: canManagePriceList(user.profileKey),
    };
  },
});

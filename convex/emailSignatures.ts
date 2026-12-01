import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import {
  maxSignatureBytes,
  SIGNATURE_CONTENT_TYPE,
  validateSignatureDimensions,
} from "./emailSignature.lib";

const SIGNATURE_UPLOAD_MAX_AGE_MS = 60 * 60 * 1000;

// Every active user manages only their own drawn email signature.
async function requireActiveViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  return user;
}

function findSignature(ctx: QueryCtx | MutationCtx, user: Doc<"users">) {
  return ctx.db
    .query("user_email_signatures")
    .withIndex("by_userId", (index) => index.eq("userId", user._id))
    .unique();
}

async function deleteStoredFile(ctx: MutationCtx, storageId: Doc<"user_email_signatures">["storageId"]) {
  // A file that is already gone must not block replacing or removing the signature.
  if (await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
}

async function audit(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  aggregateId: string,
  detail: string,
  data: Record<string, unknown>,
  now: string,
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "settings.email_signature_updated",
    aggregateType: "settings",
    aggregateId,
    detail,
    data,
    metadata: null,
  });
}

export const getMySignature = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireActiveViewer(ctx);
    const signature = await findSignature(ctx, viewer);
    if (!signature) return null;
    return {
      url: await ctx.storage.getUrl(signature.storageId),
      enabled: signature.enabled,
      width: signature.width,
      height: signature.height,
      source: signature.source ?? "drawn",
      updatedAt: signature.updatedAt,
    };
  },
});

export const generateSignatureUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireActiveViewer(ctx);
    return ctx.storage.generateUploadUrl();
  },
});

export const saveMySignature = mutation({
  args: {
    storageId: v.id("_storage"),
    width: v.number(),
    height: v.number(),
    // "uploaded" for an image file converted to PNG in the browser; omitted for a drawn signature.
    source: v.optional(v.union(v.literal("drawn"), v.literal("uploaded"))),
  },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    const file = await ctx.db.system.get(args.storageId);
    if (!file) throw new ConvexError("The uploaded signature could not be found. Try again.");
    const source = args.source ?? "drawn";
    const dimensionError = validateSignatureDimensions(args.width, args.height, source);
    const typeError =
      file.contentType !== SIGNATURE_CONTENT_TYPE ? "Signatures must be PNG images." : null;
    const maxBytes = maxSignatureBytes(source);
    const sizeError =
      file.size > maxBytes
        ? `Signatures must be ${Math.round(maxBytes / 1024)} KB or smaller.`
        : null;
    const error = typeError ?? sizeError ?? dimensionError;
    if (error) throw new ConvexError(error);
    // Only a fresh upload may become a signature: replacing/removing a signature deletes its file,
    // so a file already owned by an attachment or another user's signature must never be claimed.
    const [attachmentOwner, signatureOwner] = await Promise.all([
      ctx.db
        .query("crm_email_attachments")
        .filter((q) => q.eq(q.field("storageId"), args.storageId))
        .first(),
      ctx.db
        .query("user_email_signatures")
        .filter((q) => q.eq(q.field("storageId"), args.storageId))
        .first(),
    ]);
    if (
      attachmentOwner ||
      (signatureOwner && signatureOwner.userId !== viewer._id) ||
      Date.now() - file._creationTime > SIGNATURE_UPLOAD_MAX_AGE_MS
    ) {
      throw new ConvexError("Upload the signature again before saving.");
    }

    const existing = await findSignature(ctx, viewer);
    const now = new Date().toISOString();
    let signatureId;
    if (existing) {
      signatureId = existing._id;
      if (existing.storageId !== args.storageId) await deleteStoredFile(ctx, existing.storageId);
      await ctx.db.patch(existing._id, {
        storageId: args.storageId,
        width: args.width,
        height: args.height,
        source,
        updatedAt: now,
      });
    } else {
      signatureId = await ctx.db.insert("user_email_signatures", {
        userId: viewer._id,
        storageId: args.storageId,
        width: args.width,
        height: args.height,
        source,
        enabled: true,
        updatedAt: now,
      });
    }
    await audit(
      ctx,
      viewer,
      String(signatureId),
      `${viewer.fullName} ${existing ? "replaced" : "added"} their email signature${source === "uploaded" ? " (uploaded image)" : ""}.`,
      { action: existing ? "replaced" : "added", source, width: args.width, height: args.height },
      now,
    );
    return { enabled: existing?.enabled ?? true, updatedAt: now };
  },
});

export const setSignatureEnabled = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    const existing = await findSignature(ctx, viewer);
    if (!existing) throw new ConvexError("Draw and save a signature first.");
    if (existing.enabled === args.enabled) return { enabled: args.enabled };
    const now = new Date().toISOString();
    await ctx.db.patch(existing._id, { enabled: args.enabled, updatedAt: now });
    await audit(
      ctx,
      viewer,
      String(existing._id),
      `${viewer.fullName} ${args.enabled ? "enabled" : "disabled"} their email signature.`,
      { action: args.enabled ? "enabled" : "disabled" },
      now,
    );
    return { enabled: args.enabled };
  },
});

export const removeMySignature = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireActiveViewer(ctx);
    const existing = await findSignature(ctx, viewer);
    if (!existing) return { removed: false };
    await deleteStoredFile(ctx, existing.storageId);
    await ctx.db.delete(existing._id);
    const now = new Date().toISOString();
    await audit(
      ctx,
      viewer,
      String(existing._id),
      `${viewer.fullName} removed their email signature.`,
      { action: "removed" },
      now,
    );
    return { removed: true };
  },
});

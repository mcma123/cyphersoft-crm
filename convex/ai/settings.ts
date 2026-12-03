import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import { appendAdminAuditEvent } from "../adminAudit.lib";
import { defaultWorkspaceSettings } from "../adminSettings";
import {
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_TRANSCRIPTION_MODEL_ID,
  TRANSCRIPTION_MODEL_OPTIONS,
  isAllowedTranscriptionModel,
  isValidModelId,
  resolveChatModelId,
  resolveTranscriptionModelId,
  roleLabel,
} from "./settings.lib";

/** The signed-in, active user. Every assistant entry point starts here. */
export async function requireAssistantUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  return requireActiveUserById(ctx, userId);
}

/** Re-check a server-derived user id inside background work (no auth context there). */
export async function requireActiveUserById(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  return user;
}

async function loadCompanySettings(ctx: QueryCtx | MutationCtx) {
  return ctx.db.query("ai_settings").first();
}

async function loadUserSettings(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return ctx.db
    .query("ai_user_settings")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
}

function companyView(settings: Doc<"ai_settings"> | null) {
  return {
    chatModelId: settings?.chatModelId ?? DEFAULT_CHAT_MODEL_ID,
    transcriptionModelId: resolveTranscriptionModelId(settings),
    allowUserModelOverride: settings?.allowUserModelOverride ?? false,
    updatedAt: settings?.updatedAt ?? null,
  };
}

/** Settings shown in the assistant and in admin Settings. Any active user may read them. */
export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireAssistantUser(ctx);
    const company = await loadCompanySettings(ctx);
    const mine = await loadUserSettings(ctx, user._id);
    return {
      company: companyView(company),
      myChatModelId: mine?.chatModelId ?? null,
      effectiveChatModelId: resolveChatModelId(company, mine?.chatModelId),
      transcriptionModelOptions: TRANSCRIPTION_MODEL_OPTIONS.map((option) => ({ ...option })),
      canManage: user.profileKey === "admin",
      openRouterConfigured: Boolean(process.env.OPENROUTER_API_KEY),
    };
  },
});

/** Admin only: company default chat model, speech-to-text model, and whether users may pick their own. */
export const updateCompanySettings = mutation({
  args: {
    chatModelId: v.string(),
    transcriptionModelId: v.string(),
    allowUserModelOverride: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    if (user.profileKey !== "admin") {
      throw new ConvexError("Administrator access is required.");
    }
    const chatModelId = args.chatModelId.trim();
    if (!isValidModelId(chatModelId)) throw new ConvexError("Choose a valid chat model.");
    if (!isAllowedTranscriptionModel(args.transcriptionModelId)) {
      throw new ConvexError("Choose a valid speech-to-text model.");
    }
    const now = new Date().toISOString();
    const existing = await loadCompanySettings(ctx);
    const next = {
      chatModelId,
      transcriptionModelId: args.transcriptionModelId,
      allowUserModelOverride: args.allowUserModelOverride,
      updatedAt: now,
      updatedByUserId: user._id,
    };
    if (existing) await ctx.db.patch(existing._id, next);
    else await ctx.db.insert("ai_settings", next);

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: user._id,
      actorDisplayName: user.fullName,
      eventType: "settings.ai_updated",
      aggregateType: "settings",
      aggregateId: "ai_settings",
      detail: `Set the AI assistant model to ${chatModelId}.`,
      data: {
        chatModelId,
        transcriptionModelId: args.transcriptionModelId,
        allowUserModelOverride: args.allowUserModelOverride,
      },
    });
    return null;
  },
});

/** A user's own chat model. Allowed only when admins turned on "allow users to pick". Null clears it. */
export const setMyChatModel = mutation({
  args: { chatModelId: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    const company = await loadCompanySettings(ctx);
    const chatModelId = args.chatModelId?.trim() || undefined;
    if (chatModelId) {
      if (!company?.allowUserModelOverride) {
        throw new ConvexError("Your administrator has not allowed choosing your own AI model.");
      }
      if (!isValidModelId(chatModelId)) throw new ConvexError("Choose a valid chat model.");
    }
    const now = new Date().toISOString();
    const existing = await loadUserSettings(ctx, user._id);
    if (existing) await ctx.db.patch(existing._id, { chatModelId, updatedAt: now });
    else await ctx.db.insert("ai_user_settings", { userId: user._id, chatModelId, updatedAt: now });
    return null;
  },
});

/**
 * Everything a reply needs about the user, loaded inside background work from the server-derived
 * user id. Fails if the account was disabled after the message was sent.
 */
export const getRuntimeContext = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const user = await requireActiveUserById(ctx, userId);
    const company = await loadCompanySettings(ctx);
    const mine = await loadUserSettings(ctx, userId);
    const workspace = await ctx.db.query("workspace_settings").first();
    return {
      userId: user._id,
      fullName: user.fullName,
      profileKey: user.profileKey,
      roleLabel: roleLabel(user.profileKey),
      chatModelId: resolveChatModelId(company, mine?.chatModelId),
      transcriptionModelId: company
        ? resolveTranscriptionModelId(company)
        : DEFAULT_TRANSCRIPTION_MODEL_ID,
      workspaceTimeZone: workspace?.timeZone ?? defaultWorkspaceSettings.timeZone,
      companyName: workspace?.companyName ?? defaultWorkspaceSettings.companyName,
    };
  },
});

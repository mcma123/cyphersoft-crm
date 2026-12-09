// Social Media CMS: posts composed in the CRM and published to LinkedIn, Facebook, Instagram, TikTok,
// YouTube, X, Threads and Bluesky through Zernio (socialActions.ts does the Zernio calls).
// Admins and sales managers can post; only admins connect or disconnect accounts (each costs money).
import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  MAX_POST_CONTENT,
  isSocialPlatform,
  mapZernioAccount,
  validateSocialDraft,
  type SocialDraft,
} from "./social.lib";
import {
  socialDestinationValidator,
  socialMediaItemValidator,
  socialPostStatusValidator,
  socialResultValidator,
} from "./socialValidators";
import { zernioConfigured } from "./zernioV2";
import { crmAppOrigin } from "./appUrl";
import { scheduleNotification } from "./notificationEmails";
import { socialFailureEmail } from "./notificationEmails.lib";

export function canUseSocial(user: Doc<"users">) {
  return user.status === "active" && (user.profileKey === "admin" || user.profileKey === "sales_manager");
}

/** The signed-in user, or (for the AI assistant) the given server-derived user, if they may use Social Media. */
export async function requireSocialUser(ctx: QueryCtx | MutationCtx, forUserId?: Id<"users">) {
  const userId = forUserId ?? (await getAuthUserId(ctx));
  if (!userId) throw new ConvexError("You must be signed in.");
  const user = await ctx.db.get(userId);
  if (!user || !canUseSocial(user)) throw new ConvexError("Only admins and sales managers can use Social Media.");
  return user;
}

/** For actions: the signed-in user, if they may use Social Media (and whether they're an admin). */
export const getSocialActor = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || !canUseSocial(user)) return null;
    return { _id: user._id, isAdmin: user.profileKey === "admin" };
  },
});

// ---------------------------------------------------------------------------------------------------
// Reading

export const getSocialOverview = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireSocialUser(ctx);
    const settings = await ctx.db.query("social_settings").first();
    const accounts = await ctx.db.query("social_accounts").take(200);
    return {
      zernioConfigured: zernioConfigured(),
      canManageAccounts: user.profileKey === "admin",
      statusUpdatesOn: Boolean(settings?.webhookId),
      accounts: accounts
        .filter((account) => isSocialPlatform(account.platform))
        .sort((a, b) => a.platform.localeCompare(b.platform) || a.displayName.localeCompare(b.displayName)),
    };
  },
});

export const listPosts = query({
  args: {
    paginationOpts: paginationOptsValidator,
    status: v.optional(socialPostStatusValidator),
  },
  handler: async (ctx, args) => {
    await requireSocialUser(ctx);
    if (args.status) {
      const status = args.status;
      return await ctx.db
        .query("social_posts")
        .withIndex("by_status_and_sortAt", (q) => q.eq("status", status))
        .order("desc")
        .paginate(args.paginationOpts);
    }
    return await ctx.db.query("social_posts").withIndex("by_sortAt").order("desc").paginate(args.paginationOpts);
  },
});

/** Posts in a date range, for the calendar (at most 400). */
export const listCalendar = query({
  args: { from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    await requireSocialUser(ctx);
    if (args.to <= args.from || args.to - args.from > 62 * 24 * 60 * 60 * 1000) {
      throw new ConvexError("Choose a range of at most two months.");
    }
    return await ctx.db
      .query("social_posts")
      .withIndex("by_sortAt", (q) => q.gte("sortAt", args.from).lt("sortAt", args.to))
      .take(400);
  },
});

export const getPost = query({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args) => {
    await requireSocialUser(ctx);
    return await ctx.db.get(args.postId);
  },
});

// ---------------------------------------------------------------------------------------------------
// Writing

const LOCKED_STATUSES = new Set(["publishing", "published", "partial"]);

export const savePostArgs = {
  postId: v.optional(v.id("social_posts")),
  content: v.string(),
  media: v.array(socialMediaItemValidator),
  destinations: v.array(socialDestinationValidator),
  mode: v.union(v.literal("draft"), v.literal("now"), v.literal("scheduled")),
  scheduledFor: v.optional(v.number()),
  timezone: v.optional(v.string()),
};

const savePostValidator = v.object(savePostArgs);

export const savePost = mutation({
  args: savePostArgs,
  handler: async (ctx, args) => savePostAsActor(ctx, await requireSocialUser(ctx), args),
});

/** Create or edit a post as the given (already permission-checked) user. Also used by the AI assistant. */
export async function savePostAsActor(
  ctx: MutationCtx,
  user: Doc<"users">,
  args: Infer<typeof savePostValidator>,
): Promise<Id<"social_posts">> {
  if (args.content.length > MAX_POST_CONTENT) throw new ConvexError("The post text is too long.");
  const draft: SocialDraft = {
    content: args.content,
    media: args.media,
    destinations: args.destinations,
    mode: args.mode,
    scheduledFor: args.scheduledFor,
    timezone: args.timezone,
  };
  // Every chosen account must still be connected.
  for (const destination of args.destinations) {
    const account = await ctx.db
      .query("social_accounts")
      .withIndex("by_zernioAccountId", (q) => q.eq("zernioAccountId", destination.zernioAccountId))
      .first();
    if (!account || account.status !== "connected" || account.platform !== destination.platform) {
      throw new ConvexError("One of the chosen accounts is no longer connected. Refresh the accounts and try again.");
    }
  }
  if (args.mode !== "draft") {
    const problems = validateSocialDraft(draft, Date.now());
    if (problems.length) throw new ConvexError(problems.join(" "));
  }
  const now = new Date().toISOString();
  const sortAt = args.mode === "scheduled" && args.scheduledFor ? args.scheduledFor : Date.now();
  const fields = {
    content: args.content,
    media: args.media,
    destinations: args.destinations,
    mode: args.mode,
    scheduledFor: args.mode === "scheduled" ? args.scheduledFor : undefined,
    timezone: args.timezone?.slice(0, 64),
    sortAt,
    lastError: undefined,
    updatedAt: now,
  };
  if (args.postId) {
    const existing = await ctx.db.get(args.postId);
    if (!existing) throw new ConvexError("That post no longer exists.");
    if (LOCKED_STATUSES.has(existing.status)) throw new ConvexError("A post that is published or publishing can't be edited.");
    // A post already scheduled in Zernio stays "scheduled" until the new version replaces it.
    await ctx.db.patch(existing._id, { ...fields, submitVersion: existing.submitVersion + 1 });
    return existing._id;
  }
  return await ctx.db.insert("social_posts", {
    ...fields,
    status: "draft",
    results: [],
    submitVersion: 1,
    createdByUserId: user._id,
    createdByName: user.fullName,
    createdAt: now,
  });
}

export const duplicatePost = mutation({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args) => {
    const user = await requireSocialUser(ctx);
    const post = await ctx.db.get(args.postId);
    if (!post) throw new ConvexError("That post no longer exists.");
    const now = new Date().toISOString();
    return await ctx.db.insert("social_posts", {
      content: post.content,
      media: post.media,
      destinations: post.destinations,
      mode: "draft",
      timezone: post.timezone,
      status: "draft",
      results: [],
      submitVersion: 1,
      sortAt: Date.now(),
      createdByUserId: user._id,
      createdByName: user.fullName,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const deletePost = mutation({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args) => {
    await requireSocialUser(ctx);
    const post = await ctx.db.get(args.postId);
    if (!post) return null;
    if (post.zernioPostId && (post.status === "scheduled" || LOCKED_STATUSES.has(post.status))) {
      throw new ConvexError(
        post.status === "scheduled"
          ? "Cancel the scheduled post first."
          : "Published posts stay in the history. Delete them on the platform itself.",
      );
    }
    await ctx.db.delete(post._id);
    return null;
  },
});

/** Upload URL for the fallback media path (file goes to Convex, then socialActions relays it). */
export const generateMediaUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireSocialUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

// ---------------------------------------------------------------------------------------------------
// Internal (used by socialActions.ts and the webhook)

export const getPostForAction = internalQuery({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args) => await ctx.db.get(args.postId),
});

export const getSettings = internalQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db.query("social_settings").first();
    const whatsapp = await ctx.db.query("crm_whatsapp_settings").first();
    return { settings, whatsappProfileId: whatsapp?.profileId ?? null };
  },
});

export const saveProfileId = internalMutation({
  args: { profileId: v.string() },
  handler: async (ctx, args) => {
    const settings = await ctx.db.query("social_settings").first();
    const updatedAt = new Date().toISOString();
    if (settings) await ctx.db.patch(settings._id, { profileId: args.profileId, updatedAt });
    else await ctx.db.insert("social_settings", { profileId: args.profileId, updatedAt });
    return null;
  },
});

export const saveWebhook = internalMutation({
  args: { webhookId: v.string(), webhookSecret: v.string() },
  handler: async (ctx, args) => {
    const settings = await ctx.db.query("social_settings").first();
    if (!settings) throw new ConvexError("Connect an account first.");
    await ctx.db.patch(settings._id, { ...args, updatedAt: new Date().toISOString() });
    return null;
  },
});

export const getWebhookSecret = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("social_settings").first())?.webhookSecret ?? null,
});

/** Replaces the stored accounts with Zernio's current list (raw account objects). */
export const replaceAccounts = internalMutation({
  args: { accounts: v.array(v.any()) },
  handler: async (ctx, args) => {
    const now = new Date().toISOString();
    const seen = new Set<string>();
    for (const raw of args.accounts) {
      const account = mapZernioAccount(raw);
      if (!account || !isSocialPlatform(account.platform)) continue;
      seen.add(account.zernioAccountId);
      const existing = await ctx.db
        .query("social_accounts")
        .withIndex("by_zernioAccountId", (q) => q.eq("zernioAccountId", account.zernioAccountId))
        .first();
      const fields = { ...account, lastSyncedAt: now };
      if (existing) await ctx.db.patch(existing._id, fields);
      else await ctx.db.insert("social_accounts", fields);
    }
    for (const stored of await ctx.db.query("social_accounts").take(500)) {
      if (!seen.has(stored.zernioAccountId)) await ctx.db.delete(stored._id);
    }
    return null;
  },
});

export const removeAccount = internalMutation({
  args: { zernioAccountId: v.string() },
  handler: async (ctx, args) => {
    const account = await ctx.db
      .query("social_accounts")
      .withIndex("by_zernioAccountId", (q) => q.eq("zernioAccountId", args.zernioAccountId))
      .first();
    if (account) await ctx.db.delete(account._id);
    return null;
  },
});

export const applyZernioResult = internalMutation({
  args: {
    postId: v.optional(v.id("social_posts")),
    zernioPostId: v.string(),
    status: socialPostStatusValidator,
    results: v.array(socialResultValidator),
  },
  handler: async (ctx, args) => {
    const post = args.postId
      ? await ctx.db.get(args.postId)
      : await ctx.db
          .query("social_posts")
          .withIndex("by_zernioPostId", (q) => q.eq("zernioPostId", args.zernioPostId))
          .first();
    if (!post) return null;
    // An older Zernio post (replaced by an edit) must not overwrite the current one.
    if (!args.postId && post.zernioPostId !== args.zernioPostId) return null;
    const failed = args.results.filter((result) => result.error);
    await ctx.db.patch(post._id, {
      zernioPostId: args.zernioPostId,
      status: args.status,
      results: args.results,
      lastError: failed.length ? failed.map((result) => `${result.platform}: ${result.error}`).join(" · ").slice(0, 1000) : undefined,
      updatedAt: new Date().toISOString(),
    });
    // Tell the author once per submission when the post fails or partly fails.
    if ((args.status === "failed" || args.status === "partial") && post.status !== args.status && failed.length) {
      const excerpt = post.content.trim().slice(0, 140) || "Media post";
      await scheduleNotification(ctx, {
        kind: "social_failure",
        userId: post.createdByUserId,
        preference: "socialFailures",
        content: socialFailureEmail({
          recipientName: post.createdByName,
          postExcerpt: excerpt.length === 140 ? `${excerpt}…` : excerpt,
          status: args.status,
          failures: failed.map((result) => ({
            platform: result.platform.charAt(0).toUpperCase() + result.platform.slice(1),
            error: result.error,
          })),
          postId: post._id,
          origin: crmAppOrigin(),
        }),
        sourceRef: `social-${args.status}:${post._id}:${post.submitVersion}`,
        targetType: "social_post",
        targetId: post._id,
        targetLabel: excerpt,
      });
    }
    return null;
  },
});

export const setPostError = internalMutation({
  args: { postId: v.id("social_posts"), message: v.string(), status: v.optional(socialPostStatusValidator) },
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    if (!post) return null;
    await ctx.db.patch(post._id, {
      lastError: args.message.slice(0, 1000),
      ...(args.status ? { status: args.status } : {}),
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const markCancelled = internalMutation({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    if (!post) return null;
    await ctx.db.patch(post._id, {
      status: "cancelled",
      zernioPostId: undefined,
      mode: "draft",
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

/** Backup for missed webhooks: refresh posts still publishing, or scheduled posts that are past due. */
export const dispatchRefresh = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const publishing = await ctx.db
      .query("social_posts")
      .withIndex("by_status_and_sortAt", (q) => q.eq("status", "publishing").lt("sortAt", now - 2 * 60 * 1000))
      .take(15);
    const overdue = await ctx.db
      .query("social_posts")
      .withIndex("by_status_and_sortAt", (q) => q.eq("status", "scheduled").lt("sortAt", now - 5 * 60 * 1000))
      .take(10);
    for (const post of [...publishing, ...overdue]) {
      if (!post.zernioPostId) continue;
      await ctx.scheduler.runAfter(0, internal.socialActions.refreshPostInternal, { postId: post._id });
    }
    return null;
  },
});

export type SocialPostDoc = Doc<"social_posts">;
export type SocialPostId = Id<"social_posts">;

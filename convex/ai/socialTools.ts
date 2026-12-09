// Server functions behind the AI assistant's Social Media tools. Each takes the server-derived user id
// and re-checks permission (requireAssistantTool, then requireSocialUser: admins and sales managers)
// before reading or writing. Drafts are saved with savePostAsActor, the same code as the Create tab;
// publishing goes through socialActions.publishPostForUser (Zernio) after the user approves.

import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import { zonedTimeToUtc } from "../bookingSlots.lib";
import { getWorkspaceTimeZone } from "../leads";
import { requireSocialUser, savePostAsActor } from "../social";
import {
  MAX_DESTINATIONS,
  SOCIAL_PLATFORMS,
  isSocialPlatform,
  validateSocialDraft,
} from "../social.lib";
import { socialPostStatusValidator } from "../socialValidators";
import { recordAssistantAction } from "./crmTools";
import { requireAssistantTool } from "./toolAccess";

const POST_LIST_LIMIT = 12;

const EDITABLE_STATUSES = new Set(["draft", "failed", "cancelled", "scheduled"]);

function postLink(post: Doc<"social_posts">) {
  return EDITABLE_STATUSES.has(post.status)
    ? `/social?tab=compose&edit=${post._id}`
    : "/social?tab=posts";
}

function postSummary(post: Doc<"social_posts">) {
  return {
    postId: post._id,
    status: post.status,
    text: post.content.slice(0, 160),
    channels: post.destinations.map((destination) => destination.platform),
    media: post.media.length,
    scheduledFor: post.scheduledFor ? new Date(post.scheduledFor).toISOString() : "",
    createdBy: post.createdByName,
    error: post.lastError ?? "",
    link: postLink(post),
  };
}

function platformLabel(platform: string) {
  return isSocialPlatform(platform) ? SOCIAL_PLATFORMS[platform].label : platform;
}

export const listSocial = internalQuery({
  args: { userId: v.id("users"), status: v.optional(socialPostStatusValidator) },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "list_social");
    await requireSocialUser(ctx, args.userId);
    const accounts = (await ctx.db.query("social_accounts").take(200)).filter(
      (account) => account.status === "connected",
    );
    const status = args.status;
    const posts = status
      ? await ctx.db
          .query("social_posts")
          .withIndex("by_status_and_sortAt", (q) => q.eq("status", status))
          .order("desc")
          .take(POST_LIST_LIMIT)
      : await ctx.db
          .query("social_posts")
          .withIndex("by_sortAt")
          .order("desc")
          .take(POST_LIST_LIMIT);
    return {
      accounts: accounts.map((account) => ({
        accountId: account.zernioAccountId,
        platform: account.platform,
        platformLabel: platformLabel(account.platform),
        name: account.displayName || account.username || platformLabel(account.platform),
        restricted: account.restricted ?? false,
      })),
      posts: posts.map(postSummary),
      note: accounts.length
        ? undefined
        : "No social accounts are connected yet. An admin connects them under Social Media > Accounts.",
    };
  },
});

export const getSocialPost = internalQuery({
  args: { userId: v.id("users"), postId: v.string() },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "get_social_post");
    await requireSocialUser(ctx, args.userId);
    const id = ctx.db.normalizeId("social_posts", args.postId);
    const post = id ? await ctx.db.get(id) : null;
    if (!post) throw new ConvexError("That post no longer exists.");
    return {
      ...postSummary(post),
      text: post.content,
      results: post.results.map((result) => ({
        platform: result.platform,
        status: result.status,
        url: result.url ?? "",
        error: result.error ?? "",
      })),
      canFetchPerformance:
        Boolean(post.zernioPostId) && (post.status === "published" || post.status === "partial"),
    };
  },
});

/** Destinations for the chosen connected accounts, keeping existing per-account options on edit. */
async function destinationsFor(
  ctx: MutationCtx,
  accountIds: string[],
  existing: Doc<"social_posts"> | null,
) {
  const unique = [...new Set(accountIds.map((id) => id.trim()).filter(Boolean))];
  if (unique.length === 0)
    throw new ConvexError("Choose at least one connected account to post to.");
  if (unique.length > MAX_DESTINATIONS)
    throw new ConvexError(`Choose at most ${MAX_DESTINATIONS} accounts.`);
  const destinations: Doc<"social_posts">["destinations"] = [];
  for (const accountId of unique) {
    const account = await ctx.db
      .query("social_accounts")
      .withIndex("by_zernioAccountId", (q) => q.eq("zernioAccountId", accountId))
      .first();
    if (!account || account.status !== "connected" || !isSocialPlatform(account.platform)) {
      throw new ConvexError(
        "One of the chosen accounts isn't connected. Look the accounts up again (list_social).",
      );
    }
    const previous = existing?.destinations.find(
      (destination) => destination.zernioAccountId === accountId,
    );
    const platform = account.platform;
    destinations.push(previous ?? { zernioAccountId: accountId, platform, options: {} });
  }
  return destinations;
}

export const saveSocialDraft = internalMutation({
  args: {
    userId: v.id("users"),
    postId: v.optional(v.string()),
    content: v.string(),
    accountIds: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "save_social_post");
    const user = await requireSocialUser(ctx, args.userId);
    const existingId = args.postId ? ctx.db.normalizeId("social_posts", args.postId) : null;
    const existing = existingId ? await ctx.db.get(existingId) : null;
    if (args.postId && !existing) throw new ConvexError("That post no longer exists.");
    const destinations = await destinationsFor(ctx, args.accountIds, existing);
    const postId = await savePostAsActor(ctx, user, {
      postId: existing?._id,
      content: args.content,
      media: existing?.media ?? [],
      destinations,
      mode: "draft",
      timezone: existing?.timezone,
    });
    const post = await ctx.db.get(postId);
    if (!post) throw new ConvexError("The post could not be saved.");
    await recordAssistantAction(ctx, user, {
      aggregateType: "social",
      aggregateId: postId,
      detail: `${existing ? "Edited" : "Drafted"} a social post with the AI assistant.`,
    });
    // What would still stop it publishing (e.g. Instagram needs an image): media is added on screen.
    const problems = validateSocialDraft(
      { content: post.content, media: post.media, destinations: post.destinations, mode: "now" },
      Date.now(),
    );
    return { post: postSummary(post), stillNeeded: problems };
  },
});

/** Before publishing: set the post to "post now" or "schedule" (validated), as the Create tab does. */
export const preparePublish = internalMutation({
  args: {
    userId: v.id("users"),
    postId: v.string(),
    mode: v.union(v.literal("now"), v.literal("scheduled")),
    /** YYYY-MM-DD and HH:MM in the company time zone, for a scheduled post. */
    date: v.optional(v.string()),
    time: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "publish_social_post");
    const user = await requireSocialUser(ctx, args.userId);
    const id = ctx.db.normalizeId("social_posts", args.postId);
    const post = id ? await ctx.db.get(id) : null;
    if (!post) throw new ConvexError("That post no longer exists.");
    const timeZone = await getWorkspaceTimeZone(ctx);
    let scheduledFor: number | undefined;
    if (args.mode === "scheduled") {
      const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(args.date ?? "");
      const time = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(args.time ?? "");
      if (!date || !time) throw new ConvexError("Give the date and time to schedule it for.");
      scheduledFor = zonedTimeToUtc(
        Number(date[1]),
        Number(date[2]),
        Number(date[3]),
        Number(time[1]) * 60 + Number(time[2]),
        timeZone,
      );
      if (scheduledFor < Date.now() + 60_000)
        throw new ConvexError("That time has already passed. Pick a later time.");
    }
    const postId = await savePostAsActor(ctx, user, {
      postId: post._id,
      content: post.content,
      media: post.media,
      destinations: post.destinations,
      mode: args.mode,
      scheduledFor,
      timezone: timeZone,
    });
    return { postId };
  },
});

export const getPostSummary = internalQuery({
  args: { userId: v.id("users"), postId: v.id("social_posts") },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "publish_social_post");
    await requireSocialUser(ctx, args.userId);
    const post = await ctx.db.get(args.postId);
    return post ? postSummary(post) : null;
  },
});

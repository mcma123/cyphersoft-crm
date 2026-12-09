// Social Media CMS: every call to Zernio (API v2). Accounts live in one Zernio profile shared with the
// WhatsApp number; posts are validated by Zernio before they are created; publishing results come
// back through the /zernio-social-webhook (http.ts) with social.dispatchRefresh as a backup.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { isSocialPlatform, mapZernioPost, validateSocialDraft, buildZernioPost, validationProblems } from "./social.lib";
import { zernioV2 } from "./zernioV2";

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
/** The fallback relay holds the file in memory, so it is kept small. */
const MAX_RELAY_BYTES = 100 * 1024 * 1024;
const ALLOWED_UPLOAD_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-m4v",
  "video/mpeg",
  "application/pdf",
]);

async function requireActor(ctx: ActionCtx, options: { admin?: boolean } = {}) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("You must be signed in.");
  const actor = await ctx.runQuery(internal.social.getSocialActor, { userId });
  if (!actor) throw new ConvexError("Only admins and sales managers can use Social Media.");
  if (options.admin && !actor.isAdmin) throw new ConvexError("Only admins can connect or disconnect social accounts.");
  return actor;
}

/** The Zernio profile social accounts belong to: saved, else the WhatsApp one, else the default. */
export async function ensureProfileId(ctx: ActionCtx): Promise<string> {
  const { settings, whatsappProfileId } = await ctx.runQuery(internal.social.getSettings, {});
  if (settings?.profileId) return settings.profileId;
  let profileId = whatsappProfileId;
  if (!profileId) {
    const profiles = await zernioV2<{ data?: Array<{ id: string; isDefault?: boolean }> }>("/profiles", { query: { limit: 50 } });
    const list = profiles.data ?? [];
    profileId = (list.find((profile) => profile.isDefault) ?? list[0])?.id ?? null;
  }
  if (!profileId) {
    const created = await zernioV2<{ id?: string }>("/profiles", {
      method: "POST",
      body: { name: "Cyphersoft CRM" },
      idempotencyKey: "crm-social-profile",
    });
    profileId = created.id ?? null;
  }
  if (!profileId) throw new ConvexError("Couldn't find or create a Zernio profile.");
  await ctx.runMutation(internal.social.saveProfileId, { profileId });
  return profileId;
}

async function syncAccountsInternal(ctx: ActionCtx) {
  const profileId = await ensureProfileId(ctx);
  const accounts: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 5; page++) {
    const result = await zernioV2<{ data?: unknown[]; pagination?: { nextCursor?: string | null; hasMore?: boolean } }>(
      "/accounts",
      { query: { profileId, limit: 100, cursor } },
    );
    accounts.push(...(result.data ?? []));
    if (!result.pagination?.hasMore || !result.pagination.nextCursor) break;
    cursor = result.pagination.nextCursor;
  }
  await ctx.runMutation(internal.social.replaceAccounts, { accounts });
  return accounts.length;
}

export const syncAccounts = action({
  args: {},
  handler: async (ctx): Promise<null> => {
    await requireActor(ctx);
    await syncAccountsInternal(ctx);
    return null;
  },
});

type ConnectionResult = {
  connectionId: string;
  status: string;
  authUrl: string | null;
  options: Array<{ id: string; name: string; kind: string; detail: string | null }>;
  error: string | null;
};

function readConnection(raw: Record<string, unknown>): ConnectionResult {
  const options = Array.isArray(raw.options) ? (raw.options as ConnectionResult["options"]) : [];
  const error = raw.error && typeof raw.error === "object" ? (raw.error as { message?: string }).message ?? null : null;
  return {
    connectionId: String(raw.id ?? ""),
    status: String(raw.status ?? "failed"),
    authUrl: typeof raw.authUrl === "string" ? raw.authUrl : null,
    options: options.slice(0, 100).map((option) => ({
      id: String(option.id),
      name: String(option.name ?? option.id),
      kind: String(option.kind ?? ""),
      detail: option.detail ?? null,
    })),
    error,
  };
}

function safeReturnUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConvexError("Invalid return address.");
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new ConvexError("The CRM must use HTTPS to connect accounts.");
  return url.toString();
}

/** Starts connecting a social account; the browser opens authUrl and comes back to returnUrl. */
export const startConnection = action({
  args: { platform: v.string(), returnUrl: v.string() },
  handler: async (ctx, args): Promise<ConnectionResult> => {
    await requireActor(ctx, { admin: true });
    if (!isSocialPlatform(args.platform)) throw new ConvexError("That platform isn't supported.");
    const profileId = await ensureProfileId(ctx);
    const raw = await zernioV2<Record<string, unknown>>("/connections", {
      method: "POST",
      body: { platform: args.platform, profileId, redirectUrl: safeReturnUrl(args.returnUrl) },
    });
    return readConnection(raw);
  },
});

export const getConnection = action({
  args: { connectionId: v.string() },
  handler: async (ctx, args): Promise<ConnectionResult> => {
    await requireActor(ctx, { admin: true });
    const raw = await zernioV2<Record<string, unknown>>(`/connections/${encodeURIComponent(args.connectionId)}`);
    const result = readConnection(raw);
    if (result.status === "connected") await syncAccountsInternal(ctx);
    return result;
  },
});

/** Finishes a connection that asked which pages / company pages to add. */
export const completeConnection = action({
  args: { connectionId: v.string(), optionIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<ConnectionResult> => {
    await requireActor(ctx, { admin: true });
    if (args.optionIds.length === 0 || args.optionIds.length > 25) throw new ConvexError("Choose between 1 and 25 pages.");
    const raw = await zernioV2<Record<string, unknown>>(`/connections/${encodeURIComponent(args.connectionId)}/complete`, {
      method: "POST",
      body: { optionIds: args.optionIds },
    });
    await syncAccountsInternal(ctx);
    return readConnection(raw);
  },
});

export const disconnectAccount = action({
  args: { zernioAccountId: v.string() },
  handler: async (ctx, args): Promise<null> => {
    await requireActor(ctx, { admin: true });
    await zernioV2(`/accounts/${encodeURIComponent(args.zernioAccountId)}`, { method: "DELETE" });
    await ctx.runMutation(internal.social.removeAccount, { zernioAccountId: args.zernioAccountId });
    return null;
  },
});

/** TikTok: who may view (privacy levels the creator allows) and the longest video. */
export const getPublishingLimits = action({
  args: { zernioAccountId: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ privacyLevels: Array<{ value: string; label: string }>; maxVideoDurationSec: number | null; canPostMore: boolean }> => {
    await requireActor(ctx);
    const raw = await zernioV2<{
      canPostMore?: boolean;
      privacyLevels?: Array<{ value: string; label: string }>;
      postingLimits?: { maxVideoDurationSec?: number };
    }>(`/accounts/${encodeURIComponent(args.zernioAccountId)}/publishing-limits`);
    return {
      privacyLevels: (raw.privacyLevels ?? []).map((level) => ({ value: String(level.value), label: String(level.label) })),
      maxVideoDurationSec: raw.postingLimits?.maxVideoDurationSec ?? null,
      canPostMore: raw.canPostMore !== false,
    };
  },
});

function checkUpload(contentType: string, size: number, max: number) {
  if (!ALLOWED_UPLOAD_TYPES.has(contentType)) throw new ConvexError("Use a JPG, PNG, WebP or GIF image, an MP4/MOV/WebM video or a PDF.");
  if (!Number.isFinite(size) || size <= 0) throw new ConvexError("The file is empty.");
  if (size > max) throw new ConvexError(`The file is too large (max ${Math.round(max / 1024 / 1024)} MB).`);
}

/** Step 1 of a direct upload: Zernio gives the browser a URL to PUT the file to. */
export const createMediaUpload = action({
  args: { filename: v.string(), contentType: v.string(), size: v.number() },
  handler: async (ctx, args): Promise<{ uploadId: string; uploadUrl: string; url: string }> => {
    await requireActor(ctx);
    checkUpload(args.contentType, args.size, MAX_UPLOAD_BYTES);
    const raw = await zernioV2<{ id?: string; uploadUrl?: string; url?: string }>("/media/uploads", {
      method: "POST",
      body: { filename: args.filename.slice(0, 200), contentType: args.contentType, size: args.size },
    });
    if (!raw.id || !raw.uploadUrl || !raw.url) throw new ConvexError("Zernio didn't return an upload address.");
    return { uploadId: raw.id, uploadUrl: raw.uploadUrl, url: raw.url };
  },
});

/** Step 2 of a direct upload, after the browser's PUT succeeded. */
export const completeMediaUpload = action({
  args: { uploadId: v.string() },
  handler: async (ctx, args): Promise<{ url: string }> => {
    await requireActor(ctx);
    const raw = await zernioV2<{ url?: string }>(`/media/uploads/${encodeURIComponent(args.uploadId)}/complete`, { method: "POST" });
    if (!raw.url) throw new ConvexError("Zernio didn't confirm the upload.");
    return { url: raw.url };
  },
});

/** Fallback when the browser can't upload to Zernio directly: the file went to Convex first. */
export const relayMediaUpload = action({
  args: { storageId: v.id("_storage"), filename: v.string(), contentType: v.string() },
  handler: async (ctx, args): Promise<{ url: string }> => {
    await requireActor(ctx);
    try {
      const blob = await ctx.storage.get(args.storageId);
      if (!blob) throw new ConvexError("The uploaded file is missing. Try again.");
      checkUpload(args.contentType, blob.size, MAX_RELAY_BYTES);
      const upload = await zernioV2<{ id?: string; uploadUrl?: string; url?: string }>("/media/uploads", {
        method: "POST",
        body: { filename: args.filename.slice(0, 200), contentType: args.contentType, size: blob.size },
      });
      if (!upload.id || !upload.uploadUrl) throw new ConvexError("Zernio didn't return an upload address.");
      const put = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": args.contentType }, body: blob });
      if (!put.ok) throw new ConvexError("Uploading the file to Zernio failed.");
      const done = await zernioV2<{ url?: string }>(`/media/uploads/${encodeURIComponent(upload.id)}/complete`, { method: "POST" });
      return { url: done.url ?? upload.url ?? "" };
    } finally {
      await ctx.storage.delete(args.storageId);
    }
  },
});

/** Sends a saved post to Zernio (publish now or schedule). Replaces an earlier scheduled version. */
export const submitPost = action({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args): Promise<{ status: string }> => {
    await requireActor(ctx);
    return submitPostCore(ctx, args.postId);
  },
});

async function submitPostCore(ctx: ActionCtx, postId: Id<"social_posts">): Promise<{ status: string }> {
  const post = await ctx.runQuery(internal.social.getPostForAction, { postId });
  if (!post) throw new ConvexError("That post no longer exists.");
  if (post.mode === "draft") throw new ConvexError("Choose Post now or Schedule.");
  const draft = {
    content: post.content,
    media: post.media,
    destinations: post.destinations,
    mode: post.mode,
    scheduledFor: post.scheduledFor,
    timezone: post.timezone,
  };
  const problems = validateSocialDraft(draft, Date.now());
  if (problems.length) {
    await ctx.runMutation(internal.social.setPostError, { postId: post._id, message: problems.join(" ") });
    throw new ConvexError(problems.join(" "));
  }
  const profileId = await ensureProfileId(ctx);
  const body = buildZernioPost(draft, { profileId, externalId: post._id });
  try {
    const validation = await zernioV2("/posts/validations", { method: "POST", body });
    const zernioProblems = validationProblems(validation);
    if (zernioProblems.length) throw new ConvexError(zernioProblems.join(" "));
    // An edited scheduled post: remove the old version in Zernio before creating the new one.
    if (post.zernioPostId && post.status === "scheduled") {
      try {
        await zernioV2(`/posts/${encodeURIComponent(post.zernioPostId)}`, { method: "DELETE" });
      } catch (error) {
        console.warn("Could not remove the earlier scheduled version", { error: String(error) });
      }
    }
    const created = await zernioV2("/posts", {
      method: "POST",
      body,
      idempotencyKey: `crm-social-${post._id}-v${post.submitVersion}`,
    });
    const mapped = mapZernioPost(created);
    if (!mapped) throw new ConvexError("Zernio didn't return the post.");
    await ctx.runMutation(internal.social.applyZernioResult, { postId: post._id, ...mapped });
    return { status: mapped.status };
  } catch (error) {
    const message = error instanceof ConvexError ? String(error.data) : "Couldn't send the post to Zernio.";
    await ctx.runMutation(internal.social.setPostError, { postId: post._id, message });
    throw error instanceof ConvexError ? error : new ConvexError(message);
  }
}

export const cancelPost = action({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args): Promise<null> => {
    await requireActor(ctx);
    return cancelPostCore(ctx, args.postId);
  },
});

async function cancelPostCore(ctx: ActionCtx, postId: Id<"social_posts">): Promise<null> {
  const post = await ctx.runQuery(internal.social.getPostForAction, { postId });
  if (!post) throw new ConvexError("That post no longer exists.");
  if (post.status !== "scheduled" || !post.zernioPostId) throw new ConvexError("Only scheduled posts can be cancelled.");
  await zernioV2(`/posts/${encodeURIComponent(post.zernioPostId)}`, { method: "DELETE" });
  await ctx.runMutation(internal.social.markCancelled, { postId: post._id });
  return null;
}

/** Retries only the platforms that failed. */
export const retryPost = action({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args): Promise<null> => {
    await requireActor(ctx);
    return retryPostCore(ctx, args.postId);
  },
});

async function retryPostCore(ctx: ActionCtx, postId: Id<"social_posts">): Promise<null> {
  const post = await ctx.runQuery(internal.social.getPostForAction, { postId });
  if (!post?.zernioPostId) throw new ConvexError("This post hasn't been sent yet.");
  if (post.status !== "failed" && post.status !== "partial") throw new ConvexError("Only failed posts can be retried.");
  await zernioV2(`/posts/${encodeURIComponent(post.zernioPostId)}/retries`, {
    method: "POST",
    body: {},
    idempotencyKey: `crm-social-retry-${post._id}-${Date.now()}`,
  });
  await ctx.runMutation(internal.social.setPostError, { postId: post._id, message: "", status: "publishing" });
  return null;
}

async function refresh(ctx: ActionCtx, postId: Id<"social_posts">) {
  const post = await ctx.runQuery(internal.social.getPostForAction, { postId });
  if (!post?.zernioPostId) return;
  const raw = await zernioV2(`/posts/${encodeURIComponent(post.zernioPostId)}`);
  const mapped = mapZernioPost(raw);
  if (mapped) await ctx.runMutation(internal.social.applyZernioResult, { postId, ...mapped });
}

export const refreshPost = action({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args): Promise<null> => {
    await requireActor(ctx);
    await refresh(ctx, args.postId);
    return null;
  },
});

export const refreshPostInternal = internalAction({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args): Promise<null> => {
    try {
      await refresh(ctx, args.postId);
    } catch (error) {
      console.warn("Social post refresh failed", { error: String(error) });
    }
    return null;
  },
});

/** Webhook delivery whose post object was cut short: read the full post from Zernio. */
export const refreshByZernioId = internalAction({
  args: { zernioPostId: v.string() },
  handler: async (ctx, args): Promise<null> => {
    const raw = await zernioV2(`/posts/${encodeURIComponent(args.zernioPostId)}`);
    const mapped = mapZernioPost(raw);
    if (mapped) await ctx.runMutation(internal.social.applyZernioResult, mapped);
    return null;
  },
});

/** Admin: have Zernio report publishing results to the CRM straight away. */
export const registerWebhook = action({
  args: {},
  handler: async (ctx): Promise<null> => {
    await requireActor(ctx, { admin: true });
    await ensureProfileId(ctx);
    const siteUrl = process.env.CONVEX_SITE_URL;
    if (!siteUrl) throw new ConvexError("The CRM's public URL is not available.");
    const raw = await zernioV2<{ id?: string; secret?: string }>("/webhooks", {
      method: "POST",
      body: {
        name: "Cyphersoft CRM social posts",
        url: `${siteUrl}/zernio-social-webhook`,
        events: ["post.published", "post.failed", "post.partial", "post.cancelled", "post.platform.published", "post.platform.failed"],
      },
    });
    if (!raw.id || !raw.secret) throw new ConvexError("Zernio didn't return the webhook details.");
    await ctx.runMutation(internal.social.saveWebhook, { webhookId: raw.id, webhookSecret: raw.secret });
    return null;
  },
});

/** Likes, comments, views… for a published post (whatever numbers Zernio has). */
export const fetchPostMetrics = action({
  args: { postId: v.id("social_posts") },
  handler: async (ctx, args): Promise<Array<{ label: string; value: number }>> => {
    await requireActor(ctx);
    return postMetricsCore(ctx, args.postId);
  },
});

async function postMetricsCore(ctx: ActionCtx, postId: Id<"social_posts">): Promise<Array<{ label: string; value: number }>> {
  const post = await ctx.runQuery(internal.social.getPostForAction, { postId });
  if (!post?.zernioPostId) throw new ConvexError("This post hasn't been published yet.");
  const raw = await zernioV2<{ data?: unknown[] }>("/metrics/posts", { query: { postId: post.zernioPostId } });
  const totals = new Map<string, number>();
  const add = (record: Record<string, unknown>, prefix = "") => {
    for (const [key, value] of Object.entries(record)) {
      if (typeof value === "number" && Number.isFinite(value) && !/id$|At$|duration/i.test(key)) {
        const label = `${prefix}${key}`;
        totals.set(label, (totals.get(label) ?? 0) + value);
      } else if (value && typeof value === "object" && !Array.isArray(value) && key === "metrics") {
        add(value as Record<string, unknown>);
      }
    }
  };
  for (const row of raw.data ?? []) if (row && typeof row === "object") add(row as Record<string, unknown>);
  return [...totals.entries()].slice(0, 16).map(([label, value]) => ({ label, value }));
}

// ---------------------------------------------------------------------------------------------------
// The same publishing steps for the AI assistant: it passes the server-derived user id (never one from
// the model or the browser) and the user has already approved the change in the chat.

async function requireActorById(ctx: ActionCtx, userId: Id<"users">) {
  const actor = await ctx.runQuery(internal.social.getSocialActor, { userId });
  if (!actor) throw new ConvexError("Only admins and sales managers can use Social Media.");
  return actor;
}

export const publishPostForUser = internalAction({
  args: {
    userId: v.id("users"),
    postId: v.id("social_posts"),
    action: v.union(v.literal("submit"), v.literal("cancel"), v.literal("retry")),
  },
  handler: async (ctx, args): Promise<{ status: string }> => {
    await requireActorById(ctx, args.userId);
    if (args.action === "cancel") {
      await cancelPostCore(ctx, args.postId);
      return { status: "cancelled" };
    }
    if (args.action === "retry") {
      await retryPostCore(ctx, args.postId);
      return { status: "publishing" };
    }
    return await submitPostCore(ctx, args.postId);
  },
});

export const postMetricsForUser = internalAction({
  args: { userId: v.id("users"), postId: v.id("social_posts") },
  handler: async (ctx, args): Promise<Array<{ label: string; value: number }>> => {
    await requireActorById(ctx, args.userId);
    return await postMetricsCore(ctx, args.postId);
  },
});

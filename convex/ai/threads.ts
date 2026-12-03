import { listUIMessages, syncStreams, vStreamArgs } from "@convex-dev/agent";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { threadStore } from "./agent";
import { RATE_LIMIT_MESSAGE, assistantRateLimiter } from "./rateLimits";
import { requireAssistantUser } from "./settings";

export const MAX_PROMPT_LENGTH = 4000;
const MAX_TITLE_LENGTH = 80;

function titleFromPrompt(prompt: string) {
  const firstLine = prompt.trim().split(/\r?\n/)[0] ?? "";
  return firstLine.length > 60 ? `${firstLine.slice(0, 57).trimEnd()}…` : firstLine || "New conversation";
}

/** Load a thread and make sure the signed-in user owns it. Unknown and foreign threads look the same. */
export async function requireOwnThread(
  ctx: QueryCtx | MutationCtx,
  threadId: string,
  userId: Id<"users">,
) {
  const thread = await ctx.runQuery(components.agent.threads.getThread, { threadId });
  if (!thread || thread.userId !== userId) {
    throw new ConvexError("Conversation not found.");
  }
  return thread;
}

export const createThread = mutation({
  args: { title: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    const title = args.title?.trim().slice(0, MAX_TITLE_LENGTH) || "New conversation";
    const { _id } = await ctx.runMutation(components.agent.threads.createThread, {
      userId: user._id,
      title,
    });
    return { threadId: _id };
  },
});

/** The signed-in user's conversations, newest first (for the conversation picker). */
export const listMyThreads = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    const result = await ctx.runQuery(components.agent.threads.listThreadsByUserId, {
      userId: user._id,
      order: "desc",
      paginationOpts: args.paginationOpts,
    });
    return {
      ...result,
      page: result.page
        .filter((thread) => thread.status === "active")
        .map((thread) => ({
          threadId: thread._id,
          title: thread.title ?? "New conversation",
          createdAt: thread._creationTime,
        })),
    };
  },
});

export const renameThread = mutation({
  args: { threadId: v.string(), title: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    await requireOwnThread(ctx, args.threadId, user._id);
    const title = args.title.trim().slice(0, MAX_TITLE_LENGTH);
    if (!title) throw new ConvexError("Enter a name for the conversation.");
    await ctx.runMutation(components.agent.threads.updateThread, {
      threadId: args.threadId,
      patch: { title },
    });
    return null;
  },
});

export const deleteThread = mutation({
  args: { threadId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    await requireOwnThread(ctx, args.threadId, user._id);
    // Messages and stream data are removed in the background, in batches.
    await threadStore.deleteThreadAsync(ctx, { threadId: args.threadId });
    return null;
  },
});

/** Messages for the chat window, including in-progress streamed replies (for useUIMessages). */
export const listThreadMessages = query({
  args: {
    threadId: v.string(),
    paginationOpts: paginationOptsValidator,
    streamArgs: vStreamArgs,
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    await requireOwnThread(ctx, args.threadId, user._id);
    const paginated = await listUIMessages(ctx, components.agent, {
      threadId: args.threadId,
      paginationOpts: args.paginationOpts,
    });
    const streams = await syncStreams(ctx, components.agent, {
      threadId: args.threadId,
      streamArgs: args.streamArgs,
    });
    return { ...paginated, streams };
  },
});

async function enforceMessageQuota(ctx: MutationCtx, userId: Id<"users">) {
  const { ok } = await assistantRateLimiter.limit(ctx, "sendMessage", { key: userId });
  if (!ok) throw new ConvexError(RATE_LIMIT_MESSAGE);
}

/**
 * Send a message. Starts a new conversation when no threadId is given. The reply is generated in
 * the background as the signed-in user (only the server-derived user id is passed along).
 */
export const sendMessage = mutation({
  args: {
    threadId: v.optional(v.string()),
    prompt: v.string(),
    timeZone: v.optional(v.string()),
    /** The lead open on screen, so "this lead" can be resolved. Ignored when not a valid lead id. */
    currentLeadId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    const prompt = args.prompt.trim();
    if (!prompt) throw new ConvexError("Type a message first.");
    if (prompt.length > MAX_PROMPT_LENGTH) {
      throw new ConvexError(`Messages can be up to ${MAX_PROMPT_LENGTH} characters.`);
    }
    await enforceMessageQuota(ctx, user._id);

    let threadId = args.threadId;
    if (threadId) {
      await requireOwnThread(ctx, threadId, user._id);
    } else {
      const created = await ctx.runMutation(components.agent.threads.createThread, {
        userId: user._id,
        title: titleFromPrompt(prompt),
      });
      threadId = created._id;
    }

    const { messageId } = await threadStore.saveMessage(ctx, {
      threadId,
      userId: user._id,
      prompt,
      skipEmbeddings: true,
    });
    await ctx.scheduler.runAfter(0, internal.ai.chat.generateReply, {
      threadId,
      promptMessageId: messageId,
      userId: user._id,
      timeZone: args.timeZone,
      currentLeadId: args.currentLeadId
        ? (ctx.db.normalizeId("crm_leads", args.currentLeadId) ?? undefined)
        : undefined,
    });
    return { threadId };
  },
});

/**
 * Approve or cancel a change the assistant proposed (a confirmation card). Only the conversation's
 * owner can answer. The tool's input was saved with the request, so it cannot be altered here.
 * Generation then continues in the background: an approved tool runs (and re-checks permission),
 * a cancelled one is reported back to the model as denied.
 */
export const respondToApproval = mutation({
  args: {
    threadId: v.string(),
    approvalId: v.string(),
    approved: v.boolean(),
    timeZone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantUser(ctx);
    await requireOwnThread(ctx, args.threadId, user._id);
    await enforceMessageQuota(ctx, user._id);
    const decision = { threadId: args.threadId, approvalId: args.approvalId };
    const { messageId } = args.approved
      ? await threadStore.approveToolCall(ctx, decision)
      : await threadStore.denyToolCall(ctx, { ...decision, reason: "The user cancelled this action." });
    await ctx.scheduler.runAfter(0, internal.ai.chat.generateReply, {
      threadId: args.threadId,
      promptMessageId: messageId,
      userId: user._id,
      timeZone: args.timeZone,
    });
    return null;
  },
});

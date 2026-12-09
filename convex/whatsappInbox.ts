// WhatsApp > Responses: the shared Zernio number's inbox, split by salesperson. Every function
// checks that the viewer owns the chat (or is an admin / Sales Manager) on the server. Replies are
// delivered by whatsappActions.ts (sendChatReply / sendChatTemplate). Chats are deleted after 7 days.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordDealActivity, recordLeadActivity } from "./crmActivity.lib";
import {
  chatPreview,
  chatRetentionCutoff,
  isReplyWindowOpen,
  MAX_CHAT_TEXT,
  replyWindowEndsAt,
} from "./whatsapp.lib";
import { canManageWhatsApp, requireViewer } from "./whatsappSends";
import { notifyAssignment } from "./notificationEmails";

const LIST_LIMIT = 50;
const SCAN_LIMIT = 300;
const MESSAGE_LIMIT = 100;
const PURGE_BATCH = 500;

function canSee(viewer: Pick<Doc<"users">, "_id" | "profileKey">, thread: Doc<"crm_whatsapp_threads">) {
  return thread.ownerUserId === viewer._id || canManageWhatsApp(viewer.profileKey);
}

async function requireThread(ctx: QueryCtx | MutationCtx, viewer: Doc<"users">, threadId: Id<"crm_whatsapp_threads">) {
  const thread = await ctx.db.get(threadId);
  // Same message whether it doesn't exist or belongs to someone else.
  if (!thread || !canSee(viewer, thread)) throw new ConvexError("This chat is not available.");
  return thread;
}

async function userNames(ctx: QueryCtx, ids: Array<Id<"users"> | undefined>) {
  const names = new Map<string, string>();
  for (const id of new Set(ids.filter((value): value is Id<"users"> => Boolean(value)))) {
    const user = await ctx.db.get(id);
    if (user) names.set(id, user.fullName);
  }
  return names;
}

// ---------------------------------------------------------------------------------------------
// Queries

export const listThreads = query({
  args: {
    filter: v.union(v.literal("mine"), v.literal("unread"), v.literal("unassigned"), v.literal("all")),
    ownerUserId: v.optional(v.id("users")),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const manager = canManageWhatsApp(viewer.profileKey);
    const byOwner = (ownerUserId: Id<"users"> | undefined) =>
      ctx.db
        .query("crm_whatsapp_threads")
        .withIndex("by_owner_lastMessageAt", (index) => index.eq("ownerUserId", ownerUserId))
        .order("desc")
        .take(SCAN_LIMIT);

    let rows: Doc<"crm_whatsapp_threads">[];
    if (!manager || args.filter === "mine") rows = await byOwner(viewer._id);
    else if (args.filter === "unassigned") rows = await byOwner(undefined);
    else if (args.ownerUserId) rows = await byOwner(args.ownerUserId);
    else rows = await ctx.db.query("crm_whatsapp_threads").withIndex("by_lastMessageAt").order("desc").take(SCAN_LIMIT);

    if (args.filter === "unread") rows = rows.filter((row) => row.unreadCount > 0);
    const search = args.search?.trim().toLowerCase();
    if (search) {
      const digits = search.replace(/\D/g, "");
      rows = rows.filter(
        (row) =>
          row.displayName.toLowerCase().includes(search) ||
          row.company.toLowerCase().includes(search) ||
          (digits.length >= 3 && row.phone.includes(digits)),
      );
    }
    const page = rows.slice(0, LIST_LIMIT);
    const names = manager ? await userNames(ctx, page.map((row) => row.ownerUserId)) : new Map<string, string>();
    const now = Date.now();
    return {
      canManage: manager,
      threads: page.map((row) => ({
        id: row._id,
        phone: row.phone,
        displayName: row.displayName,
        company: row.company,
        lastPreview: row.lastPreview,
        lastDirection: row.lastDirection,
        lastMessageAt: row.lastMessageAt,
        unreadCount: row.unreadCount,
        windowOpen: isReplyWindowOpen(row.lastInboundAt, now),
        ownerName: row.ownerUserId ? (names.get(row.ownerUserId) ?? null) : null,
      })),
    };
  },
});

export const getThread = query({
  args: { threadId: v.id("crm_whatsapp_threads") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const thread = await ctx.db.get(args.threadId);
    if (!thread || !canSee(viewer, thread)) return null;
    const newest = await ctx.db
      .query("crm_whatsapp_chat_messages")
      .withIndex("by_thread_createdAt", (index) => index.eq("threadId", thread._id))
      .order("desc")
      .take(MESSAGE_LIMIT);
    const optedOut = await ctx.db
      .query("crm_whatsapp_opt_outs")
      .withIndex("by_phone", (index) => index.eq("phone", thread.phone))
      .first();
    const names = await userNames(ctx, [thread.ownerUserId, ...newest.map((message) => message.sentByUserId)]);
    return {
      id: thread._id,
      phone: thread.phone,
      displayName: thread.displayName,
      company: thread.company,
      targetType: thread.targetType ?? null,
      targetId: thread.targetId ?? null,
      ownerUserId: thread.ownerUserId ?? null,
      ownerName: thread.ownerUserId ? (names.get(thread.ownerUserId) ?? null) : null,
      unreadCount: thread.unreadCount,
      windowEndsAt: replyWindowEndsAt(thread.lastInboundAt),
      optedOut: Boolean(optedOut),
      canReassign: canManageWhatsApp(viewer.profileKey),
      hasMore: newest.length === MESSAGE_LIMIT,
      messages: newest.reverse().map((message) => ({
        id: message._id,
        direction: message.direction,
        text: message.text,
        mediaType: message.mediaType ?? null,
        mediaUrl: message.mediaUrl ?? null,
        status: message.status,
        error: message.error ?? null,
        sentByName: message.sentByUserId ? (names.get(message.sentByUserId) ?? null) : null,
        createdAt: message.createdAt,
      })),
    };
  },
});

/** Unread chats for the sidebar badge: your own (plus unassigned ones for admins and managers). */
export const unreadTotal = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx).catch(() => null);
    if (!viewer) return 0;
    const owners: Array<Id<"users"> | undefined> = [viewer._id];
    if (canManageWhatsApp(viewer.profileKey)) owners.push(undefined);
    let total = 0;
    for (const ownerUserId of owners) {
      const rows = await ctx.db
        .query("crm_whatsapp_threads")
        .withIndex("by_owner_lastMessageAt", (index) => index.eq("ownerUserId", ownerUserId))
        .order("desc")
        .take(SCAN_LIMIT);
      for (const row of rows) if (row.unreadCount > 0) total += 1;
    }
    return total;
  },
});

/** People a manager can hand a chat to. */
export const listAssignableUsers = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    if (!canManageWhatsApp(viewer.profileKey)) return [];
    const users = await ctx.db.query("users").collect();
    return users
      .filter((user) => user.status === "active")
      .map((user) => ({ id: user._id, fullName: user.fullName }))
      .sort((left, right) => left.fullName.localeCompare(right.fullName));
  },
});

// ---------------------------------------------------------------------------------------------
// Mutations

export const markThreadRead = mutation({
  args: { threadId: v.id("crm_whatsapp_threads") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const thread = await requireThread(ctx, viewer, args.threadId);
    // A manager glancing at someone else's chat does not clear its owner's unread badge.
    if (thread.unreadCount > 0 && (thread.ownerUserId === viewer._id || !thread.ownerUserId)) {
      await ctx.db.patch(thread._id, { unreadCount: 0 });
    }
    return null;
  },
});

export const reassignThread = mutation({
  args: { threadId: v.id("crm_whatsapp_threads"), ownerUserId: v.id("users") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    if (!canManageWhatsApp(viewer.profileKey)) throw new ConvexError("Only admins and Sales Managers can reassign chats.");
    const thread = await requireThread(ctx, viewer, args.threadId);
    const owner = await ctx.db.get(args.ownerUserId);
    if (!owner || owner.status !== "active") throw new ConvexError("Choose an active user.");
    const changedOwner = thread.ownerUserId !== owner._id;
    await ctx.db.patch(thread._id, { ownerUserId: owner._id });
    if (changedOwner) {
      await notifyAssignment(ctx, {
        owner,
        actor: viewer,
        kind: "whatsapp",
        records: [{ id: thread._id, label: thread.displayName || thread.phone, detail: [thread.company, thread.phone].filter(Boolean).join(" · ") || null }],
      });
    }
    return { ownerName: owner.fullName };
  },
});

// ---------------------------------------------------------------------------------------------
// Sending (called by whatsappActions.ts)

export const prepareChatMessage = internalMutation({
  args: {
    actorUserId: v.id("users"),
    threadId: v.id("crm_whatsapp_threads"),
    kind: v.union(v.literal("text"), v.literal("template")),
    text: v.string(),
    clientKey: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await ctx.db.get(args.actorUserId);
    if (!viewer || viewer.status !== "active") throw new ConvexError("This account is not active.");
    const thread = await requireThread(ctx, viewer, args.threadId);
    const settings = await ctx.db.query("crm_whatsapp_settings").first();
    if (!settings) throw new ConvexError("Choose the WhatsApp number in WhatsApp > Settings first.");
    const optedOut = await ctx.db
      .query("crm_whatsapp_opt_outs")
      .withIndex("by_phone", (index) => index.eq("phone", thread.phone))
      .first();
    if (optedOut) throw new ConvexError("This number has opted out of WhatsApp messages.");
    const text = args.text.trim();
    if (!text) throw new ConvexError("Type a message first.");
    if (text.length > MAX_CHAT_TEXT) throw new ConvexError(`Keep the message under ${MAX_CHAT_TEXT} characters.`);
    if (args.kind === "text" && !isReplyWindowOpen(thread.lastInboundAt, Date.now())) {
      throw new ConvexError("The 24-hour reply window has closed. Send an approved template instead.");
    }

    const base = {
      accountId: settings.accountId,
      conversationId: thread.conversationId ?? null,
      phone: thread.phone,
      displayName: thread.displayName,
      company: thread.company,
      targetType: thread.targetType ?? null,
      targetId: thread.targetId ?? null,
      senderName: viewer.fullName,
    };
    const existing = await ctx.db
      .query("crm_whatsapp_chat_messages")
      .withIndex("by_thread_clientKey", (index) => index.eq("threadId", thread._id).eq("clientKey", args.clientKey))
      .first();
    if (existing && existing.status !== "failed") return { ...base, chatMessageId: existing._id, alreadySent: true };

    const now = new Date().toISOString();
    let chatMessageId = existing?._id;
    if (existing) await ctx.db.patch(existing._id, { status: "pending", error: undefined, text, createdAt: now });
    else {
      chatMessageId = await ctx.db.insert("crm_whatsapp_chat_messages", {
        threadId: thread._id,
        direction: "out",
        text,
        status: "pending",
        sentByUserId: viewer._id,
        clientKey: args.clientKey,
        createdAt: now,
      });
    }
    await ctx.db.patch(thread._id, {
      lastMessageAt: now,
      lastPreview: chatPreview(text),
      lastDirection: "out",
      ...(thread.ownerUserId === viewer._id ? { unreadCount: 0 } : {}),
      ...(!thread.ownerUserId ? { ownerUserId: viewer._id, unreadCount: 0 } : {}),
    });
    return { ...base, chatMessageId: chatMessageId!, alreadySent: false };
  },
});

export const markChatMessageSent = internalMutation({
  args: {
    chatMessageId: v.id("crm_whatsapp_chat_messages"),
    providerMessageId: v.string(),
    conversationId: v.optional(v.string()),
    text: v.optional(v.string()),
    /** Set for a template sent from Responses; free-text replies leave it out. */
    templateName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.chatMessageId);
    if (!message) return null;
    await ctx.db.patch(message._id, {
      status: "sent",
      providerMessageId: args.providerMessageId,
      error: undefined,
      ...(args.text ? { text: args.text.slice(0, MAX_CHAT_TEXT) } : {}),
    });
    const thread = await ctx.db.get(message.threadId);
    if (!thread) return null;
    const now = new Date().toISOString();
    // Activity "WhatsApp Sent": a permanent row per one-to-one send (chat messages are purged).
    if (message.sentByUserId && message.clientKey) {
      const logged = await ctx.db
        .query("crm_whatsapp_sent_log")
        .withIndex("by_chatMessageId", (index) => index.eq("chatMessageId", String(message._id)))
        .first();
      if (!logged) {
        await ctx.db.insert("crm_whatsapp_sent_log", {
          userId: message.sentByUserId,
          chatMessageId: String(message._id),
          kind: args.templateName ? "template" : "reply",
          ...(args.templateName ? { templateName: args.templateName } : {}),
          phone: thread.phone,
          recipientName: thread.displayName,
          company: thread.company,
          ...(thread.targetType && thread.targetId ? { targetType: thread.targetType, targetId: thread.targetId } : {}),
          preview: (args.text ?? message.text).slice(0, 300),
          sentAt: now,
        });
      }
    }
    if (args.conversationId && args.conversationId !== thread.conversationId) {
      await ctx.db.patch(thread._id, { conversationId: args.conversationId });
    }
    if (args.text) await ctx.db.patch(thread._id, { lastPreview: chatPreview(args.text) });
    // The reply counts as activity on the CRM record.
    if (thread.targetType === "lead" && thread.targetId) {
      await recordLeadActivity(ctx, thread.targetId as Id<"crm_leads">, now, true);
    } else if (thread.targetType === "deal" && thread.targetId) {
      await recordDealActivity(ctx, thread.targetId as Id<"crm_deals">, now, true);
    }
    return null;
  },
});

export const markChatMessageFailed = internalMutation({
  args: { chatMessageId: v.id("crm_whatsapp_chat_messages"), error: v.string() },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.chatMessageId);
    if (message) await ctx.db.patch(message._id, { status: "failed", error: args.error.slice(0, 500) });
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// 7-day reset (crons.ts, hourly)

export const purgeOldChats = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = chatRetentionCutoff(Date.now());
    const messages = await ctx.db
      .query("crm_whatsapp_chat_messages")
      .withIndex("by_createdAt", (index) => index.lt("createdAt", cutoff))
      .take(PURGE_BATCH);
    for (const message of messages) await ctx.db.delete(message._id);

    const threads = await ctx.db
      .query("crm_whatsapp_threads")
      .withIndex("by_lastMessageAt", (index) => index.lt("lastMessageAt", cutoff))
      .take(100);
    for (const thread of threads) {
      const leftovers = await ctx.db
        .query("crm_whatsapp_chat_messages")
        .withIndex("by_thread_createdAt", (index) => index.eq("threadId", thread._id))
        .take(PURGE_BATCH);
      for (const message of leftovers) await ctx.db.delete(message._id);
      await ctx.db.delete(thread._id);
    }

    const events = await ctx.db
      .query("crm_whatsapp_webhook_events")
      .withIndex("by_receivedAt", (index) => index.lt("receivedAt", cutoff))
      .take(PURGE_BATCH);
    for (const event of events) await ctx.db.delete(event._id);

    const more = messages.length === PURGE_BATCH || threads.length === 100 || events.length === PURGE_BATCH;
    if (more) await ctx.scheduler.runAfter(1000, internal.whatsappInbox.purgeOldChats, {});
    return { messages: messages.length, threads: threads.length, events: events.length, more };
  },
});

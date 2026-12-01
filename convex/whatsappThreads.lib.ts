// WhatsApp > Responses storage helpers shared by the webhook (whatsapp.ts), bulk sends
// (whatsappSends.ts), and the inbox (whatsappInbox.ts). One thread per customer number; its owner
// is the salesperson who last messaged the number from the CRM.
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import {
  chatPreview,
  chatRetentionCutoff,
  MAX_CHAT_TEXT,
  shouldAdvanceStatus,
  type WhatsAppMessageStatus,
} from "./whatsapp.lib";

type ChatStatus = Doc<"crm_whatsapp_chat_messages">["status"];

export async function threadByPhone(ctx: MutationCtx, phone: string) {
  return ctx.db
    .query("crm_whatsapp_threads")
    .withIndex("by_phone", (index) => index.eq("phone", phone))
    .first();
}

async function latestBroadcast(ctx: MutationCtx, phone: string) {
  return ctx.db
    .query("crm_whatsapp_messages")
    .withIndex("by_phone", (index) => index.eq("phone", phone))
    .order("desc")
    .first();
}

function chatStatusFrom(status: WhatsAppMessageStatus): ChatStatus {
  return status === "replied" ? "read" : status;
}

/** A customer message arrived: find or open their chat, add the message, and bump unread. */
export async function recordInboundChat(
  ctx: MutationCtx,
  args: {
    phone: string;
    text: string | null;
    senderName: string | null;
    conversationId: string | null;
    mediaType: string | null;
    mediaUrl: string | null;
    providerMessageId: string | null;
  },
  now: string,
) {
  if (args.providerMessageId) {
    const seen = await ctx.db
      .query("crm_whatsapp_chat_messages")
      .withIndex("by_providerMessageId", (index) => index.eq("providerMessageId", args.providerMessageId!))
      .first();
    if (seen) return seen.threadId;
  }
  const text = (args.text ?? "").slice(0, MAX_CHAT_TEXT);
  const preview = chatPreview(text, args.mediaType);
  let thread = await threadByPhone(ctx, args.phone);
  if (!thread) {
    const broadcast = await latestBroadcast(ctx, args.phone);
    const threadId = await ctx.db.insert("crm_whatsapp_threads", {
      phone: args.phone,
      ...(broadcast ? { ownerUserId: broadcast.actorUserId, targetType: broadcast.targetType, targetId: broadcast.targetId } : {}),
      displayName: (broadcast?.recipientName || args.senderName || "").slice(0, 200),
      company: (broadcast?.company ?? "").slice(0, 200),
      ...(args.conversationId ?? broadcast?.conversationId
        ? { conversationId: args.conversationId ?? broadcast?.conversationId }
        : {}),
      lastMessageAt: now,
      lastPreview: preview,
      lastDirection: "in",
      unreadCount: 0,
      createdAt: now,
    });
    // Show what the customer is answering: the CRM message they got, if it is still recent.
    const sentAt = broadcast?.sentAt;
    if (broadcast && sentAt && sentAt >= chatRetentionCutoff(Date.now()) && broadcast.renderedText) {
      await ctx.db.insert("crm_whatsapp_chat_messages", {
        threadId,
        direction: "out",
        text: broadcast.renderedText.slice(0, MAX_CHAT_TEXT),
        status: broadcast.status === "pending" ? "sent" : chatStatusFrom(broadcast.status),
        sentByUserId: broadcast.actorUserId,
        createdAt: sentAt,
      });
    }
    thread = (await ctx.db.get(threadId))!;
  }
  await ctx.db.insert("crm_whatsapp_chat_messages", {
    threadId: thread._id,
    direction: "in",
    text,
    ...(args.mediaType ? { mediaType: args.mediaType.slice(0, 40) } : {}),
    ...(args.mediaUrl ? { mediaUrl: args.mediaUrl.slice(0, 2000) } : {}),
    status: "delivered",
    ...(args.providerMessageId ? { providerMessageId: args.providerMessageId } : {}),
    createdAt: now,
  });
  await ctx.db.patch(thread._id, {
    lastMessageAt: now,
    lastInboundAt: now,
    lastPreview: preview,
    lastDirection: "in",
    unreadCount: thread.unreadCount + 1,
    ...(!thread.displayName && args.senderName ? { displayName: args.senderName.slice(0, 200) } : {}),
    ...(args.conversationId && args.conversationId !== thread.conversationId ? { conversationId: args.conversationId } : {}),
  });
  return thread._id;
}

/** Delivery updates for messages sent from a chat (sent -> delivered -> read, or failed). */
export async function advanceChatStatus(
  ctx: MutationCtx,
  messageIds: string[],
  status: WhatsAppMessageStatus,
  errorMessage: string | null,
) {
  for (const providerMessageId of messageIds) {
    const message = await ctx.db
      .query("crm_whatsapp_chat_messages")
      .withIndex("by_providerMessageId", (index) => index.eq("providerMessageId", providerMessageId))
      .first();
    if (!message || message.direction !== "out") continue;
    const next = chatStatusFrom(status);
    if (!shouldAdvanceStatus(message.status, next)) continue;
    await ctx.db.patch(message._id, {
      status: next,
      ...(next === "failed" ? { error: (errorMessage ?? "WhatsApp could not deliver the message.").slice(0, 500) } : {}),
    });
    return;
  }
}

/**
 * A bulk WhatsApp message went to a number that already has a chat: show it there and hand the
 * chat to the salesperson who sent it (the owner is whoever last messaged the number).
 */
export async function mirrorBulkMessageToThread(
  ctx: MutationCtx,
  message: Doc<"crm_whatsapp_messages">,
  actorUserId: Id<"users">,
  renderedText: string,
  providerMessageId: string,
  sentAt: string,
) {
  const thread = await threadByPhone(ctx, message.phone);
  if (!thread) return;
  await ctx.db.insert("crm_whatsapp_chat_messages", {
    threadId: thread._id,
    direction: "out",
    text: renderedText.slice(0, MAX_CHAT_TEXT),
    status: "sent",
    providerMessageId,
    sentByUserId: actorUserId,
    createdAt: sentAt,
  });
  await ctx.db.patch(thread._id, {
    ownerUserId: actorUserId,
    targetType: message.targetType,
    targetId: message.targetId,
    lastMessageAt: sentAt,
    lastPreview: chatPreview(renderedText),
    lastDirection: "out",
  });
}

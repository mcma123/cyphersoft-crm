// WhatsApp module: settings, opt-outs, the message log (Reports), and Zernio webhook handling.
// Zernio calls live in zernio.ts / whatsappActions.ts ("use node").
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { canManageWhatsApp, requireViewer } from "./whatsappSends";
import { advanceChatStatus, recordInboundChat } from "./whatsappThreads.lib";
import {
  isOptOutReply,
  normalizeWhatsAppNumber,
  shouldAdvanceStatus,
  statusForWebhookEvent,
  WHATSAPP_MESSAGE_STATUSES,
  type ParsedZernioWebhook,
  type WhatsAppMessageStatus,
} from "./whatsapp.lib";

const seesEveryone = (user: Doc<"users">) => user.profileKey === "admin" || user.profileKey === "sales_manager";

// ---------------------------------------------------------------------------------------------
// Settings

/** WhatsApp > Settings: connection state. Never returns the API key. */
export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const settings = await ctx.db.query("crm_whatsapp_settings").first();
    const live = process.env.ZERNIO_LIVE?.trim().toLowerCase() === "true";
    const testNumbers = (process.env.ZERNIO_TEST_NUMBERS ?? "")
      .split(/[,;\n]+/)
      .map((item) => normalizeWhatsAppNumber(item))
      .filter(Boolean) as string[];
    return {
      apiKeyConfigured: Boolean(process.env.ZERNIO_API_KEY?.trim()),
      webhookSecretConfigured: Boolean(process.env.ZERNIO_WEBHOOK_SECRET?.trim()),
      live,
      testNumbers,
      canManage: canManageWhatsApp(viewer.profileKey),
      account: settings
        ? {
            accountId: settings.accountId,
            label: settings.accountLabel,
            phoneNumber: settings.phoneNumber ?? null,
            webhookRegistered: Boolean(settings.webhookId),
            updatedAt: settings.updatedAt,
          }
        : null,
    };
  },
});

export const getSettingsInternal = internalQuery({
  args: {},
  handler: (ctx) => ctx.db.query("crm_whatsapp_settings").first(),
});

export const getViewerInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || user.status !== "active") return null;
    return { userId: user._id, fullName: user.fullName, canManage: canManageWhatsApp(user.profileKey) };
  },
});

export const saveAccount = internalMutation({
  args: {
    userId: v.id("users"),
    accountId: v.string(),
    accountLabel: v.string(),
    phoneNumber: v.optional(v.string()),
    profileId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("crm_whatsapp_settings").first();
    const now = new Date().toISOString();
    const fields = {
      accountId: args.accountId,
      accountLabel: args.accountLabel.slice(0, 200),
      phoneNumber: args.phoneNumber,
      profileId: args.profileId,
      updatedByUserId: args.userId,
      updatedAt: now,
    };
    if (existing) {
      // A different number needs its own webhook registration.
      await ctx.db.patch(existing._id, {
        ...fields,
        ...(existing.accountId !== args.accountId ? { webhookId: undefined, webhookUrl: undefined } : {}),
      });
    } else {
      await ctx.db.insert("crm_whatsapp_settings", fields);
    }
  },
});

export const saveWebhook = internalMutation({
  args: { userId: v.id("users"), webhookId: v.string(), webhookUrl: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("crm_whatsapp_settings").first();
    if (!existing) throw new ConvexError("Choose the WhatsApp number first.");
    await ctx.db.patch(existing._id, {
      webhookId: args.webhookId,
      webhookUrl: args.webhookUrl,
      updatedByUserId: args.userId,
      updatedAt: new Date().toISOString(),
    });
  },
});

// ---------------------------------------------------------------------------------------------
// Opt-outs

export const listOptOuts = query({
  args: {},
  handler: async (ctx) => {
    await requireViewer(ctx);
    const rows = await ctx.db.query("crm_whatsapp_opt_outs").order("desc").take(500);
    return rows.map((row) => ({ id: row._id, phone: row.phone, reason: row.reason, createdAt: row.createdAt }));
  },
});

export const addOptOut = mutation({
  args: { phone: v.string(), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    if (!canManageWhatsApp(viewer.profileKey)) throw new ConvexError("Only Admins and Sales Managers can do this.");
    const phone = normalizeWhatsAppNumber(args.phone);
    if (!phone) throw new ConvexError("Enter a valid phone number.");
    const existing = await ctx.db
      .query("crm_whatsapp_opt_outs")
      .withIndex("by_phone", (index) => index.eq("phone", phone))
      .first();
    if (existing) return { phone, added: false };
    await ctx.db.insert("crm_whatsapp_opt_outs", {
      phone,
      reason: (args.reason?.trim() || "Added by hand").slice(0, 200),
      createdByUserId: viewer._id,
      createdAt: new Date().toISOString(),
    });
    return { phone, added: true };
  },
});

export const removeOptOut = mutation({
  args: { id: v.id("crm_whatsapp_opt_outs") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    if (!canManageWhatsApp(viewer.profileKey)) throw new ConvexError("Only Admins and Sales Managers can do this.");
    await ctx.db.delete(args.id);
  },
});

// ---------------------------------------------------------------------------------------------
// Reports: the message log

const statusFilter = v.optional(
  v.union(...WHATSAPP_MESSAGE_STATUSES.map((status) => v.literal(status))),
);

async function visibleMessages(ctx: QueryCtx, viewer: Doc<"users">, days: number) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const rows = await ctx.db
    .query("crm_whatsapp_messages")
    .withIndex("by_createdAt", (index) => index.gte("createdAt", since))
    .order("desc")
    .take(5000);
  return seesEveryone(viewer) ? rows : rows.filter((row) => row.actorUserId === viewer._id);
}

export const listMessages = query({
  args: {
    days: v.optional(v.number()),
    status: statusFilter,
    search: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const days = Math.min(365, Math.max(1, Math.floor(args.days ?? 30)));
    const rows = await visibleMessages(ctx, viewer, days);
    const search = (args.search ?? "").trim().toLowerCase();
    const users = new Map<string, string>();
    const senderName = async (row: Doc<"crm_whatsapp_messages">) => {
      const key = String(row.actorUserId);
      if (!users.has(key)) users.set(key, (await ctx.db.get(row.actorUserId))?.fullName ?? "");
      return users.get(key) ?? "";
    };
    const counts = Object.fromEntries(WHATSAPP_MESSAGE_STATUSES.map((status) => [status, 0])) as Record<
      WhatsAppMessageStatus,
      number
    >;
    const byDay = new Map<string, Record<WhatsAppMessageStatus, number>>();
    for (const row of rows) {
      counts[row.status] += 1;
      const day = row.createdAt.slice(0, 10);
      const bucket =
        byDay.get(day) ??
        (Object.fromEntries(WHATSAPP_MESSAGE_STATUSES.map((status) => [status, 0])) as Record<WhatsAppMessageStatus, number>);
      bucket[row.status] += 1;
      byDay.set(day, bucket);
    }
    const filtered = rows.filter(
      (row) =>
        (!args.status || row.status === args.status) &&
        (!search ||
          `${row.recipientName} ${row.company} ${row.phone} ${row.templateName}`.toLowerCase().includes(search)),
    );
    const limit = Math.min(500, Math.max(1, Math.floor(args.limit ?? 200)));
    const messages = await Promise.all(
      filtered.slice(0, limit).map(async (row) => ({
        id: row._id,
        createdAt: row.createdAt,
        sentAt: row.sentAt ?? null,
        deliveredAt: row.deliveredAt ?? null,
        readAt: row.readAt ?? null,
        repliedAt: row.repliedAt ?? null,
        phone: row.phone,
        recipientName: row.recipientName,
        company: row.company,
        targetType: row.targetType,
        targetId: row.targetId,
        templateName: row.templateName,
        renderedText: row.renderedText ?? null,
        replyText: row.replyText ?? null,
        status: row.status,
        errorCode: row.errorCode ?? null,
        errorMessage: row.errorMessage ?? null,
        senderName: await senderName(row),
      })),
    );
    return {
      days,
      total: filtered.length,
      counts,
      byDay: Array.from(byDay.entries())
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([day, values]) => ({ day, ...values })),
      messages,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Webhooks (convex/http.ts /zernio-webhook, after the signature check)

export const handleWebhookEvent = internalMutation({
  args: {
    eventId: v.union(v.string(), v.null()),
    event: v.string(),
    messageIds: v.array(v.string()),
    phone: v.union(v.string(), v.null()),
    text: v.union(v.string(), v.null()),
    errorCode: v.union(v.string(), v.null()),
    errorMessage: v.union(v.string(), v.null()),
    test: v.boolean(),
    conversationId: v.union(v.string(), v.null()),
    direction: v.union(v.literal("incoming"), v.literal("outgoing"), v.null()),
    senderName: v.union(v.string(), v.null()),
    mediaType: v.union(v.string(), v.null()),
    mediaUrl: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args: ParsedZernioWebhook) => {
    const now = new Date().toISOString();
    if (args.eventId) {
      const seen = await ctx.db
        .query("crm_whatsapp_webhook_events")
        .withIndex("by_eventId", (index) => index.eq("eventId", args.eventId!))
        .first();
      if (seen) return { duplicate: true };
      await ctx.db.insert("crm_whatsapp_webhook_events", { eventId: args.eventId, event: args.event, receivedAt: now });
    }
    if (args.test) return { duplicate: false };

    const status = statusForWebhookEvent(args.event);
    if (status) {
      for (const messageId of args.messageIds) {
        const message = await ctx.db
          .query("crm_whatsapp_messages")
          .withIndex("by_providerMessageId", (index) => index.eq("providerMessageId", messageId))
          .first();
        if (!message || !shouldAdvanceStatus(message.status, status)) continue;
        await ctx.db.patch(message._id, {
          status,
          ...(status === "delivered" ? { deliveredAt: now } : {}),
          ...(status === "read" ? { readAt: now, deliveredAt: message.deliveredAt ?? now } : {}),
          ...(status === "failed"
            ? {
                errorCode: args.errorCode ?? undefined,
                errorMessage: (args.errorMessage ?? "WhatsApp could not deliver the message.").slice(0, 1000),
              }
            : {}),
          updatedAt: now,
        });
        if (status === "failed") {
          const send = await ctx.db.get(message.sendId);
          if (send) {
            await ctx.db.patch(send._id, {
              sentCount: Math.max(0, send.sentCount - 1),
              failedCount: send.failedCount + 1,
              updatedAt: now,
            });
          }
        }
        break;
      }
      await advanceChatStatus(ctx, args.messageIds, status, args.errorMessage);
      return { duplicate: false };
    }

    // Echoes of messages sent from the business number are not customer replies.
    if (args.event === "message.received" && args.phone && args.direction !== "outgoing") {
      // WhatsApp > Responses: the customer's message lands in their chat.
      await recordInboundChat(
        ctx,
        {
          phone: args.phone,
          text: args.text,
          senderName: args.senderName,
          conversationId: args.conversationId,
          mediaType: args.mediaType,
          mediaUrl: args.mediaUrl,
          providerMessageId: args.messageIds[0] ?? null,
        },
        now,
      );
      // The latest message we sent to this number was answered.
      const latest = await ctx.db
        .query("crm_whatsapp_messages")
        .withIndex("by_phone", (index) => index.eq("phone", args.phone!))
        .order("desc")
        .first();
      if (latest && latest.status !== "pending" && latest.status !== "failed" && latest.status !== "replied") {
        await ctx.db.patch(latest._id, {
          status: "replied",
          repliedAt: now,
          replyText: (args.text ?? "").slice(0, 2000),
          updatedAt: now,
        });
      }
      if (isOptOutReply(args.text)) {
        const existing = await ctx.db
          .query("crm_whatsapp_opt_outs")
          .withIndex("by_phone", (index) => index.eq("phone", args.phone!))
          .first();
        if (!existing) {
          await ctx.db.insert("crm_whatsapp_opt_outs", {
            phone: args.phone,
            reason: `Replied "${(args.text ?? "").trim().slice(0, 40)}"`,
            createdAt: now,
          });
        }
      }
    }
    return { duplicate: false };
  },
});

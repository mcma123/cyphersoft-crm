"use node";

// WhatsApp > Send delivery: one approved template message per recipient through Zernio
// (POST /inbox/conversations), in chunks like bulkEmailActions.ts. Records and permissions are
// handled by whatsappSends.ts mutations.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { issueBookingLinks } from "./bookingLinkActions";
import { paramMappingValidator, whatsappModuleValidator } from "./whatsappSends";
import {
  mappingUsesBookingLink,
  parseNumberList,
  previewTemplateText,
  renderTemplateParams,
  WHATSAPP_SEND_CHUNK,
  WHATSAPP_SEND_INTERVAL_MS,
  type WhatsAppParamMapping,
  validateParamMapping,
  type WhatsAppTemplateComponent,
} from "./whatsapp.lib";
import { requireZernioKey, ZernioError, zernioFetch } from "./zernio";
import { loadCompanyProfileForAction } from "./companyProfileActions";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Prepared = {
  inProgress: false;
  sendId: Id<"crm_whatsapp_sends">;
  accountId: string;
  templateName: string;
  templateLanguage: string;
  templateComponents: string;
  paramMapping: WhatsAppParamMapping[];
  senderName: string;
  recipients: Array<{
    messageId: Id<"crm_whatsapp_messages">;
    phone: string;
    name: string;
    company: string;
    email: string | null;
    targetType: string;
    targetId: string;
  }>;
};

type SendResult = {
  sendId: Id<"crm_whatsapp_sends">;
  status: "sending" | "sent" | "partially_sent" | "failed";
};

/** Live mode is off until ZERNIO_LIVE=true: only ZERNIO_TEST_NUMBERS get messages. */
function deliveryMode() {
  return {
    live: process.env.ZERNIO_LIVE?.trim().toLowerCase() === "true",
    testNumbers: parseNumberList(process.env.ZERNIO_TEST_NUMBERS),
  };
}

export const sendWhatsAppBulk = action({
  args: {
    module: whatsappModuleValidator,
    requestKey: v.string(),
    ids: v.array(v.string()),
    templateName: v.string(),
    templateLanguage: v.string(),
    templateComponents: v.string(),
    paramMapping: paramMappingValidator,
  },
  handler: async (ctx, args): Promise<SendResult> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    requireZernioKey();
    const prepared: Prepared | { inProgress: true; sendId: Id<"crm_whatsapp_sends"> } = await ctx.runMutation(
      internal.whatsappSends.prepareWhatsAppSend,
      { ...args, actorUserId },
    );
    if (prepared.inProgress) return { sendId: prepared.sendId, status: "sending" };

    const firstChunk = { ...prepared, recipients: prepared.recipients.slice(0, WHATSAPP_SEND_CHUNK) };
    try {
      await deliverChunk(ctx, actorUserId, firstChunk, { failRestOnLinkError: false });
    } catch (error) {
      await ctx.runMutation(internal.whatsappSends.releaseWhatsAppLease, { actorUserId, sendId: prepared.sendId });
      throw error instanceof ConvexError ? error : new ConvexError(error instanceof Error ? error.message : String(error));
    }
    if (prepared.recipients.length > WHATSAPP_SEND_CHUNK) {
      await ctx.scheduler.runAfter(WHATSAPP_SEND_INTERVAL_MS, internal.whatsappActions.continueWhatsAppBulk, {
        actorUserId,
        sendId: prepared.sendId,
      });
      return { sendId: prepared.sendId, status: "sending" };
    }
    await ctx.runMutation(internal.whatsappSends.finalizeWhatsAppSend, { actorUserId, sendId: prepared.sendId });
    const progress = await ctx.runQuery(internal.whatsappSends.getWhatsAppSendProgressForActor, {
      actorUserId,
      sendId: prepared.sendId,
    });
    return { sendId: prepared.sendId, status: progress?.status ?? "sent" };
  },
});

/** Next chunk of a large send; schedules itself until nothing is pending. */
export const continueWhatsAppBulk = internalAction({
  args: { actorUserId: v.id("users"), sendId: v.id("crm_whatsapp_sends") },
  handler: async (ctx, args) => {
    const chunk: Prepared = await ctx.runMutation(internal.whatsappSends.claimWhatsAppChunk, {
      actorUserId: args.actorUserId,
      sendId: args.sendId,
      limit: WHATSAPP_SEND_CHUNK,
    });
    if (chunk.recipients.length) {
      await deliverChunk(ctx, args.actorUserId, chunk, { failRestOnLinkError: true });
    }
    if (chunk.recipients.length === WHATSAPP_SEND_CHUNK) {
      await ctx.scheduler.runAfter(WHATSAPP_SEND_INTERVAL_MS, internal.whatsappActions.continueWhatsAppBulk, args);
      return;
    }
    await ctx.runMutation(internal.whatsappSends.finalizeWhatsAppSend, args);
  },
});

async function deliverChunk(
  ctx: ActionCtx,
  actorUserId: Id<"users">,
  prepared: Prepared,
  options: { failRestOnLinkError: boolean },
) {
  const components = JSON.parse(prepared.templateComponents) as WhatsAppTemplateComponent[];
  const template = { components };
  const mode = deliveryMode();
  const { companyName } = await loadCompanyProfileForAction(ctx);

  // {{booking_link}}: one personal booking link per recipient, as in bulk emails.
  const bookingLinks = new Map<string, string>();
  if (mappingUsesBookingLink(prepared.paramMapping) && prepared.recipients.length) {
    try {
      const urls = await issueBookingLinks(
        ctx,
        actorUserId,
        "manual",
        prepared.recipients.map((recipient) => ({
          ...(recipient.targetType === "lead" ? { leadId: recipient.targetId as Id<"crm_leads"> } : {}),
          ...(recipient.targetType === "deal" ? { dealId: recipient.targetId as Id<"crm_deals"> } : {}),
          recipientEmail: recipient.email ?? "",
          recipientName: recipient.name,
          company: recipient.company,
        })),
      );
      prepared.recipients.forEach((recipient, index) => {
        if (urls[index]) bookingLinks.set(String(recipient.messageId), urls[index]);
      });
    } catch (error) {
      if (!options.failRestOnLinkError) throw error;
      await ctx.runMutation(internal.whatsappSends.failPendingWhatsAppMessages, {
        actorUserId,
        sendId: prepared.sendId,
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      return;
    }
  }

  for (const [index, recipient] of prepared.recipients.entries()) {
    if (index > 0) await wait(WHATSAPP_SEND_INTERVAL_MS);
    const params = renderTemplateParams(prepared.paramMapping, {
      name: recipient.name,
      company: recipient.company,
      senderName: prepared.senderName,
      bookingLink: bookingLinks.get(String(recipient.messageId)),
      companyName,
    });
    const renderedText = previewTemplateText(template, params);
    const fail = (errorMessage: string, errorCode?: string) =>
      ctx.runMutation(internal.whatsappSends.markWhatsAppMessageFailed, {
        actorUserId,
        messageId: recipient.messageId,
        errorMessage,
        ...(errorCode ? { errorCode } : {}),
        params,
        renderedText,
      });

    if (!mode.live && !mode.testNumbers.has(recipient.phone)) {
      await fail(
        "Not sent: WhatsApp is in test mode. Only numbers in ZERNIO_TEST_NUMBERS get messages until ZERNIO_LIVE=true.",
        "test_mode",
      );
      continue;
    }
    try {
      const body = (await zernioFetch("/inbox/conversations", {
        method: "POST",
        // One delivery per message, even if this chunk is retried.
        idempotencyKey: `crm-wa-${String(recipient.messageId)}`,
        body: {
          accountId: prepared.accountId,
          participantId: recipient.phone,
          templateName: prepared.templateName,
          templateLanguage: prepared.templateLanguage,
          ...(params.length ? { templateParams: params } : {}),
        },
      })) as { data?: { messageId?: string; conversationId?: string }; messageId?: string; conversationId?: string };
      const providerMessageId = body.data?.messageId ?? body.messageId;
      if (!providerMessageId) throw new Error("Zernio did not return a message id.");
      await ctx.runMutation(internal.whatsappSends.recordWhatsAppMessageSent, {
        actorUserId,
        messageId: recipient.messageId,
        providerMessageId,
        ...((body.data?.conversationId ?? body.conversationId)
          ? { conversationId: body.data?.conversationId ?? body.conversationId }
          : {}),
        params,
        renderedText,
        dayKey: new Date().toISOString().slice(0, 10),
      });
    } catch (error) {
      await fail(
        error instanceof Error ? error.message : String(error),
        error instanceof ZernioError ? (error.code ?? String(error.status)) : undefined,
      );
    }
  }
}

// ---------------------------------------------------------------------------------------------
// WhatsApp > Responses: replies from a salesperson's chat on the shared number.

type PreparedChat = {
  chatMessageId: Id<"crm_whatsapp_chat_messages">;
  alreadySent: boolean;
  accountId: string;
  conversationId: string | null;
  phone: string;
  displayName: string;
  company: string;
  targetType: "lead" | "deal" | "contact" | "organization" | null;
  targetId: string | null;
  senderName: string;
};

type ZernioSendBody = { data?: { messageId?: string; conversationId?: string }; messageId?: string; conversationId?: string };

async function deliverChat(
  ctx: ActionCtx,
  prepared: PreparedChat,
  request: () => Promise<ZernioSendBody>,
  text?: string,
  templateName?: string,
): Promise<{ status: "sent" }> {
  const mode = deliveryMode();
  const fail = async (message: string): Promise<never> => {
    await ctx.runMutation(internal.whatsappInbox.markChatMessageFailed, { chatMessageId: prepared.chatMessageId, error: message });
    throw new ConvexError(message);
  };
  if (!mode.live && !mode.testNumbers.has(prepared.phone)) {
    return fail("Not sent: WhatsApp is in test mode. Only numbers in ZERNIO_TEST_NUMBERS get messages until ZERNIO_LIVE=true.");
  }
  let body: ZernioSendBody;
  try {
    body = await request();
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  const providerMessageId = body.data?.messageId ?? body.messageId;
  if (!providerMessageId) return fail("Zernio did not return a message id.");
  const conversationId = body.data?.conversationId ?? body.conversationId;
  await ctx.runMutation(internal.whatsappInbox.markChatMessageSent, {
    chatMessageId: prepared.chatMessageId,
    providerMessageId,
    ...(conversationId ? { conversationId } : {}),
    ...(text ? { text } : {}),
    ...(templateName ? { templateName } : {}),
  });
  return { status: "sent" };
}

async function issueBookingLinksOrFail(
  ctx: ActionCtx,
  prepared: PreparedChat,
  actorUserId: Id<"users">,
  recipients: Parameters<typeof issueBookingLinks>[3],
) {
  try {
    return await issueBookingLinks(ctx, actorUserId, "manual", recipients);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await ctx.runMutation(internal.whatsappInbox.markChatMessageFailed, { chatMessageId: prepared.chatMessageId, error: message });
    throw new ConvexError(message);
  }
}

/** Free-text reply inside the 24-hour window. */
export const sendChatReply = action({
  args: { threadId: v.id("crm_whatsapp_threads"), text: v.string(), clientKey: v.string() },
  handler: async (ctx, args): Promise<{ status: "sent" }> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    requireZernioKey();
    const prepared: PreparedChat = await ctx.runMutation(internal.whatsappInbox.prepareChatMessage, {
      actorUserId,
      threadId: args.threadId,
      kind: "text",
      text: args.text,
      clientKey: args.clientKey,
    });
    if (prepared.alreadySent) return { status: "sent" };
    const message = args.text.trim();
    const idempotencyKey = `crm-wa-chat-${String(prepared.chatMessageId)}`;
    return deliverChat(ctx, prepared, () =>
      prepared.conversationId
        ? zernioFetch<ZernioSendBody>(`/inbox/conversations/${encodeURIComponent(prepared.conversationId)}/messages`, {
            method: "POST",
            idempotencyKey,
            body: { accountId: prepared.accountId, message },
          })
        : zernioFetch<ZernioSendBody>("/inbox/conversations", {
            method: "POST",
            idempotencyKey,
            body: { accountId: prepared.accountId, participantId: prepared.phone, message },
          }),
    );
  },
});

/** Approved template from a chat: the only way to message someone after the 24-hour window. */
export const sendChatTemplate = action({
  args: {
    threadId: v.id("crm_whatsapp_threads"),
    clientKey: v.string(),
    templateName: v.string(),
    templateLanguage: v.string(),
    templateComponents: v.string(),
    paramMapping: paramMappingValidator,
  },
  handler: async (ctx, args): Promise<{ status: "sent" }> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    requireZernioKey();
    const components = JSON.parse(args.templateComponents) as WhatsAppTemplateComponent[];
    const problem = validateParamMapping({ components }, args.paramMapping);
    if (problem) throw new ConvexError(problem);
    const placeholderText = `Template ${args.templateName}`;
    const prepared: PreparedChat = await ctx.runMutation(internal.whatsappInbox.prepareChatMessage, {
      actorUserId,
      threadId: args.threadId,
      kind: "template",
      text: placeholderText,
      clientKey: args.clientKey,
    });
    if (prepared.alreadySent) return { status: "sent" };

    let bookingLink: string | undefined;
    if (mappingUsesBookingLink(args.paramMapping)) {
      const [url] = await issueBookingLinksOrFail(ctx, prepared, actorUserId, [
        {
          ...(prepared.targetType === "lead" && prepared.targetId ? { leadId: prepared.targetId as Id<"crm_leads"> } : {}),
          ...(prepared.targetType === "deal" && prepared.targetId ? { dealId: prepared.targetId as Id<"crm_deals"> } : {}),
          recipientEmail: "",
          recipientName: prepared.displayName,
          company: prepared.company,
        },
      ]);
      bookingLink = url;
    }
    const params = renderTemplateParams(args.paramMapping, {
      name: prepared.displayName,
      company: prepared.company,
      senderName: prepared.senderName,
      bookingLink,
      companyName: (await loadCompanyProfileForAction(ctx)).companyName,
    });
    const renderedText = previewTemplateText({ components }, params);
    return deliverChat(
      ctx,
      prepared,
      () =>
        zernioFetch<ZernioSendBody>("/inbox/conversations", {
          method: "POST",
          idempotencyKey: `crm-wa-chat-${String(prepared.chatMessageId)}`,
          body: {
            accountId: prepared.accountId,
            participantId: prepared.phone,
            templateName: args.templateName,
            templateLanguage: args.templateLanguage,
            ...(params.length ? { templateParams: params } : {}),
          },
        }),
      renderedText || placeholderText,
      args.templateName,
    );
  },
});

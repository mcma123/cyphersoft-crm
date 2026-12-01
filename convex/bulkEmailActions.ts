"use node";

import { renderEmailBody, personalizeEmailDocument } from "./emailDocument.lib";

import { getAuthUserId } from "@convex-dev/auth/server";
import { Resend as ResendComponent } from "@convex-dev/resend";
import { ConvexError, v } from "convex/values";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { bulkEmailModuleValidator, type BulkEmailModule } from "./bulkEmailModules.lib";
import {
  BULK_EMAIL_SEND_CHUNK,
  firstNameFrom,
  renderBulkEmailTemplate,
  usesBookingLink,
  usesGoogleAppointmentLink,
} from "./bulkEmail.lib";
import { issueBookingLinks } from "./bookingLinkActions";
import { bookingLinkFor } from "./emailTemplates.lib";
import { toResendSendError } from "./emailLog.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { loadEmailSignature } from "./emailSignatureSend";
import { escapeHtml } from "./forecastShared";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
// Stay under Resend's default per-second API rate limit.
const SEND_INTERVAL_MS = 550;

type PreparedBulkEmail = {
  inProgress: false;
  bulkEmailId: Id<"crm_bulk_emails">;
  templateId: Id<"crm_email_templates"> | null;
  subject: string;
  message: string;
  messageDocument?: string;
  sender: { senderEmail: string; senderName: string; from: string };
  attachments: Array<{ name: string; storageId: Id<"_storage">; contentType: string }>;
  recipients: Array<{
    messageId: Id<"crm_bulk_email_messages">;
    email: string;
    name: string;
    company: string;
    targetType: string;
    targetId: string;
  }>;
};

type FinalizedBulkEmail = {
  bulkEmailId: Id<"crm_bulk_emails">;
  // "sending": the rest of a large batch continues in the background (getBulkEmailProgress).
  status: "sending" | "sent" | "partially_sent" | "failed";
  requestedCount: number;
  excludedCount: number;
  sentCount: number;
  failedCount: number;
  pendingCount?: number;
  sentSourceIds: string[];
  failures: Array<{ email: string; error: string }>;
};

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim().slice(0, 1_000) || "Resend rejected the email.";
}

function emailHtml(message: string, senderName: string, signatureHtml = "", messageDocument?: string) {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.6"><div style="max-width:640px;margin:0 auto;padding:24px"><div style="background:#ffffff;padding:24px;border-radius:12px">${renderEmailBody(message, messageDocument)}${signatureHtml}</div><p style="margin:16px 0 0;text-align:center;color:#94a3b8;font-size:12px">Sent by ${escapeHtml(senderName)}</p></div></body></html>`;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type BulkEmailRequest = {
  module: BulkEmailModule;
  requestKey: string;
  ids: string[];
  subject: string;
  message: string;
  messageDocument?: string;
  attachmentIds: Id<"crm_email_attachments">[];
  templateId?: Id<"crm_email_templates">;
  allowLargeBatch?: boolean;
};

export const sendBulkEmail = action({
  args: {
    module: bulkEmailModuleValidator,
    requestKey: v.string(),
    ids: v.array(v.string()),
    subject: v.string(),
    message: v.string(),
    messageDocument: v.optional(v.string()),
    attachmentIds: v.array(v.id("crm_email_attachments")),
    templateId: v.optional(v.id("crm_email_templates")),
    // Emails > Send only: up to 1,000 recipients, sent in background chunks of 100.
    allowLargeBatch: v.optional(v.boolean()),
  },
  handler: (ctx, args): Promise<FinalizedBulkEmail> => runBulkEmail(ctx, args),
});

// Kept for the Tasks page; same as sendBulkEmail({ module: "tasks" }).
export const sendTaskBulkEmail = action({
  args: {
    requestKey: v.string(),
    taskIds: v.array(v.id("crm_tasks")),
    subject: v.string(),
    message: v.string(),
    messageDocument: v.optional(v.string()),
    attachmentIds: v.array(v.id("crm_email_attachments")),
    templateId: v.optional(v.id("crm_email_templates")),
  },
  handler: (ctx, { taskIds, ...args }): Promise<FinalizedBulkEmail> =>
    runBulkEmail(ctx, { ...args, module: "tasks", ids: taskIds }),
});

function requireResendKey() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    throw new ConvexError(
      "Email delivery is not configured. Set RESEND_API_KEY on the Convex deployment.",
    );
  }
  return apiKey;
}

async function runBulkEmail(ctx: ActionCtx, args: BulkEmailRequest): Promise<FinalizedBulkEmail> {
  const actorUserId = await getAuthUserId(ctx);
  if (!actorUserId) throw new ConvexError("Not authenticated.");
  const apiKey = requireResendKey();

  const prepared: PreparedBulkEmail | { inProgress: true; bulkEmailId: Id<"crm_bulk_emails"> } =
    await ctx.runMutation(internal.bulkEmails.prepareBulkEmail, { ...args, actorUserId });
  if (prepared.inProgress) {
    // Already sending in the background; report its progress instead of starting a second sender.
    return sendingResult(ctx, actorUserId, prepared.bulkEmailId);
  }

  // The first chunk is sent now; anything left continues in the background.
  const firstChunk = { ...prepared, recipients: prepared.recipients.slice(0, BULK_EMAIL_SEND_CHUNK) };
  let accepted: number;
  try {
    accepted = await deliverChunk(ctx, actorUserId, apiKey, firstChunk, { failRestOnLinkError: false });
  } catch (error) {
    // The sender sees this error and may retry straight away, so do not leave the lease held.
    await ctx.runMutation(internal.bulkEmails.releaseBulkEmailLease, {
      actorUserId,
      bulkEmailId: prepared.bulkEmailId,
    });
    throw error;
  }
  if (prepared.recipients.length > BULK_EMAIL_SEND_CHUNK) {
    await ctx.scheduler.runAfter(SEND_INTERVAL_MS, internal.bulkEmailActions.continueBulkEmail, {
      actorUserId,
      bulkEmailId: prepared.bulkEmailId,
      acceptedSoFar: accepted,
    });
    return sendingResult(ctx, actorUserId, prepared.bulkEmailId);
  }
  return finishBulkEmail(ctx, actorUserId, prepared.bulkEmailId, prepared.templateId, accepted);
}

/**
 * Sends the next chunk of a large batch and schedules itself until no pending message is left.
 * The actor id comes from the authenticated sendBulkEmail call; every mutation rechecks it.
 */
export const continueBulkEmail = internalAction({
  args: {
    actorUserId: v.id("users"),
    bulkEmailId: v.id("crm_bulk_emails"),
    acceptedSoFar: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const apiKey = requireResendKey();
    const chunk: PreparedBulkEmail = await ctx.runMutation(internal.bulkEmails.claimBulkEmailChunk, {
      actorUserId: args.actorUserId,
      bulkEmailId: args.bulkEmailId,
      limit: BULK_EMAIL_SEND_CHUNK,
    });
    const accepted =
      (args.acceptedSoFar ?? 0) +
      (chunk.recipients.length
        ? await deliverChunk(ctx, args.actorUserId, apiKey, chunk, { failRestOnLinkError: true })
        : 0);
    if (chunk.recipients.length === BULK_EMAIL_SEND_CHUNK) {
      await ctx.scheduler.runAfter(SEND_INTERVAL_MS, internal.bulkEmailActions.continueBulkEmail, {
        actorUserId: args.actorUserId,
        bulkEmailId: args.bulkEmailId,
        acceptedSoFar: accepted,
      });
      return;
    }
    await finishBulkEmail(ctx, args.actorUserId, args.bulkEmailId, chunk.templateId, accepted);
  },
});

async function sendingResult(
  ctx: ActionCtx,
  actorUserId: Id<"users">,
  bulkEmailId: Id<"crm_bulk_emails">,
): Promise<FinalizedBulkEmail> {
  const progress = await ctx.runQuery(internal.bulkEmails.getBulkEmailProgressForActor, {
    actorUserId,
    bulkEmailId,
  });
  if (!progress) throw new ConvexError("Email batch not found.");
  return {
    bulkEmailId,
    status: "sending",
    requestedCount: progress.requestedCount,
    excludedCount: progress.excludedCount,
    sentCount: progress.sentCount,
    failedCount: progress.failedCount,
    pendingCount: progress.pendingCount,
    sentSourceIds: [],
    failures: [],
  };
}

async function finishBulkEmail(
  ctx: ActionCtx,
  actorUserId: Id<"users">,
  bulkEmailId: Id<"crm_bulk_emails">,
  templateId: Id<"crm_email_templates"> | null,
  accepted: number,
): Promise<FinalizedBulkEmail> {
  const finalized: FinalizedBulkEmail = await ctx.runMutation(internal.bulkEmails.finalizeBulkEmail, {
    actorUserId,
    bulkEmailId,
  });
  // Stamp the template's last use once per run that delivered at least one message.
  if (templateId && accepted > 0) {
    try {
      await ctx.runMutation(internal.emailTemplates.markTemplateUsed, { templateId });
    } catch {
      // Usage stats must never turn a delivered send into an error.
    }
  }
  return finalized;
}

/** Sends one chunk (at most BULK_EMAIL_SEND_CHUNK recipients); returns how many Resend accepted. */
async function deliverChunk(
  ctx: ActionCtx,
  actorUserId: Id<"users">,
  apiKey: string,
  prepared: PreparedBulkEmail,
  options: { failRestOnLinkError: boolean },
): Promise<number> {
    const attachments: Array<{
      filename: string;
      content: Buffer;
      contentType: string;
      contentId?: string;
    }> = [];
    for (const attachment of prepared.attachments) {
      const blob = await ctx.storage.get(attachment.storageId);
      if (!blob) throw new ConvexError(`The attachment ${attachment.name} could not be loaded.`);
      attachments.push({
        filename: attachment.name,
        content: Buffer.from(await blob.arrayBuffer()),
        contentType: attachment.contentType,
      });
    }

    // Looked up once per batch; a missing or unreadable signature sends without one.
    const signature = await loadEmailSignature(ctx, actorUserId);
    attachments.push(...signature.attachments);

    const { from, senderEmail, senderName } = prepared.sender;
    // {{booking_link}}: one personal link per recipient on the sender's Google Calendar, issued per
    // chunk before its delivery. For the first chunk an error reaches the sender and nothing is sent;
    // in a background chunk it fails the remaining messages, because there is no one to show it to.
    // A Google appointment-page link in the message is sent as the CRM booking link too; when no
    // link can be issued it is left as it is and the send goes ahead.
    const bookingLinks = new Map<string, string>();
    const explicitBookingLink = usesBookingLink(prepared.subject, prepared.message, prepared.messageDocument);
    const googleBookingPage = usesGoogleAppointmentLink(prepared.subject, prepared.message, prepared.messageDocument);
    if ((explicitBookingLink || googleBookingPage) && prepared.recipients.length) {
      let urls: string[] = [];
      try {
        urls = await issueBookingLinks(
        ctx,
        actorUserId,
        "manual",
        prepared.recipients.map((recipient) => ({
          ...(recipient.targetType === "lead" ? { leadId: recipient.targetId as Id<"crm_leads"> } : {}),
          ...(recipient.targetType === "deal" ? { dealId: recipient.targetId as Id<"crm_deals"> } : {}),
          recipientEmail: recipient.email,
          recipientName: recipient.name,
          company: recipient.company,
        })),
        );
      } catch (error) {
        if (!explicitBookingLink) {
          console.warn(`Google booking page links sent unchanged: ${errorMessage(error)}`);
        } else if (!options.failRestOnLinkError) {
          throw error;
        } else {
          await ctx.runMutation(internal.bulkEmails.failPendingBulkEmailMessages, {
            actorUserId,
            bulkEmailId: prepared.bulkEmailId,
            errorMessage: errorMessage(error),
          });
          return 0;
        }
      }
      prepared.recipients.forEach((recipient, index) => {
        if (urls[index]) bookingLinks.set(String(recipient.messageId), urls[index]);
      });
    }
    const resend = new Resend(apiKey);
    let accepted = 0;

    for (const [index, recipient] of prepared.recipients.entries()) {
      if (index > 0) await wait(SEND_INTERVAL_MS);
      const values = {
        firstName: firstNameFrom(recipient.name),
        name: recipient.name,
        company: recipient.company,
        senderName,
        bookingLink: bookingLinks.get(String(recipient.messageId)),
      };
      const subject = renderBulkEmailTemplate(prepared.subject, values).replace(/[\r\n]+/g, " ");
      const body = renderBulkEmailTemplate(prepared.message, values);
      const document = prepared.messageDocument ? personalizeEmailDocument(prepared.messageDocument, text => renderBulkEmailTemplate(text, values), bookingLinkFor(values.bookingLink)) : undefined;
      let componentEmailId: string | undefined;
      let providerEmailId: string | undefined;
      const logBase = {
        kind: "bulk" as const,
        senderUserId: actorUserId,
        senderName,
        senderEmail,
        recipientEmail: recipient.email,
        recipientName: recipient.name || undefined,
        subject,
        targetType: recipient.targetType,
        targetId: recipient.targetId,
        targetLabel: recipient.company || recipient.name || undefined,
        sourceRef: `bulk_message:${String(recipient.messageId)}`,
      };
      let blockedByTestMode = false;
      try {
        if (testMode && !recipient.email.endsWith("@resend.dev")) {
          blockedByTestMode = true;
          throw new Error(
            "Resend test mode only permits @resend.dev test recipients. Disable RESEND_TEST_MODE for real delivery.",
          );
        }
        const emailId = await resendComponent.sendEmailManually(
          ctx,
          { from, to: recipient.email, subject, replyTo: [senderEmail] },
          async (manualEmailId) => {
            componentEmailId = String(manualEmailId);
            const { data, error } = await resend.emails.send(
              {
                from,
                to: recipient.email,
                subject,
                replyTo: senderEmail,
                text: body,
                html: emailHtml(body, senderName, signature.html, document),
                ...(attachments.length ? { attachments } : {}),
                headers: { "X-Cyphersoft-CRM-Bulk-Email": String(prepared.bulkEmailId) },
              },
              // Keyed by the stored message so a retried batch cannot deliver the same email twice.
              { idempotencyKey: `crm-bulk-${String(recipient.messageId)}` },
            );
            if (error || !data?.id) {
              throw toResendSendError(error);
            }
            providerEmailId = data.id;
            return data.id;
          },
        );
        // Logged as soon as Resend accepts, so a later bookkeeping error cannot record it as failed.
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "sent",
          providerEmailId,
          componentEmailId: componentEmailId ?? String(emailId),
        });
        await ctx.runMutation(internal.bulkEmails.recordBulkEmailMessageSent, {
          actorUserId,
          messageId: recipient.messageId,
          providerEmailId: String(emailId),
        });
        accepted += 1;
      } catch (error) {
        await logEmailAttempt(ctx, {
          ...logBase,
          ...emailFailureFields(error, blockedByTestMode ? "test_mode" : undefined),
          providerEmailId,
          componentEmailId,
        });
        await ctx.runMutation(internal.bulkEmails.markBulkEmailMessageFailed, {
          actorUserId,
          messageId: recipient.messageId,
          errorMessage: errorMessage(error),
        });
      }
    }

    return accepted;
}

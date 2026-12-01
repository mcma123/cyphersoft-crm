"use node";

import { requireEmailContent as normalizeEmailContent } from "./emailDocumentValidation";
import { renderEmailBody } from "./emailDocument.lib";

import { getAuthUserId } from "@convex-dev/auth/server";
import { Resend as ResendComponent } from "@convex-dev/resend";
import { ConvexError, v } from "convex/values";
import { Resend } from "resend";

import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";
import { toResendSendError } from "./emailLog.lib";
import { attemptRef, emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import {
  loadRecordEmailAttachments,
  markRecordEmailTemplateUsed,
  personalizeRecordEmail,
} from "./recordEmailContent";
import { loadEmailSignature } from "./emailSignatureSend";
import { escapeHtml } from "./forecastShared";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });

type PreparedContactEmail = {
  recipientEmail: string;
  actorName: string;
  recipientName?: string;
  targetLabel?: string;
  senderEmail: string;
  from: string;
};

function normalizeSubject(value: string) {
  const subject = value.replace(/[\r\n]+/g, " ").trim();
  if (!subject) throw new ConvexError("Email subject is required.");
  if (subject.length > 200) {
    throw new ConvexError("Email subject must be 200 characters or fewer.");
  }
  return subject;
}

function emailHtml(message: string, actorName: string, signatureHtml = "", messageDocument?: string) {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.6"><div style="max-width:640px;margin:0 auto;padding:24px"><div style="background:#ffffff;padding:24px;border-radius:12px">${renderEmailBody(message, messageDocument)}${signatureHtml}</div><p style="margin:16px 0 0;text-align:center;color:#94a3b8;font-size:12px">Sent by ${escapeHtml(actorName)}</p></div></body></html>`;
}

// One-to-one email from the Contacts drawer, sent from the user's personal sender.
export const sendContactEmail = action({
  args: {
    contactId: v.id("crm_contacts"),
    subject: v.string(),
    message: v.string(), messageDocument: v.optional(v.string()),
    // Templates, variables, and attachments, as in Emails > Send (recordEmailContent.ts).
    attachmentIds: v.optional(v.array(v.id("crm_email_attachments"))),
    // Team members to copy (emailCc.ts resolves their addresses).
    ccUserIds: v.optional(v.array(v.id("users"))),
    templateId: v.optional(v.id("crm_email_templates")),
  },
  handler: async (ctx, args) => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");

    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      throw new ConvexError(
        "Email delivery is not configured. Set RESEND_API_KEY on the Convex deployment.",
      );
    }
    const rawSubject = normalizeSubject(args.subject);
    const content = normalizeEmailContent(args.message, args.messageDocument);
    const prepared: PreparedContactEmail = await ctx.runMutation(
      internal.contacts.prepareContactEmail,
      { actorUserId, contactId: args.contactId },
    );
    const from = prepared.from;
    const replyTo = prepared.senderEmail;
    const signature = await loadEmailSignature(ctx, actorUserId);
    // Fill in {{first_name}} and the other variables for this recipient, and load attachments.
    const personalized = await personalizeRecordEmail(ctx, {
      actorUserId,
      senderName: prepared.actorName,
      recipient: {
        email: prepared.recipientEmail,
        name: prepared.recipientName || "",
        company: prepared.targetLabel || "",
      },
      subject: rawSubject,
      message: content.message,
      messageDocument: content.messageDocument,
    });
    const subject = personalized.subject || rawSubject;
    const message = personalized.message;
    const extraAttachments = await loadRecordEmailAttachments(ctx, actorUserId, args.attachmentIds);
    const attachments = [...extraAttachments, ...signature.attachments];
    // Every attempt is recorded in crm_email_log; logging never changes the send outcome.
    const logBase = {
      kind: "contact" as const,
      senderUserId: actorUserId,
      senderName: prepared.actorName,
      senderEmail: prepared.senderEmail,
      recipientEmail: prepared.recipientEmail,
      recipientName: prepared.recipientName || undefined,
      subject,
      targetType: "contact",
      targetId: String(args.contactId),
      targetLabel: prepared.targetLabel || undefined,
    };
    const attempt: { componentEmailId?: string; providerEmailId?: string } = {};
    if (testMode && !prepared.recipientEmail.endsWith("@resend.dev")) {
      const blocked = new ConvexError(
        "Resend test mode only permits @resend.dev test recipients. Disable RESEND_TEST_MODE for real delivery.",
      );
      await logEmailAttempt(ctx, {
        ...logBase,
        ...emailFailureFields(blocked, "test_mode"),
        sourceRef: attemptRef("contact_email_blocked"),
      });
      throw blocked;
    }
    // CC'd team members (emailCc.ts); validated before anything is sent.
    const cc: string[] = await ctx.runQuery(internal.emailCc.resolveCcEmails, {
      actorUserId,
      userIds: args.ccUserIds ?? [],
    });
    const resend = new Resend(apiKey);

    const emailId = await resendComponent.sendEmailManually(
      ctx,
      {
        from,
        to: prepared.recipientEmail,
        ...(cc.length ? { cc } : {}),
        subject,
        ...(replyTo ? { replyTo: [replyTo] } : {}),
      },
      async (componentEmailId) => {
        attempt.componentEmailId = String(componentEmailId);
        const { data, error } = await resend.emails.send(
          {
            from,
            to: prepared.recipientEmail,
            ...(cc.length ? { cc } : {}),
            subject,
            text: message,
            html: emailHtml(message, prepared.actorName, signature.html, personalized.messageDocument),
            ...(attachments.length ? { attachments } : {}),
            ...(replyTo ? { replyTo } : {}),
          },
          { idempotencyKey: String(componentEmailId) },
        );
        if (error || !data?.id) {
          throw toResendSendError(error);
        }
        attempt.providerEmailId = data.id;
        return data.id;
      },
    ).catch(async (error: unknown) => {
      await logEmailAttempt(ctx, {
        ...logBase,
        ...emailFailureFields(error),
        sourceRef: attempt.componentEmailId
          ? `contact_email:${attempt.componentEmailId}`
          : attemptRef("contact_email"),
        componentEmailId: attempt.componentEmailId,
        providerEmailId: attempt.providerEmailId,
      });
      throw error;
    });
    await logEmailAttempt(ctx, {
      ...logBase,
      status: "sent",
      sourceRef: `contact_email:${String(emailId)}`,
      componentEmailId: String(emailId),
      providerEmailId: attempt.providerEmailId,
    });
    await markRecordEmailTemplateUsed(ctx, args.templateId);
    await ctx.runMutation(internal.contacts.recordContactEmailSent, {
      actorUserId: actorUserId as Id<"users">,
      contactId: args.contactId,
      recipientEmail: prepared.recipientEmail,
      providerEmailId: String(emailId),
      senderEmail: prepared.senderEmail,
    });
    return { emailId: String(emailId), recipientEmail: prepared.recipientEmail };
  },
});

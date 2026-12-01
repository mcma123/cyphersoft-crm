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

function cleanSubject(value: string) {
  const result = value.replace(/[\r\n]+/g, " ").trim();
  if (!result || result.length > 200)
    throw new ConvexError("Enter a subject of 200 characters or fewer.");
  return result;
}

export const sendOrganizationEmail = action({
  args: {
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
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
    if (!apiKey) throw new ConvexError("Email delivery is not configured.");
    const rawSubject = cleanSubject(args.subject);
    const content = normalizeEmailContent(args.message, args.messageDocument);
    const prepared: {
      recipientEmail: string;
      actorName: string;
      recipientName?: string;
      targetLabel?: string;
      senderEmail: string;
      from: string;
    } = await ctx.runMutation(internal.organizations.prepareOrganizationEmail, {
      actorUserId,
      organizationId: args.organizationId,
      contactId: args.contactId,
    });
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
      kind: "organization" as const,
      senderUserId: actorUserId,
      senderName: prepared.actorName,
      senderEmail: prepared.senderEmail,
      recipientEmail: prepared.recipientEmail,
      recipientName: prepared.recipientName || undefined,
      subject,
      targetType: "organization",
      targetId: String(args.organizationId),
      targetLabel: prepared.targetLabel || undefined,
    };
    const attempt: { componentEmailId?: string; providerEmailId?: string } = {};
    if (testMode && !prepared.recipientEmail.endsWith("@resend.dev")) {
      const blocked = new ConvexError("Resend test mode only permits @resend.dev test recipients.");
      await logEmailAttempt(ctx, {
        ...logBase,
        ...emailFailureFields(blocked, "test_mode"),
        sourceRef: attemptRef("organization_email_blocked"),
      });
      throw blocked;
    }
    // CC'd team members (emailCc.ts); validated before anything is sent.
    const cc: string[] = await ctx.runQuery(internal.emailCc.resolveCcEmails, {
      actorUserId,
      userIds: args.ccUserIds ?? [],
    });
    const resend = new Resend(apiKey);
    const html = `<!doctype html><html><body style="font-family:Arial,sans-serif"><div style="max-width:640px;margin:auto;padding:24px">${renderEmailBody(message, personalized.messageDocument)}${signature.html}<p style="color:#94a3b8;font-size:12px">Sent by ${escapeHtml(prepared.actorName)}</p></div></body></html>`;
    const emailId = await resendComponent.sendEmailManually(
      ctx,
      {
        from: prepared.from,
        to: prepared.recipientEmail,
        ...(cc.length ? { cc } : {}),
        subject,
        replyTo: [prepared.senderEmail],
      },
      async (componentEmailId) => {
        attempt.componentEmailId = String(componentEmailId);
        const { data, error } = await resend.emails.send(
          {
            from: prepared.from,
            to: prepared.recipientEmail,
            ...(cc.length ? { cc } : {}),
            subject,
            text: message,
            html,
            ...(attachments.length ? { attachments } : {}),
            replyTo: prepared.senderEmail,
          },
          { idempotencyKey: String(componentEmailId) },
        );
        if (error || !data?.id)
          throw toResendSendError(error);
        attempt.providerEmailId = data.id;
        return data.id;
      },
    ).catch(async (error: unknown) => {
      await logEmailAttempt(ctx, {
        ...logBase,
        ...emailFailureFields(error),
        sourceRef: attempt.componentEmailId
          ? `organization_email:${attempt.componentEmailId}`
          : attemptRef("organization_email"),
        componentEmailId: attempt.componentEmailId,
        providerEmailId: attempt.providerEmailId,
      });
      throw error;
    });
    await logEmailAttempt(ctx, {
      ...logBase,
      status: "sent",
      sourceRef: `organization_email:${String(emailId)}`,
      componentEmailId: String(emailId),
      providerEmailId: attempt.providerEmailId,
    });
    await markRecordEmailTemplateUsed(ctx, args.templateId);
    await ctx.runMutation(internal.organizations.recordOrganizationEmailSent, {
      actorUserId: actorUserId as Id<"users">,
      organizationId: args.organizationId,
      contactId: args.contactId,
      recipientEmail: prepared.recipientEmail,
      subject,
      providerEmailId: String(emailId),
      senderEmail: prepared.senderEmail,
    });
    return { emailId: String(emailId), recipientEmail: prepared.recipientEmail };
  },
});
